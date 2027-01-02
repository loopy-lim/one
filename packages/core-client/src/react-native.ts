import * as rnGenerated from "../generated/react-native";
import { connections } from "./connections";
import { secureClient, type CredentialVault } from "./security";
import { bindRustraClient } from "./adapter";
import type { OneEngineClient } from "./contract";

export function createReactNativeOneClient(
  vault: CredentialVault & { dbPath?: string; googleAccess?: OneEngineClient["googleAccess"] },
  platform: string,
  codex?: { quota: NonNullable<OneEngineClient["codexQuota"]> },
): OneEngineClient {
  const raw = bindRustraClient(rnGenerated);
  if (platform === "android") {
    if (codex?.quota) raw.codexQuota = (binding) => codex.quota(binding);
    if (vault.googleAccess) raw.googleAccess = (interactive) => vault.googleAccess!(interactive);
    const { initStore } = raw;
    raw.initStore = async (input) => {
      if (input.dbPath) return initStore(input);
      const dbPath = vault.dbPath;
      if (!dbPath?.startsWith("/")) throw new Error("Android storage unavailable");
      return initStore({ dbPath });
    };
  }
  return secureClient(raw, vault, connections);
}
