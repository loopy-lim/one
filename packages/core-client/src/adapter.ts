import type {
  AppSnapshot,
  CompilerPayload,
  CompilerState,
  HydratedArtifact,
  NormalizedMetricSample,
  OneEngineClient,
  RecordCompilerRunInput,
  RecordSourceSyncInput,
  SubmitCompiledOutput,
  UpdateCompilerSettingsInput,
  UpdateSourceSettingsInput,
} from "./contract";

export interface GeneratedRustraModule {
  unikit: {
    ready(): Promise<unknown>;
    dispose?: () => Promise<void> | void;
  };
  initStore(input: { dbPath: string }): Promise<AppSnapshot>;
  getSnapshot(input: Record<string, unknown>): Promise<AppSnapshot>;
  connectSource(input: { source: string; seedDays: number }): Promise<AppSnapshot>;
  disconnectSource(input: { source: string }): Promise<AppSnapshot>;
  ingestSamples(input: {
    samples: NormalizedMetricSample[];
    runTriggers: boolean;
  }): Promise<AppSnapshot>;
  simulateGrowthEvent(input: { eventKind: string }): Promise<AppSnapshot>;
  confirmArtifact(input: { artifactId: string }): Promise<AppSnapshot>;
  versionHistory: OneEngineClient["versionHistory"];
  restoreVersion: OneEngineClient["restoreVersion"];
  rollbackArtifact(input: { artifactId: string }): Promise<AppSnapshot>;
  dismissArtifact(input: {
    artifactId: string;
    rejectPattern: boolean;
  }): Promise<AppSnapshot>;
  reorderPinned(input: { orderedIds: string[] }): Promise<AppSnapshot>;
  applyUserPolicy(input: {
    actionType: string;
    relatedMetricKeys: string[];
    summary: string;
    parameters: Record<string, string>;
    artifactId?: string | null;
  }): Promise<AppSnapshot>;
  removeUserPolicy(input: { policyId: string }): Promise<AppSnapshot>;
  getCompilerPayload(input: Record<string, unknown>): Promise<CompilerPayload>;
  apiReading(input: Required<Parameters<OneEngineClient["apiReading"]>[0]>):Promise<AppSnapshot>;
  apiWidget(input: import("./contract").ApiWidgetInput): Promise<{item: HydratedArtifact}>;
  activityAction: OneEngineClient["activityAction"];
  trialActivity(input: Parameters<OneEngineClient["trialActivity"]>[0]): Promise<{item: HydratedArtifact}>;
  widgetChat(input: { recipeJson: string; parentId: string; apply: boolean }): Promise<{ item: HydratedArtifact }>;
  submitCompiledArtifact(input: { artifactJson: string }): Promise<SubmitCompiledOutput>;
  getCompilerState(input: Record<string, unknown>): Promise<CompilerState>;
  updateCompilerSettings(input: UpdateCompilerSettingsInput): Promise<CompilerState>;
  recordCompilerRun(input: RecordCompilerRunInput): Promise<CompilerState>;
  updateSourceSettings(input: UpdateSourceSettingsInput): Promise<AppSnapshot>;
  recordSourceSync(input: RecordSourceSyncInput): Promise<AppSnapshot>;
  setCredential: OneEngineClient["setCredential"];
  protectCredential: OneEngineClient["protectCredential"];
  markFeedRead(input: { keys: string[] }): Promise<AppSnapshot>;
  setSignalMode(input: { mode: string }): Promise<AppSnapshot>;
}

export function bindRustraClient(mod: GeneratedRustraModule): OneEngineClient {
  const ready = () => mod.unikit.ready();

  return {
    async initStore(input) {
      await ready();
      return mod.initStore(input);
    },
    async getSnapshot(input) {
      await ready();
      return mod.getSnapshot(input);
    },
    async connectSource(input) {
      await ready();
      return mod.connectSource(input);
    },
    async disconnectSource(input) {
      await ready();
      return mod.disconnectSource(input);
    },
    async ingestSamples(input) {
      await ready();
      return mod.ingestSamples(input);
    },
    async simulateGrowthEvent(input) {
      await ready();
      return mod.simulateGrowthEvent(input);
    },
    async confirmArtifact(input) {
      await ready();
      return mod.confirmArtifact(input);
    },
    async versionHistory(input) {
      await ready();
      return mod.versionHistory(input);
    },
    async restoreVersion(input) {
      await ready();
      return mod.restoreVersion(input);
    },
    async rollbackArtifact(input) {
      await ready();
      return mod.rollbackArtifact(input);
    },
    async dismissArtifact(input) {
      await ready();
      return mod.dismissArtifact(input);
    },
    async reorderPinned(input) {
      await ready();
      return mod.reorderPinned(input);
    },
    async applyUserPolicy(input) {
      await ready();
      return mod.applyUserPolicy(input);
    },
    async removeUserPolicy(input) {
      await ready();
      return mod.removeUserPolicy(input);
    },
    async getCompilerPayload(input) {
      await ready();
      return mod.getCompilerPayload(input);
    },
    async apiReading(input) {
      await ready();
      return mod.apiReading({sealedInputs:"",previousInputs:"",...input});
    },
    async apiWidget(input) {
      await ready();
      return (await mod.apiWidget(input)).item;
    },
    async activityAction(input) {
      await ready();
      return mod.activityAction(input);
    },
    async trialActivity(input) {
      await ready();
      return (await mod.trialActivity(input)).item;
    },
    async widgetChat(input) {
      await ready();
      return (await mod.widgetChat({ ...input, parentId: input.parentId ?? "" })).item;
    },
    async submitCompiledArtifact(input) {
      await ready();
      return mod.submitCompiledArtifact(input);
    },
    async getCompilerState(input) {
      await ready();
      return mod.getCompilerState(input);
    },
    async updateCompilerSettings(input) {
      await ready();
      return mod.updateCompilerSettings(input);
    },
    async recordCompilerRun(input) {
      await ready();
      return mod.recordCompilerRun(input);
    },
    async updateSourceSettings(input) {
      await ready();
      return mod.updateSourceSettings(input);
    },
    async recordSourceSync(input) {
      await ready();
      return mod.recordSourceSync(input);
    },
    async setCredential(input) {
      await ready();
      return mod.setCredential(input);
    },
    async protectCredential(input) {
      await ready();
      return mod.protectCredential(input);
    },
    async markFeedRead(input) {
      await ready();
      return mod.markFeedRead(input);
    },
    async setSignalMode(input) {
      await ready();
      return mod.setSignalMode(input);
    },
  };
}
