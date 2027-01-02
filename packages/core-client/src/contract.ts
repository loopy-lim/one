export type MetricKind = "counter" | "gauge" | "duration" | "event";
export type AggregationType = "sum" | "avg" | "latest" | "max" | "min";
export type MetricDomain = "daily" | "health" | "dev" | "time" | "finance" | "system" | "custom";
export type ArtifactStatus = "proposed" | "active" | "patch_pending" | "archived";
export type SurfaceTarget = "app_pinned" | "app_autofeed" | "os_widget";
export type AutoAddPolicy = "append_series" | "propose_patch" | "propose_widget";
export type PolicyActionType =
  | "exception_label"
  | "threshold_override"
  | "reject_pattern"
  | "goal_target";
export type TriggerKind = "capability" | "maturity" | "cross_domain" | "anomaly_decay";
export type SignalMode = "cobalt" | "emerald" | "coral" | "violet" | "amber" | "monochrome";

export type SemanticPrimitiveId =
  | "MetricStatCard"
  | "ProgressRing"
  | "TrendAgainstBaseline"
  | "PeriodComparisonBar"
  | "ActivityHeatmap"
  | "CorrelationScatter"
  | "ActionAlertBanner";

export interface MetricCatalogItem {
  key: string;
  domain: string;
  source: string;
  displayName: string;
  kind: string;
  unit: string;
  defaultAggregation: string;
  dimensions: string[];
  recommendedPrimitives: string[];
  connected: boolean;
  firstSyncedAt?: string | null;
  sampleDays: number;
  sampleCount: number;
}

export interface NormalizedMetricSample {
  id: string;
  metricKey: string;
  timestamp: string;
  value: number;
  dimensions: Record<string, string>;
  sourceRecordId?: string | null;
}

export interface DimensionFilter {
  field: string;
  mode: string;
  limit?: number | null;
  values: string[];
}

export interface MetricQuerySpec {
  id: string;
  metricKey: string;
  aggregation: string;
  rangeDays: number;
  groupBy?: string | null;
  dimensionFilter?: DimensionFilter | null;
}

export interface AlertConditionSpec {
  id: string;
  queryId: string;
  operator: string;
  threshold: number;
  cooldownHours: number;
  enabled: boolean;
}

export interface A2UIChildNode {
  id: string;
  component: string;
  props: Record<string, string>;
  dataBindings: Record<string, string>;
}

export interface A2UINode {
  id: string;
  component: string;
  props: Record<string, string>;
  dataBindings: Record<string, string>;
  children: A2UIChildNode[];
}

export interface GrowthArtifact {
  id: string;
  version: number;
  status: string;
  target: string;
  slotOrder?: number | null;
  title: string;
  rationale: string;
  queries: MetricQuerySpec[];
  view: A2UINode;
  alerts: AlertConditionSpec[];
  autoAddPolicy: string;
  parentArtifactId?: string | null;
  createdAt: string;
  confirmedAt?: string | null;
}

export interface TimeSeriesPoint {
  label: string;
  value: number;
  date: string;
}

export interface GroupedSeriesItem {
  group: string;
  value: number;
  isNew: boolean;
}

export interface DailyCountItem {
  date: string;
  count: number;
  level: number;
}

export interface PairedPoint {
  x: number;
  y: number;
  label: string;
}

export interface SuggestedAction {
  id: string;
  label: string;
  actionType: string;
  summary: string;
}

export interface HydratedQueryResult {
  queryId: string;
  metricKey: string;
  unit: string;
  currentValue: number;
  previousValue: number;
  deltaPct: number;
  hasComparison?: boolean;
  targetValue?: number | null;
  baselineValue?: number | null;
  zScore?: number | null;
  pearsonR?: number | null;
  timeSeries: TimeSeriesPoint[];
  groupedSeries: GroupedSeriesItem[];
  dailyCounts: DailyCountItem[];
  pairedSeries: PairedPoint[];
  summary: string;
  suggestedActions: SuggestedAction[];
  knownDimensions: string[];
}

