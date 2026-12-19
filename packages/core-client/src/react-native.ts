import * as rnGenerated from "../generated/react-native";
import { connections } from "./connections";
import { secureClient, type CredentialVault } from "./security";
import { bindRustraClient } from "./adapter";
import type { OneEngineClient } from "./contract";

export function createReactNativeOneClient(vault: CredentialVault): OneEngineClient {
  return secureClient(bindRustraClient(rnGenerated), vault, connections);
}
