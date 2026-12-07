import * as rnGenerated from "../generated/react-native";
import { bindRustraClient } from "./adapter";
import type { OneEngineClient } from "./contract";

export function createReactNativeOneClient(): OneEngineClient {
  return bindRustraClient(rnGenerated);
}
