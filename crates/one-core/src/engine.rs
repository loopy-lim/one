use std::path::PathBuf;

use chrono::{NaiveDate, Utc};
use unikit_bridge::{Result, UnikitError};

use crate::domain::{
    DAILY_ALERT_LIMIT, PolicyAction, Primitive, Source, Status, TriggerKind, WEEKLY_PROPOSAL_LIMIT,
};
use crate::hash::stable_id;
use crate::seeds;
use crate::store::{AlertEvent, SampleRow, Store};
use crate::triggers;
use crate::types::{
    ApplyUserPolicyInput, GrowthArtifact, MetricCatalogItem, NormalizedMetricSample,
    NotificationBudgetStatus, TriggerEvaluation, UserPolicyRule,
};

#[derive(Debug, Clone, Copy)]
enum Clock {
    System,
    Fixed(NaiveDate),
}

#[derive(Debug)]
pub struct Engine {
    pub(crate) store: Store,
    clock: Clock,
    pub(crate) last_triggers: Vec<TriggerEvaluation>,
}

#[derive(Debug, PartialEq)]
pub(crate) enum ProposalOutcome {
    Proposed,
    Duplicate,
    Blocked(&'static str),
}

#[derive(Debug, Clone)]
pub(crate) enum BudgetGate {
    Exempt,
    WeeklyLimited,
    DailyAlert {
        metric_key: String,
        z_score: f64,
        value: f64,
        cooldown_hours: u32,
    },
}

pub fn default_db_path() -> PathBuf {
    if let Ok(path) = std::env::var("ONE_DB_PATH") {
        let trimmed = path.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    std::env::temp_dir().join("one_personal_os.sqlite")
}

pub(crate) fn invalid(detail: impl Into<String>) -> UnikitError {
    UnikitError::invalid_args(detail.into())
}

pub(crate) fn metric_keys_of(artifact: &GrowthArtifact) -> Vec<String> {
    let mut keys = Vec::new();
    for query in &artifact.queries {
        if !keys.contains(&query.metric_key) {
            keys.push(query.metric_key.clone());
        }
    }
    keys
}

pub(crate) fn sorted_set(keys: &[String]) -> Vec<String> {
    let mut sorted = keys.to_vec();
    sorted.sort();
    sorted.dedup();
    sorted
}

impl Engine {
    pub fn open_memory() -> Result<Self> {
        Self::open(":memory:")
    }

    pub fn open(path: &str) -> Result<Self> {
        Ok(Self {
            store: Store::open(path)?,
            clock: Clock::System,
            last_triggers: unevaluated_triggers(),
        })
    }

    pub fn with_today(mut self, today: NaiveDate) -> Self {
        self.set_today(today);
        self
    }

    pub fn set_today(&mut self, today: NaiveDate) {
        self.clock = Clock::Fixed(today);
    }

    pub fn today(&self) -> NaiveDate {
        match self.clock {
            Clock::System => Utc::now().date_naive(),
            Clock::Fixed(today) => today,
        }
    }

    pub(crate) fn local_today(&self) -> NaiveDate {
        match self.clock {
            Clock::System => chrono::Local::now().date_naive(),
            Clock::Fixed(today) => today,
        }
    }

    pub fn db_path(&self) -> &str {
        self.store.path()
    }

    pub fn init_store(&mut self, db_path: &str) -> Result<()> {
        let path = if db_path.is_empty() {
            default_db_path().to_string_lossy().into_owned()
        } else {
            db_path.to_string()
        };
        self.store = Store::open(&path)?;
        self.last_triggers = unevaluated_triggers();
        Ok(())
    }

    pub fn connect_source(&mut self, source: &str, seed_days: u32) -> Result<()> {
        let source = parse_source(source)?;
        self.ensure_connected(source, seed_days)?;
        self.run_triggers()
    }

    pub(crate) fn ensure_connected(&mut self, source: Source, seed_days: u32) -> Result<()> {
        let today = if source == Source::Daily {
            self.local_today()
        } else {
            self.today()
        };
        self.store
            .set_connected(source.metric_keys(), source.as_str(), &today.to_string())?;
        if seed_days > 0 {
            self.store.delete_samples(source.metric_keys(), false)?;
            let samples = seeds::seed_samples(source, today, seed_days);
            self.ingest_samples(&samples, false)?;
        }
        Ok(())
    }

    pub fn disconnect_source(&mut self, source: &str) -> Result<()> {
        let source = parse_source(source)?;
        self.store.set_disconnected(source.metric_keys())
    }

    pub fn ingest_samples(
        &mut self,
        samples: &[NormalizedMetricSample],
        run_triggers: bool,
    ) -> Result<()> {
        let catalog = self.store.catalog()?;
        let mut rows = Vec::with_capacity(samples.len());
        for sample in samples {
            validate_sample(sample, &catalog)?;
            let row = SampleRow::from_sample(sample).ok_or_else(|| {
                invalid(format!(
                    "sample '{}' has an unparseable timestamp '{}'",
                    sample.id, sample.timestamp
                ))
            })?;
            rows.push(row);
        }
        let is_manual = |row: &SampleRow| {
            row.metric_key.starts_with("daily.")
                && row.id == format!("daily:{}:{}", row.metric_key, row.day)
        };
        if rows.iter().any(is_manual) {
            return self.api_transaction(true, |engine| {
                for row in rows {
                    if is_manual(&row) {
                        let prior = engine
                            .store
                            .samples_in_range(&row.metric_key, row.day, row.day)?
                            .into_iter()
                            .find(|r| r.id == row.id)
                            .map(|r| r.value);
                        let inverse = crate::store::actions::Inverse {
                            sample: Some((row.id.clone(), prior)),
                            entry: None,
                        };
                        engine.store.log_action(
                            &row.metric_key,
                            &Utc::now().to_rfc3339(),
                            "오늘 합계",
                            row.value,
                            &inverse,
                        )?;
                    }
                    engine.store.insert_samples(&[row])?;
                }
                if run_triggers {
                    engine.run_triggers()?;
                }
                Ok(())
            });
        }
        self.store.insert_samples(&rows)?;
        if run_triggers {
            self.run_triggers()?;
        }
        Ok(())
    }

    pub fn apply_user_policy(&mut self, input: &ApplyUserPolicyInput) -> Result<()> {
        let action = PolicyAction::parse(&input.action_type)
            .ok_or_else(|| invalid(format!("unknown actionType '{}'", input.action_type)))?;
        let artifact = match input.artifact_id.as_deref() {
            Some(id) if !id.is_empty() => Some(self.require_artifact(id)?),
            _ => None,
        };
        let mut keys = input.related_metric_keys.clone();
        if keys.is_empty() {
            keys = artifact.as_ref().map(metric_keys_of).ok_or_else(|| {
                invalid("relatedMetricKeys are required when artifactId is omitted")
            })?;
        }
        let catalog = self.store.catalog()?;
        for key in &keys {
            if !catalog.iter().any(|metric| &metric.key == key) {
                return Err(invalid(format!(
                    "unknown metricKey '{key}' in relatedMetricKeys"
                )));
            }
        }
        let summary = if input.summary.is_empty() {
            default_policy_summary(action, &keys, artifact.as_ref())
        } else {
            input.summary.clone()
        };
        let mut parameters = input.parameters.clone();
        let parameter_key = action.parameter_key();
        if !parameters.contains_key(parameter_key) {
            let derived = self.derive_parameter(action, &keys, &summary)?;
            parameters.insert(parameter_key.to_string(), derived);
        }
        let policy = UserPolicyRule {
            id: stable_id(
                "pol",
                &[
                    action.as_str(),
                    &sorted_set(&keys).join(","),
                    &encode(&parameters)?,
                ],
            ),
            action_type: action.as_str().to_string(),
            related_metric_keys: keys,
            summary,
            parameters,
            created_at: self.today().to_string(),
            expires_at: None,
        };
        self.store.upsert_policy(&policy)?;
        let dismisses_alert = action != PolicyAction::GoalTarget
            && artifact
                .as_ref()
                .is_some_and(|alert| alert.view.component == Primitive::ActionAlertBanner.as_str());
        if dismisses_alert && let Some(alert) = artifact {
            self.archive(&alert.id)?;
        }
        Ok(())
    }

    pub fn remove_user_policy(&mut self, policy_id: &str) -> Result<()> {
        if !self.store.delete_policy(policy_id)? {
            return Err(invalid(format!("policy not found: {policy_id}")));
        }
        Ok(())
    }

    pub fn budget(&self) -> Result<NotificationBudgetStatus> {
        let today = self.today();
        Ok(NotificationBudgetStatus {
            daily_limit: DAILY_ALERT_LIMIT,
            sent_today: self
                .store
                .count_created_on(&[TriggerKind::AnomalyDecay], today)?,
            weekly_proposal_limit: WEEKLY_PROPOSAL_LIMIT,
            proposed_this_week: self.store.count_created_since(
                &[TriggerKind::Maturity, TriggerKind::CrossDomain],
                today - chrono::Duration::days(6),
            )?,
        })
    }

    pub fn evolution_stage(&self) -> Result<u32> {
        let store = &self.store;
        if store.has_active_with_trigger(&[TriggerKind::Compiled])? {
            return Ok(4);
        }
        if store.has_active_with_trigger(&[TriggerKind::Maturity, TriggerKind::CrossDomain])? {
            return Ok(3);
        }
        if store.has_active_with_trigger(&TriggerKind::ALL)? {
            return Ok(2);
        }
        if store.catalog()?.iter().any(|metric| metric.connected) {
            return Ok(1);
        }
        Ok(0)
    }

    pub(crate) fn catalog_item(&self, metric_key: &str) -> Result<MetricCatalogItem> {
        self.store
            .catalog()?
            .into_iter()
            .find(|metric| metric.key == metric_key)
            .ok_or_else(|| invalid(format!("unknown metricKey '{metric_key}'")))
    }

    pub(crate) fn require_artifact(&self, id: &str) -> Result<GrowthArtifact> {
        self.store
            .artifact(id)?
            .ok_or_else(|| invalid(format!("artifact not found: {id}")))
    }

    pub(crate) fn archive(&mut self, id: &str) -> Result<()> {
        let mut artifact = self.require_artifact(id)?;
        let trigger = self
            .store
            .trigger_kind(id)?
            .ok_or_else(|| invalid(format!("artifact not found: {id}")))?;
        artifact.status = Status::Archived.as_str().to_string();
        artifact.slot_order = None;
        self.store.upsert_artifact(&artifact, trigger)?;
        Ok(())
    }

    pub(crate) fn propose(
        &mut self,
        gate: BudgetGate,
        trigger: TriggerKind,
        artifact: GrowthArtifact,
    ) -> Result<ProposalOutcome> {
        if self.store.artifact(&artifact.id)?.is_some() {
            return Ok(ProposalOutcome::Duplicate);
        }
        match &gate {
            BudgetGate::Exempt => {}
            BudgetGate::WeeklyLimited => {
                if self.budget()?.proposed_this_week >= WEEKLY_PROPOSAL_LIMIT {
                    return Ok(ProposalOutcome::Blocked(WEEKLY_LIMIT_REASON));
                }
            }
            BudgetGate::DailyAlert {
                metric_key,
                z_score,
                value,
                cooldown_hours,
            } => {
                let today = self.today();
                let cooling = self
                    .store
                    .last_alert_day(metric_key)?
                    .is_some_and(|last| (today - last).num_hours() < i64::from(*cooldown_hours));
                if cooling {
                    return Ok(ProposalOutcome::Blocked(COOLDOWN_REASON));
                }
                if self.budget()?.sent_today >= DAILY_ALERT_LIMIT {
                    return Ok(ProposalOutcome::Blocked(DAILY_LIMIT_REASON));
                }
                self.store.record_alert(&AlertEvent {
                    id: artifact.id.clone(),
                    artifact_id: artifact.id.clone(),
                    metric_key: metric_key.clone(),
                    z_score: *z_score,
                    value: *value,
                    created_at: today.to_string(),
                })?;
            }
        }
        self.store.upsert_artifact(&artifact, trigger)?;
        Ok(ProposalOutcome::Proposed)
    }

    pub fn run_triggers(&mut self) -> Result<()> {
        self.last_triggers = triggers::run_all(self)?;
        Ok(())
    }

    pub(crate) fn is_rejected(&self, keys: &[String]) -> Result<bool> {
        let target = sorted_set(keys);
        Ok(self.store.policies()?.iter().any(|policy| {
            policy.action_type == PolicyAction::RejectPattern.as_str()
                && sorted_set(&policy.related_metric_keys) == target
        }))
    }

    pub(crate) fn latest_policy(
        &self,
        action: PolicyAction,
        metric_key: &str,
    ) -> Result<Option<UserPolicyRule>> {
        Ok(self.store.policies()?.into_iter().rfind(|policy| {
            policy.action_type == action.as_str()
                && policy
                    .related_metric_keys
                    .iter()
                    .any(|key| key == metric_key)
        }))
    }

    pub(crate) fn anomaly_threshold(&self, metric_key: &str) -> Result<f64> {
        let overridden = self
            .latest_policy(PolicyAction::ThresholdOverride, metric_key)?
            .and_then(|policy| {
                policy
                    .parameters
                    .get("threshold")
                    .and_then(|t| t.parse().ok())
            });
        Ok(overridden.unwrap_or(crate::domain::DEFAULT_ANOMALY_THRESHOLD))
    }

    pub(crate) fn goal_target(&self, metric_key: &str) -> Result<Option<f64>> {
        Ok(self
            .latest_policy(PolicyAction::GoalTarget, metric_key)?
            .and_then(|policy| {
                policy
                    .parameters
                    .get("targetValue")
                    .and_then(|v| v.parse().ok())
            }))
    }
    fn derive_parameter(
        &self,
        action: PolicyAction,
        keys: &[String],
        summary: &str,
    ) -> Result<String> {
        let value = match action {
            PolicyAction::GoalTarget => {
                return Err(invalid("goal_target requires parameters.targetValue"));
            }
            PolicyAction::ThresholdOverride => {
                let current = match keys.first() {
                    Some(key) => self.anomaly_threshold(key)?,
                    None => crate::domain::DEFAULT_ANOMALY_THRESHOLD,
                };
                (current + 1.0).to_string()
            }
            PolicyAction::ExceptionLabel => summary.to_string(),
            PolicyAction::RejectPattern => sorted_set(keys).join(","),
        };
        Ok(value)
    }
}

const WEEKLY_LIMIT_REASON: &str = "주간 자동 제안 한도 도달";
const COOLDOWN_REASON: &str = "쿨다운 중";
const DAILY_LIMIT_REASON: &str = "일일 알림 한도 도달";

pub(crate) fn parse_source(source: &str) -> Result<Source> {
    Source::parse(source).ok_or_else(|| invalid(format!("unknown source '{source}'")))
}

fn validate_sample(sample: &NormalizedMetricSample, catalog: &[MetricCatalogItem]) -> Result<()> {
    if sample.id.is_empty() {
        return Err(invalid("sample id must not be empty"));
    }
    let metric = catalog
        .iter()
        .find(|metric| metric.key == sample.metric_key)
        .ok_or_else(|| invalid(format!("unknown metricKey '{}'", sample.metric_key)))?;
    if metric.source == "activity" {
        return Err(invalid("기록 위젯의 버튼을 사용하세요."));
    }
    if !sample.value.is_finite() {
        return Err(invalid(format!(
            "sample '{}' has a non-finite value",
            sample.id
        )));
    }
    for (field, value) in &sample.dimensions {
        if !metric.dimensions.contains(field) {
            return Err(invalid(format!(
                "sample '{}' uses unknown dimension '{field}' for {}",
                sample.id, metric.key
            )));
        }
        if value.is_empty() {
            return Err(invalid(format!(
                "sample '{}' has an empty dimension value for '{field}'",
                sample.id
            )));
        }
    }
    Ok(())
}

fn default_policy_summary(
    action: PolicyAction,
    keys: &[String],
    artifact: Option<&GrowthArtifact>,
) -> String {
    match (action, artifact) {
        (PolicyAction::RejectPattern, Some(artifact)) => format!("제안 거절: {}", artifact.title),
        (_, Some(artifact)) => format!("{} 정책: {}", action.as_str(), artifact.title),
        (_, None) => format!("{} 정책: {}", action.as_str(), keys.join(", ")),
    }
}

fn encode<T: serde::Serialize>(value: &T) -> Result<String> {
    serde_json::to_string(value).map_err(|error| UnikitError::internal(error.to_string()))
}

fn unevaluated_triggers() -> Vec<TriggerEvaluation> {
    TriggerKind::ALL
        .iter()
        .map(|kind| TriggerEvaluation {
            kind: kind.as_str().to_string(),
            fired: false,
            reason: "평가 전".to_string(),
            proposed_artifact_ids: Vec::new(),
        })
        .collect()
}
