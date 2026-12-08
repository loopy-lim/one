// ── unikit generated ────────────────────────────────────────
// File:   types.ts
// Source: schema.json (single source of truth for this file)
// Regen:  rustra codegen --config unikit.json
// Stage:  rust-probe schema → ts renderer
// DO NOT EDIT — changes will be overwritten and fail codegen --check.
// ────────────────────────────────────────────────────────────

export type { EngineClient, UnikitError } from '@unikit-bridge/rustra/types';
export { UnikitCommandError } from '@unikit-bridge/rustra/types';

export type MetricCatalogItem = {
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
};

export type HydratedArtifact = {
  artifact: GrowthArtifact;
  hydratedQueries: Record<string, HydratedQueryResult>;
  canRollback: boolean;
  previousVersionTitle?: string | null;
  previousVersionComponent?: string | null;
};

export type GrowthArtifact = {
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
};

export type MetricQuerySpec = {
  id: string;
  metricKey: string;
  aggregation: string;
  rangeDays: number;
  groupBy?: string | null;
  dimensionFilter?: DimensionFilter | null;
};

export type DimensionFilter = {
  field: string;
  mode: string;
  limit?: number | null;
  values: string[];
};

export type A2UINode = {
  id: string;
  component: string;
  props: Record<string, string>;
  dataBindings: Record<string, string>;
  children: A2UIChildNode[];
};

export type A2UIChildNode = {
  id: string;
  component: string;
  props: Record<string, string>;
  dataBindings: Record<string, string>;
};

export type AlertConditionSpec = {
  id: string;
  queryId: string;
  operator: string;
  threshold: number;
  cooldownHours: number;
  enabled: boolean;
};

export type HydratedQueryResult = {
  queryId: string;
  metricKey: string;
  unit: string;
  currentValue: number;
  previousValue: number;
  deltaPct: number;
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
};

export type TimeSeriesPoint = {
  label: string;
  value: number;
  date: string;
};

export type GroupedSeriesItem = {
  group: string;
  value: number;
  isNew: boolean;
};

export type DailyCountItem = {
  date: string;
  count: number;
  level: number;
};

export type PairedPoint = {
  x: number;
  y: number;
  label: string;
};

export type SuggestedAction = {
  id: string;
  label: string;
  actionType: string;
  summary: string;
};

export type UserPolicyRule = {
  id: string;
  actionType: string;
  relatedMetricKeys: string[];
  summary: string;
  parameters: Record<string, string>;
  createdAt: string;
  expiresAt?: string | null;
};

export type TriggerEvaluation = {
  kind: string;
  fired: boolean;
  reason: string;
  proposedArtifactIds: string[];
};

export type NotificationBudgetStatus = {
  dailyLimit: number;
  sentToday: number;
  weeklyProposalLimit: number;
  proposedThisWeek: number;
};

export type CompilerMetricSummary = {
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
};

export type ArtifactSummary = {
  id: string;
  version: number;
  status: string;
  target: string;
  title: string;
  component: string;
  metricKeys: string[];
};

export type CompilerSettings = {
  mode: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  autoGrow: boolean;
  updatedAt: string;
};

export type CompilerRun = {
  trigger: string;
  outcome: string;
  detail: string;
  createdAt: string;
};

export type NormalizedMetricSample = {
  id: string;
  metricKey: string;
  timestamp: string;
  value: number;
  dimensions: Record<string, string>;
  sourceRecordId?: string | null;
};

export type AppSnapshot = {
  dbPath: string;
  sources: MetricCatalogItem[];
  pinned: HydratedArtifact[];
  autoFeed: HydratedArtifact[];
  osWidgets: HydratedArtifact[];
  archivedCount: number;
  policies: UserPolicyRule[];
  lastTriggers: TriggerEvaluation[];
  budget: NotificationBudgetStatus;
  evolutionStage: number;
};

export type ApplyUserPolicyInput = {
  actionType: string;
  relatedMetricKeys: string[];
  summary: string;
  parameters: Record<string, string>;
  artifactId?: string | null;
};

export type ArtifactIdInput = {
  artifactId: string;
};

export type ConnectSourceInput = {
  source: string;
  seedDays: number;
};

export type DisconnectSourceInput = {
  source: string;
};

export type DismissArtifactInput = {
  artifactId: string;
  rejectPattern: boolean;
};

export type EmptyInput = Record<string, unknown>;

export type CompilerPayload = {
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
};

export type CompilerState = {
  settings: CompilerSettings;
  ready: boolean;
  issues: string[];
  lastRun?: CompilerRun | null;
  autoRunsToday: number;
};

export type IngestSamplesInput = {
  samples: NormalizedMetricSample[];
  runTriggers: boolean;
};

export type InitStoreInput = {
  dbPath: string;
};

export type RecordCompilerRunInput = {
  trigger: string;
  outcome: string;
  detail: string;
};

export type RemoveUserPolicyInput = {
  policyId: string;
};

export type ReorderPinnedInput = {
  orderedIds: string[];
};

export type SimulateGrowthEventInput = {
  eventKind: string;
};

export type SubmitCompiledInput = {
  artifactJson: string;
};

export type SubmitCompiledOutput = {
  accepted: boolean;
  retried: boolean;
  errors: string[];
  snapshot: AppSnapshot;
};

export type UpdateCompilerSettingsInput = {
  mode: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  autoGrow: boolean;
};
