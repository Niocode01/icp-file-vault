/**
 * Local replacement for @caffeineai/core-infrastructure loadConfig.
 * Reads configuration from the app's env.json or window.__APP_CONFIG.
 */
export interface AppConfig {
  backend_canister_id: string;
  backend_host: string;
  project_id: string;
  bucket_name?: string;
  storage_gateway_url?: string;
}

let cachedConfig: AppConfig | null = null;

export async function loadConfig(): Promise<AppConfig> {
  if (cachedConfig) return cachedConfig;

  // Try window global first (injected at build time)
  if (typeof window !== "undefined" && (window as any).__APP_CONFIG) {
    cachedConfig = (window as any).__APP_CONFIG;
    return cachedConfig;
  }

  // Try fetching env.json
  try {
    const resp = await fetch("/env.json");
    if (resp.ok) {
      cachedConfig = await resp.json();
      return cachedConfig;
    }
  } catch {
    // Fall through to defaults
  }

  // Defaults for local development
  cachedConfig = {
    backend_canister_id: import.meta.env.VITE_BACKEND_CANISTER_ID || "ryjl3-tyaaa-aaaaa-aaaba-cai",
    backend_host: import.meta.env.VITE_BACKEND_HOST || "http://127.0.0.1:4943",
    project_id: "local",
  };
  return cachedConfig;
}