export interface HydratedArtifact {
  activityStateJson?: string | null;
  artifact: GrowthArtifact;
  hydratedQueries: Record<string, HydratedQueryResult>;
  canRollback: boolean;
  previousVersionTitle?: string | null;
  previousVersionComponent?: string | null;
}

export interface UserPolicyRule {
  id: string;
  actionType: string;
  relatedMetricKeys: string[];
  summary: string;
  parameters: Record<string, string>;
  createdAt: string;
  expiresAt?: string | null;
}

export interface TriggerEvaluation {
  kind: string;
  fired: boolean;
  reason: string;
  proposedArtifactIds: string[];
}

export interface ArtifactSummary {
  id: string;
  version: number;
  status: string;
  target: string;
  title: string;
  component: string;
  metricKeys: string[];
}

export interface CompilerMetricSummary {
  metricKey: string;
  displayName: string;
  domain: string;
  unit: string;
  defaultAggregation: string;
  dimensions: string[];
  recommendedPrimitives: string[];
  sampleDays: number;
  latestValue: number;
  sevenDayAvg: number;
  zScore: number;
}

export interface CompilerPayload {
  connectedMetrics: CompilerMetricSummary[];
  today: string;
  evolutionStage: number;
  activeArtifacts: ArtifactSummary[];
  pendingArtifacts: ArtifactSummary[];
  dismissedArtifacts: ArtifactSummary[];
  policyRules: string[];
  allowedPrimitives: string[];
  osWidgetPrimitives: string[];
  rawTelemetryIncluded: boolean;
}

export type CompilerMode = "managed" | "local" | "byok";
export type CompilerRunTrigger = "auto" | "manual";
export type CompilerRunOutcome = "accepted" | "rejected" | "failed";

export interface CompilerSettings {
  mode: CompilerMode | string;
  baseUrl: string;
  apiKey: string;
  model: string;
  autoGrow: boolean;
  updatedAt: string;
}

export interface CompilerRun {
  trigger: CompilerRunTrigger | string;
  outcome: CompilerRunOutcome | string;
  detail: string;
  createdAt: string;
}

export interface CompilerState {
  settings: CompilerSettings;
  ready: boolean;
  issues: string[];
  lastRun?: CompilerRun | null;
  autoRunsToday: number;
}

export interface UpdateCompilerSettingsInput {
  mode: CompilerMode | string;
  baseUrl: string;
  apiKey: string;
  model: string;
  autoGrow: boolean;
}

export interface RecordCompilerRunInput {
  trigger: CompilerRunTrigger | string;
  outcome: CompilerRunOutcome | string;
  detail: string;
}

export interface NotificationBudgetStatus {
  dailyLimit: number;
  sentToday: number;
  weeklyProposalLimit: number;
  proposedThisWeek: number;
}

export type SourceKey = "github" | "health_connect" | "healthkit" | "usage";

export interface SourceSettings {
  source: string;
  realData: boolean;
  account: string;
  token: string;
  repos: string[];
  syncDays: number;
  autoSync: boolean;
  updatedAt: string;
  lastSyncAt?: string | null;
  lastSyncDetail?: string | null;
  lastSyncOutcome?: string | null;
}

export interface UpdateSourceSettingsInput {
  source: string;
  realData: boolean;
  account: string;
  token: string;
  repos: string[];
  syncDays: number;
  autoSync: boolean;
}

export type SourceSyncOutcome = "accepted" | "failed";

export interface RecordSourceSyncInput {
  source: string;
  outcome: SourceSyncOutcome | string;
  detail: string;
}

export interface ApiConnectionRecord {
  planJson: string;
  credentialScope: string;
  sealedInputs?: string;
  lastSync: string;
}

