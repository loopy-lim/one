import { createBunOneClient } from "../packages/core-client/src/bun";
import type { OneEngineClient } from "../packages/core-client/src/contract";

const client = createBunOneClient();
const port = Number(process.env.ONE_DEV_BRIDGE_PORT ?? 4190);
const dbPath = process.env.ONE_DB_PATH ?? "";

const handlers: Record<string, (input: unknown) => Promise<unknown>> = {
  initStore: (input) => client.initStore(input as Parameters<OneEngineClient["initStore"]>[0]),
  getSnapshot: (input) => client.getSnapshot(input as Record<string, never>),
  connectSource: (input) =>
    client.connectSource(input as Parameters<OneEngineClient["connectSource"]>[0]),
  disconnectSource: (input) =>
    client.disconnectSource(input as Parameters<OneEngineClient["disconnectSource"]>[0]),
  ingestSamples: (input) =>
    client.ingestSamples(input as Parameters<OneEngineClient["ingestSamples"]>[0]),
  simulateGrowthEvent: (input) =>
    client.simulateGrowthEvent(input as Parameters<OneEngineClient["simulateGrowthEvent"]>[0]),
  confirmArtifact: (input) =>
    client.confirmArtifact(input as Parameters<OneEngineClient["confirmArtifact"]>[0]),
  versionHistory: (input) => client.versionHistory(input as Parameters<OneEngineClient["versionHistory"]>[0]),
  restoreVersion: (input) => client.restoreVersion(input as Parameters<OneEngineClient["restoreVersion"]>[0]),
  rollbackArtifact: (input) =>
    client.rollbackArtifact(input as Parameters<OneEngineClient["rollbackArtifact"]>[0]),
  dismissArtifact: (input) =>
    client.dismissArtifact(input as Parameters<OneEngineClient["dismissArtifact"]>[0]),
  reorderPinned: (input) =>
    client.reorderPinned(input as Parameters<OneEngineClient["reorderPinned"]>[0]),
  applyUserPolicy: (input) =>
    client.applyUserPolicy(input as Parameters<OneEngineClient["applyUserPolicy"]>[0]),
  removeUserPolicy: (input) =>
    client.removeUserPolicy(input as Parameters<OneEngineClient["removeUserPolicy"]>[0]),
  getCompilerPayload: (input) => client.getCompilerPayload(input as Record<string, never>),
  apiReading: (input) => client.apiReading(input as Parameters<OneEngineClient["apiReading"]>[0]),
  apiWidget: (input) => client.apiWidget(input as Parameters<OneEngineClient["apiWidget"]>[0]),
  activityAction: (input) => client.activityAction(input as Parameters<OneEngineClient["activityAction"]>[0]),
  trialActivity: (input) => client.trialActivity(input as Parameters<OneEngineClient["trialActivity"]>[0]),
  widgetChat: (input) => client.widgetChat(input as Parameters<OneEngineClient["widgetChat"]>[0]),
  submitCompiledArtifact: (input) =>
    client.submitCompiledArtifact(
      input as Parameters<OneEngineClient["submitCompiledArtifact"]>[0],
    ),
  getCompilerState: (input) => client.getCompilerState(input as Record<string, never>),
  updateCompilerSettings: (input) =>
    client.updateCompilerSettings(
      input as Parameters<OneEngineClient["updateCompilerSettings"]>[0],
    ),
  recordCompilerRun: (input) =>
    client.recordCompilerRun(input as Parameters<OneEngineClient["recordCompilerRun"]>[0]),
  updateSourceSettings: (input) =>
    client.updateSourceSettings(
      input as Parameters<OneEngineClient["updateSourceSettings"]>[0],
    ),
  recordSourceSync: (input) =>
    client.recordSourceSync(input as Parameters<OneEngineClient["recordSourceSync"]>[0]),
  setCredential: (input) => client.setCredential(input as Parameters<OneEngineClient["setCredential"]>[0]),
  protectCredential: (input) => client.protectCredential(input as Parameters<OneEngineClient["protectCredential"]>[0]),
  markFeedRead: (input) => client.markFeedRead(input as Parameters<OneEngineClient["markFeedRead"]>[0]),
  setSignalMode: (input) =>
    client.setSignalMode(input as Parameters<OneEngineClient["setSignalMode"]>[0]),
};

if (dbPath) {
  await client.initStore({ dbPath });
}

Bun.serve({
  hostname: "127.0.0.1",
  port,
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ ok: true });
    }
    const prefix = "/api/one/";
    if (request.method === "POST" && url.pathname.startsWith(prefix)) {
      const command = url.pathname.slice(prefix.length);
      const handler = handlers[command];
      if (!handler) {
        return new Response(`Unknown command: ${command}`, { status: 404 });
      }
      try {
        const body = await request.json();
        const result = await handler(body);
        return Response.json(result);
      } catch (error) {
        return new Response(String(error), { status: 500 });
      }
    }
    return new Response("Not Found", { status: 404 });
  },
});

console.log(`One Rustra dev bridge listening on http://127.0.0.1:${port}`);
