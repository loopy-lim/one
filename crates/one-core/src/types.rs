use std::collections::BTreeMap;

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct InitStoreInput {
    pub db_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
pub struct EmptyInput {}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ConnectSourceInput {
    pub source: String,
    pub seed_days: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DisconnectSourceInput {
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct IngestSamplesInput {
    pub samples: Vec<NormalizedMetricSample>,
    pub run_triggers: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SimulateGrowthEventInput {
    pub event_kind: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactIdInput {
    pub artifact_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RestoreVersionInput {
    pub artifact_id: String,
    pub version_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct VersionHistory {
    pub versions: Vec<HydratedArtifact>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DismissArtifactInput {
    pub artifact_id: String,
    pub reject_pattern: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ReorderPinnedInput {
    pub ordered_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApplyUserPolicyInput {
    pub action_type: String,
    pub related_metric_keys: Vec<String>,
    pub summary: String,
    pub parameters: BTreeMap<String, String>,
    pub artifact_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RemoveUserPolicyInput {
    pub policy_id: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityActionInput {
    pub artifact_id: String,
    pub request_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ActivityTrialInput {
    pub recipe_json: String,
    pub parent_id: String,
    pub requests_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetChatInput {
    pub recipe_json: String,
    pub parent_id: String,
    pub apply: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WidgetChatOutput {
    pub item: HydratedArtifact,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SubmitCompiledInput {
    pub artifact_json: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetricCatalogItem {
    pub key: String,
    pub domain: String,
    pub source: String,
    pub display_name: String,
    pub kind: String,
    pub unit: String,
    pub default_aggregation: String,
    pub dimensions: Vec<String>,
    pub recommended_primitives: Vec<String>,
    pub connected: bool,
    pub first_synced_at: Option<String>,
    pub sample_days: u32,
    pub sample_count: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedMetricSample {
    pub id: String,
    pub metric_key: String,
    pub timestamp: String,
    pub value: f64,
    pub dimensions: BTreeMap<String, String>,
    pub source_record_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DimensionFilter {
    pub field: String,
    pub mode: String,
    pub limit: Option<u32>,
    pub values: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MetricQuerySpec {
    pub id: String,
    pub metric_key: String,
    pub aggregation: String,
    pub range_days: u32,
    pub group_by: Option<String>,
    pub dimension_filter: Option<DimensionFilter>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AlertConditionSpec {
    pub id: String,
    pub query_id: String,
    pub operator: String,
    pub threshold: f64,
    pub cooldown_hours: u32,
    pub enabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct A2UIChildNode {
    pub id: String,
    pub component: String,
    pub props: BTreeMap<String, String>,
    pub data_bindings: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct A2UINode {
    pub id: String,
    pub component: String,
    pub props: BTreeMap<String, String>,
    pub data_bindings: BTreeMap<String, String>,
    pub children: Vec<A2UIChildNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GrowthArtifact {
    pub id: String,
    pub version: u32,
    pub status: String,
    pub target: String,
    pub slot_order: Option<u32>,
    pub title: String,
    pub rationale: String,
    pub queries: Vec<MetricQuerySpec>,
    pub view: A2UINode,
    pub alerts: Vec<AlertConditionSpec>,
    pub auto_add_policy: String,
    pub parent_artifact_id: Option<String>,
    pub created_at: String,
    pub confirmed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TimeSeriesPoint {
    pub label: String,
    pub value: f64,
    pub date: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct GroupedSeriesItem {
    pub group: String,
    pub value: f64,
    pub is_new: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DailyCountItem {
    pub date: String,
    pub count: u32,
    pub level: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PairedPoint {
    pub x: f64,
    pub y: f64,
    pub label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SuggestedAction {
    pub id: String,
    pub label: String,
    pub action_type: String,
    pub summary: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HydratedQueryResult {
    pub query_id: String,
    pub metric_key: String,
    pub unit: String,
    pub current_value: f64,
    pub previous_value: f64,
    pub delta_pct: f64,
    pub has_comparison: bool,
    pub target_value: Option<f64>,
    pub baseline_value: Option<f64>,
    pub z_score: Option<f64>,
    pub pearson_r: Option<f64>,
    pub time_series: Vec<TimeSeriesPoint>,
    pub grouped_series: Vec<GroupedSeriesItem>,
    pub daily_counts: Vec<DailyCountItem>,
    pub paired_series: Vec<PairedPoint>,
    pub summary: String,
    pub suggested_actions: Vec<SuggestedAction>,
    pub known_dimensions: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HydratedArtifact {
    pub activity_state_json: Option<String>,
    pub artifact: GrowthArtifact,
    pub hydrated_queries: BTreeMap<String, HydratedQueryResult>,
    pub can_rollback: bool,
    pub previous_version_title: Option<String>,
    pub previous_version_component: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UserPolicyRule {
    pub id: String,
    pub action_type: String,
    pub related_metric_keys: Vec<String>,
    pub summary: String,
    pub parameters: BTreeMap<String, String>,
    pub created_at: String,
    pub expires_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TriggerEvaluation {
    pub kind: String,
    pub fired: bool,
    pub reason: String,
    pub proposed_artifact_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactSummary {
    pub id: String,
    pub version: u32,
    pub status: String,
    pub target: String,
    pub title: String,
    pub component: String,
    pub metric_keys: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompilerMetricSummary {
    pub metric_key: String,
    pub display_name: String,
    pub domain: String,
    pub unit: String,
    pub default_aggregation: String,
    pub dimensions: Vec<String>,
    pub recommended_primitives: Vec<String>,
    pub sample_days: u32,
    pub latest_value: f64,
    pub seven_day_avg: f64,
    pub z_score: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompilerPayload {
    pub connected_metrics: Vec<CompilerMetricSummary>,
    pub today: String,
    pub evolution_stage: u32,
    pub active_artifacts: Vec<ArtifactSummary>,
    pub pending_artifacts: Vec<ArtifactSummary>,
    pub dismissed_artifacts: Vec<ArtifactSummary>,
    pub policy_rules: Vec<String>,
    pub allowed_primitives: Vec<String>,
    pub os_widget_primitives: Vec<String>,
    pub raw_telemetry_included: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct NotificationBudgetStatus {
    pub daily_limit: u32,
    pub sent_today: u32,
    pub weekly_proposal_limit: u32,
    pub proposed_this_week: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AppSnapshot {
    pub db_path: String,
    pub sources: Vec<MetricCatalogItem>,
    pub pinned: Vec<HydratedArtifact>,
    pub auto_feed: Vec<HydratedArtifact>,
    pub unread_feed_keys: Vec<String>,
    pub credentials: BTreeMap<String, String>,
    pub api_connections: BTreeMap<String, ApiConnection>,
    pub os_widgets: Vec<HydratedArtifact>,
    pub archived_count: u32,
    pub policies: Vec<UserPolicyRule>,
    pub last_triggers: Vec<TriggerEvaluation>,
    pub budget: NotificationBudgetStatus,
    pub evolution_stage: u32,
    pub source_settings: Vec<SourceSettings>,
    pub signal_mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompilerSettings {
    pub mode: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub auto_grow: bool,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompilerRun {
    pub trigger: String,
    pub outcome: String,
    pub detail: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CompilerState {
    pub settings: CompilerSettings,
    pub ready: bool,
    pub issues: Vec<String>,
    pub last_run: Option<CompilerRun>,
    pub auto_runs_today: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCompilerSettingsInput {
    pub mode: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub auto_grow: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecordCompilerRunInput {
    pub trigger: String,
    pub outcome: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SourceSettings {
    pub source: String,
    pub real_data: bool,
    pub account: String,
    pub token: String,
    pub repos: Vec<String>,
    pub sync_days: u32,
    pub auto_sync: bool,
    pub updated_at: String,
    pub last_sync_at: Option<String>,
    pub last_sync_detail: Option<String>,
    pub last_sync_outcome: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSourceSettingsInput {
    pub source: String,
    pub real_data: bool,
    pub account: String,
    pub token: String,
    pub repos: Vec<String>,
    pub sync_days: u32,
    pub auto_sync: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RecordSourceSyncInput {
    pub source: String,
    pub outcome: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApiConnection {
    pub plan_json: String,
    pub credential_scope: String,
    #[serde(default)]
    pub sealed_inputs: String,
    pub last_sync: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApiWidgetInput {
    pub plan_json: String,
    pub recipe_json: String,
    pub credential: String,
    pub value: f64,
    pub apply: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ApiReadingInput {
    pub metric_key: String,
    pub last_sync: String,
    pub value: f64,
    pub disconnect: bool,
    pub sealed_inputs: String,
    pub previous_inputs: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SetCredentialInput {
    pub scope: String,
    pub credential: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProtectCredentialInput {
    pub connection: String,
    pub previous: String,
    pub protected: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MarkFeedReadInput {
    pub keys: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SignalModeInput {
    pub mode: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SubmitCompiledOutput {
    pub accepted: bool,
    pub retried: bool,
    pub errors: Vec<String>,
    pub snapshot: AppSnapshot,
}
