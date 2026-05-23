import { HttpAgent, type Identity } from "@dfinity/agent";
import { useQuery } from "@tanstack/react-query";
import { useInternetIdentity } from "./useInternetIdentity";
import { createActor, type Backend, ExternalBlob } from "../backend";

// ---------------------------------------------------------------------------
// Config loader (cached)
// ---------------------------------------------------------------------------
interface AppConfig {
  backend_host?: string;
  backend_canister_id?: string;
}

let configCache: AppConfig | null = null;

async function loadConfig(): Promise<AppConfig> {
  if (configCache) return configCache;
  const baseUrl = (import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
  const resp = await fetch(`${baseUrl}env.json`);
  configCache = await resp.json();
  return configCache!;
}

// ---------------------------------------------------------------------------
// Dummy upload/download for backend.ts bindgen
// ---------------------------------------------------------------------------
const dummyUpload = (_file: ExternalBlob): Promise<Uint8Array> =>
  Promise.resolve(new Uint8Array());
const dummyDownload = (_bytes: Uint8Array): Promise<ExternalBlob> =>
  Promise.resolve(ExternalBlob.fromURL(""));

// ---------------------------------------------------------------------------
// Agent cache: reuse agent for a given identity to avoid recreating on
// every render. Cleared on logout.
// ---------------------------------------------------------------------------
let cachedAgent: HttpAgent | null = null;
let cachedAgentPrincipal: string | null = null;

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------
export function useActor() {
  const { identity } = useInternetIdentity();

  const query = useQuery<Backend | null>({
    queryKey: ["actor", identity?.getPrincipal().toText()],
    queryFn: async (): Promise<Backend | null> => {
      if (!identity || identity.getPrincipal().isAnonymous()) return null;

      const config = await loadConfig();
      const canisterId = config.backend_canister_id;
      const host = config.backend_host || "https://icp-api.io";

      if (!canisterId || canisterId === "undefined") {
        console.warn("backend_canister_id not set in env.json");
        return null;
      }

      const principalId = identity.getPrincipal().toText();

      // Reuse cached agent if identity hasn't changed
      let agent: HttpAgent;
      if (cachedAgent && cachedAgentPrincipal === principalId) {
        agent = cachedAgent;
      } else {
        agent = HttpAgent.createSync({ host, identity });
        cachedAgent = agent;
        cachedAgentPrincipal = principalId;
      }

      return createActor(canisterId, dummyUpload, dummyDownload, { agent });
    },
    staleTime: Infinity,
    gcTime: 0,
    enabled: !!identity && !identity.getPrincipal().isAnonymous(),
    retry: 2,
  });

  return {
    actor: query.data,
    isFetching: query.isFetching,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
