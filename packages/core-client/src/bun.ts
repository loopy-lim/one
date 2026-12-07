import * as bunGenerated from "../generated/bun";
import { bindRustraClient } from "./adapter";
import type { OneEngineClient } from "./contract";

export function createBunOneClient(): OneEngineClient {
  return bindRustraClient(bunGenerated);
}

export function disposeBunOneClient(): Promise<void> | void {
  return bunGenerated.unikit.dispose();
}