export interface ApiWidgetInput {
  planJson: string;
  credential: string;
  recipeJson: string;
  value: number;
  apply: boolean;
}

export interface AppSnapshot {
  dbPath: string;
  sources: MetricCatalogItem[];
  sourceSettings: SourceSettings[];
  pinned: HydratedArtifact[];
  autoFeed: HydratedArtifact[];
  unreadFeedKeys: string[];
  credentials: Record<string, string>;
  apiConnections: Record<string, ApiConnectionRecord>;
  osWidgets: HydratedArtifact[];
  archivedCount: number;
  policies: UserPolicyRule[];
  lastTriggers: TriggerEvaluation[];
  budget: NotificationBudgetStatus;
  evolutionStage: number;
  signalMode: string;
}

export interface WidgetChatInput {
  recipeJson: string;
  parentId: string | null;
  apply: boolean;
}

export interface SubmitCompiledOutput {
  accepted: boolean;
  retried: boolean;
  errors: string[];
  snapshot: AppSnapshot;
}

export interface CodexQuota {
  binding: string;
  windows: { seconds: 18000 | 604800; used: number; resetAt?: number }[];
}

export interface OneEngineClient {
  codexQuota?: (binding: string) => Promise<CodexQuota>;
  googleAccess?: (interactive: boolean) => Promise<{ access: string; binding: string }>;
  browserOAuth?: import('./browserOAuth').BrowserOAuth;
  publicClients?: import('./oauthClients').ClientCache;
  initStore(input: { dbPath: string }): Promise<AppSnapshot>;
  getSnapshot(input: Record<string, never>): Promise<AppSnapshot>;
  connectSource(input: { source: string; seedDays: number }): Promise<AppSnapshot>;
  disconnectSource(input: { source: string }): Promise<AppSnapshot>;
  ingestSamples(input: {
    samples: NormalizedMetricSample[];
    runTriggers: boolean;
  }): Promise<AppSnapshot>;
  simulateGrowthEvent(input: { eventKind: string }): Promise<AppSnapshot>;
  confirmArtifact(input: { artifactId: string }): Promise<AppSnapshot>;
  versionHistory(input: { artifactId: string }): Promise<{ versions: HydratedArtifact[] }>;
  restoreVersion(input: { artifactId: string; versionId: string }): Promise<AppSnapshot>;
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
  getCompilerPayload(input: Record<string, never>): Promise<CompilerPayload>;
  apiWidget(input: ApiWidgetInput): Promise<HydratedArtifact>;
  apiReading(input: {metricKey:string; lastSync:string; value:number; disconnect:boolean; sealedInputs?:string; previousInputs?:string}): Promise<AppSnapshot>;
  activityAction(input: { artifactId: string; requestJson: string }): Promise<AppSnapshot>;
  trialActivity(input: { recipeJson: string; parentId: string; requestsJson: string }): Promise<HydratedArtifact>;
  widgetChat(input: WidgetChatInput): Promise<HydratedArtifact>;
  submitCompiledArtifact(input: { artifactJson: string }): Promise<SubmitCompiledOutput>;
  getCompilerState(input: Record<string, never>): Promise<CompilerState>;
  updateCompilerSettings(input: UpdateCompilerSettingsInput): Promise<CompilerState>;
  recordCompilerRun(input: RecordCompilerRunInput): Promise<CompilerState>;
  updateSourceSettings(input: UpdateSourceSettingsInput): Promise<AppSnapshot>;
  recordSourceSync(input: RecordSourceSyncInput): Promise<AppSnapshot>;
  setCredential(input: {scope: string; credential: string}): Promise<AppSnapshot>;
  protectCredential(input: { connection: string; previous: string; protected: string }): Promise<AppSnapshot>;
  markFeedRead(input: { keys: string[] }): Promise<AppSnapshot>;
  setSignalMode(input: { mode: SignalMode }): Promise<AppSnapshot>;
}
