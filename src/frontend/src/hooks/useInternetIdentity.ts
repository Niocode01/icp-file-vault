import { AuthClient } from "@dfinity/auth-client";
import { DelegationIdentity, isDelegationValid } from "@dfinity/identity";
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { Identity } from "@dfinity/agent";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type Status =
  | "initializing"
  | "idle"
  | "logging-in"
  | "success"
  | "loginError";

export interface InternetIdentityContext {
  identity: Identity | undefined;
  login: () => void;
  clear: () => void;
  loginStatus: Status;
  isInitializing: boolean;
  isLoginIdle: boolean;
  isLoggingIn: boolean;
  isLoginSuccess: boolean;
  isLoginError: boolean;
  isAuthenticated: boolean;
  loginError: Error | undefined;
}

// ---------------------------------------------------------------------------
// Config loader (cached)
// ---------------------------------------------------------------------------
interface AppConfig {
  backend_host?: string;
  backend_canister_id?: string;
  ii_derivation_origin?: string;
}

let configCache: AppConfig | null = null;

async function loadConfig(): Promise<AppConfig> {
  if (configCache) return configCache;
  try {
    const baseUrl = (import.meta.env.BASE_URL || "/").replace(/\/?$/, "/");
    const resp = await fetch(`${baseUrl}env.json`);
    configCache = await resp.json();
    return configCache!;
  } catch {
    return {};
  }
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const ONE_HOUR_NS = BigInt(3_600_000_000_000);

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------
const IIReactContext = createContext<InternetIdentityContext | undefined>(
  undefined,
);

// ---------------------------------------------------------------------------
// Provider
// ---------------------------------------------------------------------------
export function InternetIdentityProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [authClient, setAuthClient] = useState<AuthClient | undefined>();
  const [identity, setIdentity] = useState<Identity | undefined>();
  const [loginStatus, setStatus] = useState<Status>("initializing");
  const [loginError, setError] = useState<Error | undefined>();

  const setErrorMessage = useCallback((message: string) => {
    setStatus("loginError");
    setError(new Error(message));
  }, []);

  // --- Init AuthClient ---
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        setStatus("initializing");
        const config = await loadConfig();

        const client = await AuthClient.create({
          idleOptions: {
            disableDefaultIdleCallback: true,
            disableIdle: true,
          },
          loginOptions: {
            derivationOrigin: config.ii_derivation_origin || undefined,
          },
        });

        if (cancelled) return;
        setAuthClient(client);

        const authed = await client.isAuthenticated();
        if (cancelled) return;

        if (authed) {
          setIdentity(client.getIdentity());
          setStatus("success");
        } else {
          setIdentity(undefined);
          setStatus("idle");
        }
      } catch (err) {
        if (cancelled) return;
        setIdentity(undefined);
        setStatus("loginError");
        setError(
          err instanceof Error ? err : new Error("Initialization failed"),
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // --- Login ---
  const login = useCallback(() => {
    if (!authClient) {
      setErrorMessage("AuthClient not initialized yet");
      return;
    }

    const current = authClient.getIdentity();
    if (
      !current.getPrincipal().isAnonymous() &&
      current instanceof DelegationIdentity &&
      isDelegationValid(current.getDelegation())
    ) {
      setErrorMessage("Already authenticated");
      return;
    }

    setStatus("logging-in");

    authClient.login({
      // Use id.ai directly to avoid identity.internetcomputer.org redirect
      // which breaks the postMessage channel
      identityProvider:
        import.meta.env.VITE_II_PROVIDER ||
        "https://id.ai/",
      onSuccess: () => {
        const latest = authClient.getIdentity();
        if (!latest) {
          setErrorMessage("Identity not found after login");
          return;
        }
        setIdentity(latest);
        setStatus("success");
      },
      onError: (msg) => {
        setErrorMessage(msg ?? "Login failed");
      },
      maxTimeToLive: ONE_HOUR_NS * BigInt(8), // 8 hours
    });
  }, [authClient, setErrorMessage]);

  // --- Logout ---
  const clear = useCallback(() => {
    if (!authClient) {
      setErrorMessage("AuthClient not initialized");
      return;
    }
    authClient
      .logout()
      .then(() => {
        setIdentity(undefined);
        setAuthClient(undefined);
        setStatus("idle");
        setError(undefined);
      })
      .catch((err) => {
        setStatus("loginError");
        setError(err instanceof Error ? err : new Error("Logout failed"));
      });
  }, [authClient, setErrorMessage]);

  const value = useMemo<InternetIdentityContext>(
    () => ({
      identity,
      login,
      clear,
      loginStatus,
      isInitializing: loginStatus === "initializing",
      isLoginIdle: loginStatus === "idle",
      isLoggingIn: loginStatus === "logging-in",
      isLoginSuccess: loginStatus === "success",
      isLoginError: loginStatus === "loginError",
      isAuthenticated:
        !!identity && !identity.getPrincipal().isAnonymous(),
      loginError,
    }),
    [identity, login, clear, loginStatus, loginError],
  );

  return createElement(IIReactContext.Provider, { value, children });
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------
export function useInternetIdentity(): InternetIdentityContext {
  const ctx = useContext(IIReactContext);
  if (!ctx) {
    throw new Error(
      "useInternetIdentity must be used within <InternetIdentityProvider>",
    );
  }
  return ctx;
}
