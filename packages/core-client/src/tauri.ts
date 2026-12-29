import { connections } from "./connections";
import { secureClient } from "./security";
import { webVault } from "./webVault";
import * as tauriGenerated from "../generated/tauri";
import { bindRustraClient } from "./adapter";
import type { OneEngineClient } from "./contract";

export function isTauriRuntime(): boolean {
  return typeof globalThis !== "undefined" && "__TAURI_INTERNALS__" in globalThis;
}

export function createTauriOneClient(): OneEngineClient {
  return secureClient(bindRustraClient(tauriGenerated), webVault(), connections);
}

function createHttpBridgeClient(baseUrl: string): OneEngineClient {
  const invoke = async <T>(command: string, input: unknown): Promise<T> => {
    const response = await fetch(`${baseUrl}/${command}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(input ?? {}),
    });
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Rustra dev bridge ${command} failed (${response.status}): ${text}`);
    }
    return (await response.json()) as T;
  };

  return {
    initStore: (input) => invoke("initStore", input),
    getSnapshot: (input) => invoke("getSnapshot", input),
    connectSource: (input) => invoke("connectSource", input),
    disconnectSource: (input) => invoke("disconnectSource", input),
    ingestSamples: (input) => invoke("ingestSamples", input),
    simulateGrowthEvent: (input) => invoke("simulateGrowthEvent", input),
    confirmArtifact: (input) => invoke("confirmArtifact", input),
    versionHistory: (input) => invoke("versionHistory", input),
    restoreVersion: (input) => invoke("restoreVersion", input),
    rollbackArtifact: (input) => invoke("rollbackArtifact", input),
    dismissArtifact: (input) => invoke("dismissArtifact", input),
    reorderPinned: (input) => invoke("reorderPinned", input),
    applyUserPolicy: (input) => invoke("applyUserPolicy", input),
    removeUserPolicy: (input) => invoke("removeUserPolicy", input),
    getCompilerPayload: (input) => invoke("getCompilerPayload", input),
    apiReading: (input) => invoke("apiReading", input),
    apiWidget: (input) => invoke("apiWidget", input),
    activityAction: (input) => invoke("activityAction", input),
    trialActivity: (input) => invoke("trialActivity", input),
    widgetChat: (input) => invoke("widgetChat", input),
    submitCompiledArtifact: (input) => invoke("submitCompiledArtifact", input),
    getCompilerState: (input) => invoke("getCompilerState", input),
    updateCompilerSettings: (input) => invoke("updateCompilerSettings", input),
    recordCompilerRun: (input) => invoke("recordCompilerRun", input),
    updateSourceSettings: (input) => invoke("updateSourceSettings", input),
    recordSourceSync: (input) => invoke("recordSourceSync", input),
    setCredential: (input) => invoke("setCredential", input),
    protectCredential: (input) => invoke("protectCredential", input),
    markFeedRead: (input) => invoke("markFeedRead", input),
    setSignalMode: (input) => invoke("setSignalMode", input),
  };
}

export function createDesktopOneClient(httpBridgeBaseUrl = "/api/one"): OneEngineClient {
  if (isTauriRuntime()) {
    return createTauriOneClient();
  }
  return secureClient(createHttpBridgeClient(httpBridgeBaseUrl), webVault(), connections);
}
