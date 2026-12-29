use std::collections::{BTreeMap, BTreeSet};

use chrono::{Datelike, Duration, NaiveDate};
use unikit_bridge::{Result, UnikitError};

use crate::domain::{
    NEW_GROUP_WINDOW_DAYS, PolicyAction, Primitive, Source, Status, SurfaceTarget, format_value,
    unit_label,
};
use crate::engine::{Engine, invalid, metric_keys_of};
use crate::seeds;
use crate::stats::{
    Aggregation, DailyPoints, aggregate, day_label, heatmap_level, mean, pearson, percent_change,
    round2, z_score,
};
use crate::templates;
use crate::types::{
    AppSnapshot, ApplyUserPolicyInput, DailyCountItem, DimensionFilter, GroupedSeriesItem,
    GrowthArtifact, HydratedArtifact, HydratedQueryResult, MetricCatalogItem, MetricQuerySpec,
    PairedPoint, SuggestedAction, TimeSeriesPoint,
};

pub(crate) fn daily_points(
    engine: &Engine,
    metric: &MetricCatalogItem,
    filter: Option<&DimensionFilter>,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<DailyPoints> {
    let samples = engine.store.samples_in_range(&metric.key, start, end)?;
    let manual_days: BTreeSet<_> = samples
        .iter()
        .filter(|row| metric.source == Source::Daily.as_str() && row.id.starts_with("daily:"))
        .map(|row| row.day)
        .collect();
    let per_day = Aggregation::parse(&metric.default_aggregation).unwrap_or(Aggregation::Latest);
    let mut by_day: BTreeMap<NaiveDate, Vec<f64>> = BTreeMap::new();
    for sample in samples {
        if sample.id.starts_with("seed:") && manual_days.contains(&sample.day) {
            continue;
        }
        if filter.is_none_or(|filter| allows(filter, &sample.dimensions)) {
            by_day.entry(sample.day).or_default().push(sample.value);
        }
    }
    Ok(by_day
        .into_iter()
        .map(|(day, values)| (day, aggregate(&values, per_day)))
        .collect())
}

fn allows(filter: &DimensionFilter, dimensions: &BTreeMap<String, String>) -> bool {
    match filter.mode.as_str() {
        "values" => dimensions
            .get(&filter.field)
            .is_some_and(|value| filter.values.contains(value)),
        "exists" => dimensions.contains_key(&filter.field),
        _ => true,
    }
}

fn window_value(window: &DailyPoints, aggregation: Aggregation) -> f64 {
    let values: Vec<f64> = window.iter().map(|point| point.1).collect();
    aggregate(&values, aggregation)
}

fn feed_key(item: &HydratedArtifact) -> String {
    format!("{}:{}", item.artifact.id, item.artifact.version)
}

fn window_values(
    current: &DailyPoints,
    previous: &DailyPoints,
    aggregation: Aggregation,
) -> (f64, f64) {
    if aggregation == Aggregation::Latest {
        let current_value = current.last().map_or(0.0, |point| point.1);
        let previous_value = current
            .iter()
            .rev()
            .nth(1)
            .or(previous.last())
            .map_or(0.0, |point| point.1);
        return (current_value, previous_value);
    }
    (
        window_value(current, aggregation),
        window_value(previous, aggregation),
    )
}

fn resolve_query(
    engine: &Engine,
    artifact: &GrowthArtifact,
    spec: &MetricQuerySpec,
    partner: Option<&MetricQuerySpec>,
) -> Result<HydratedQueryResult> {
    let metric = engine.catalog_item(&spec.metric_key)?;
    let range_days = i64::from(spec.range_days.clamp(1, crate::compiler::MAX_RANGE_DAYS));
    let daily = metric.source == Source::Daily.as_str() || metric.source == "activity";
    let end = if daily {
        engine.local_today()
    } else {
        engine.today()
    };
    let start = end - Duration::days(range_days - 1);
    let filter = spec.dimension_filter.as_ref();
    let points = daily_points(
        engine,
        &metric,
        filter,
        start - Duration::days(range_days),
        end,
    )?;
    let (previous_window, current_window): (DailyPoints, DailyPoints) =
        points.into_iter().partition(|point| point.0 < start);
    let aggregation = Aggregation::parse(&spec.aggregation).unwrap_or_else(|| {
        Aggregation::parse(&metric.default_aggregation).unwrap_or(Aggregation::Latest)
    });
    let window_hours = (metric.source == "activity")
        .then(|| crate::activity::Activity::hours(artifact))
        .flatten();
    let awaiting_today = daily
        && aggregation == Aggregation::Latest
        && current_window.last().is_none_or(|point| point.0 != end);
    let collection = metric.source == "activity"
        && crate::activity::Activity::from_artifact(artifact).is_some_and(|spec| spec.collection());
    let (current, previous) = if collection {
        (
            engine
                .store
                .entries(&metric.key)?
                .iter()
                .filter(|e| !e.done)
                .count() as f64,
            0.0,
        )
    } else if let Some(hours) = window_hours {
        (
            crate::activity::window_total(engine, &metric.key, hours, chrono::Utc::now())?,
            0.0,
        )
    } else if awaiting_today {
        (0.0, 0.0)
    } else {
        window_values(&current_window, &previous_window, aggregation)
    };
    let current_window = if window_hours.is_some() || collection {
        vec![(end, current)]
    } else {
        current_window
    };
    let current_values: Vec<f64> = current_window.iter().map(|point| point.1).collect();
    let baseline = mean(&current_values);
    let z = current_window
        .last()
        .filter(|_| current_values.len() > 1)
        .and_then(|last| z_score(last.1, &current_values[..current_values.len() - 1]));
    let grouped_series = match spec.group_by.as_deref() {
        Some(field) => grouped_series(engine, &metric, field, filter, start, end, aggregation)?,
        None => Vec::new(),
    };
    let known_dimensions = known_dimensions(engine, &metric, spec, start, end)?;
    let daily_counts = daily_counts(&current_window, start, range_days);
    let (paired_series, pearson_r) = match partner {
        Some(partner) if partner.metric_key != spec.metric_key => {
            paired_series(engine, &current_window, partner, start, end)?
        }
        _ => (Vec::new(), None),
    };
    let target_value = if metric.key == crate::domain::QUOTA_LEFT {
        Some(100.0)
    } else {
        engine.goal_target(&metric.key)?.or_else(|| {
            artifact
                .view
                .props
                .get("targetValue")
                .and_then(|value| value.parse().ok())
        })
    };
    let is_alert = artifact.view.component == Primitive::ActionAlertBanner.as_str();
    let suggested_actions = if is_alert {
        alert_actions(engine, &metric)?
    } else {
        Vec::new()
    };
    let has_comparison = !collection
        && window_hours.is_none()
        && !awaiting_today
        && !current_window.is_empty()
        && (!previous_window.is_empty()
            || (aggregation == Aggregation::Latest && current_window.len() > 1))
        && (previous != 0.0 || metric.unit == "%");
    let summary = if let Some(hours) = window_hours {
        format!("최근 {hours}시간 · {} {}", round2(current), metric.unit)
    } else {
        summarize(
            engine,
            &metric,
            &SummaryInput {
                aggregation,
                range_days: range_days as u32,
                current,
                previous,
                has_comparison,
                group_count: grouped_series.len(),
                window: &current_window,
            },
        )?
    };
    Ok(HydratedQueryResult {
        query_id: spec.id.clone(),
        metric_key: metric.key.clone(),
        unit: metric.unit.clone(),
        current_value: round2(current),
        previous_value: round2(previous),
        delta_pct: round2(percent_change(current, previous)),
        has_comparison,
        target_value: target_value.map(round2),
        baseline_value: baseline.map(round2),
        z_score: z.map(round2),
        pearson_r: pearson_r.map(round2),
        time_series: current_window
            .iter()
            .map(|(day, value)| TimeSeriesPoint {
                label: day_label(*day),
                value: round2(*value),
                date: day.to_string(),
            })
            .collect(),
        grouped_series,
        daily_counts,
        paired_series,
        summary,
        suggested_actions,
        known_dimensions,
    })
}

fn grouped_series(
    engine: &Engine,
    metric: &MetricCatalogItem,
    field: &str,
    filter: Option<&DimensionFilter>,
    start: NaiveDate,
    end: NaiveDate,
    aggregation: Aggregation,
) -> Result<Vec<GroupedSeriesItem>> {
    let samples = engine.store.samples_in_range(&metric.key, start, end)?;
    let per_day = Aggregation::parse(&metric.default_aggregation).unwrap_or(Aggregation::Latest);
    let mut by_group: BTreeMap<String, BTreeMap<NaiveDate, Vec<f64>>> = BTreeMap::new();
    for sample in samples {
        let Some(group) = sample.dimensions.get(field) else {
            continue;
        };
        if filter.is_none_or(|filter| allows(filter, &sample.dimensions)) {
            by_group
                .entry(group.clone())
                .or_default()
                .entry(sample.day)
                .or_default()
                .push(sample.value);
        }
    }
    let first_seen = engine.store.first_seen_days(&metric.key, field)?;
    let horizon = engine.store.latest_day(&metric.key)?;
    let mut items: Vec<GroupedSeriesItem> = by_group
        .into_iter()
        .map(|(group, by_day)| {
            let daily: Vec<f64> = by_day
                .into_values()
                .map(|values| aggregate(&values, per_day))
                .collect();
            let is_new = horizon
                .zip(first_seen.get(&group))
                .is_some_and(|(horizon, first)| {
                    (horizon - *first).num_days() < NEW_GROUP_WINDOW_DAYS
                });
            GroupedSeriesItem {
                group,
                value: round2(aggregate(&daily, aggregation)),
                is_new,
            }
        })
        .collect();
    if let Some(limit) = top_limit(filter) {
        items.sort_by(|a, b| {
            b.value
                .total_cmp(&a.value)
                .then_with(|| a.group.cmp(&b.group))
        });
        items.truncate(limit);
    }
    items.sort_by(|a, b| a.group.cmp(&b.group));
    Ok(items)
}

fn top_limit(filter: Option<&DimensionFilter>) -> Option<usize> {
    match filter {
        Some(filter) if filter.mode == "top" => filter.limit.map(|limit| limit as usize),
        _ => None,
    }
}

fn known_dimensions(
    engine: &Engine,
    metric: &MetricCatalogItem,
    spec: &MetricQuerySpec,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<Vec<String>> {
    let Some(field) = spec
        .group_by
        .as_deref()
        .or(metric.dimensions.first().map(String::as_str))
    else {
        return Ok(Vec::new());
    };
    let samples = engine.store.samples_in_range(&metric.key, start, end)?;
    let mut values: BTreeSet<String> = BTreeSet::new();
    for sample in samples {
        if let Some(value) = sample.dimensions.get(field) {
            values.insert(value.clone());
        }
    }
    Ok(values.into_iter().collect())
}

fn daily_counts(
    current_window: &DailyPoints,
    start: NaiveDate,
    range_days: i64,
) -> Vec<DailyCountItem> {
    let max = current_window
        .iter()
        .fold(0.0_f64, |max, point| max.max(point.1));
    (0..range_days)
        .map(|offset| {
            let day = start + Duration::days(offset);
            let count = current_window
                .iter()
                .find(|point| point.0 == day)
                .map_or(0.0, |point| point.1);
            DailyCountItem {
                date: day.to_string(),
                count: count.round().clamp(0.0, f64::from(u32::MAX)) as u32,
                level: heatmap_level(count, max),
            }
        })
        .collect()
}

fn paired_series(
    engine: &Engine,
    current_window: &DailyPoints,
    partner: &MetricQuerySpec,
    start: NaiveDate,
    end: NaiveDate,
) -> Result<(Vec<PairedPoint>, Option<f64>)> {
    let partner_metric = engine.catalog_item(&partner.metric_key)?;
    let partner_points = daily_points(
        engine,
        &partner_metric,
        partner.dimension_filter.as_ref(),
        start,
        end,
    )?;
    let partner_by_day: BTreeMap<NaiveDate, f64> = partner_points.into_iter().collect();
    let paired: Vec<PairedPoint> = current_window
        .iter()
        .filter_map(|(day, x)| {
            partner_by_day.get(day).map(|y| PairedPoint {
                x: round2(*x),
                y: round2(*y),
                label: day_label(*day),
            })
        })
        .collect();
    let xs: Vec<f64> = paired.iter().map(|point| point.x).collect();
    let ys: Vec<f64> = paired.iter().map(|point| point.y).collect();
    Ok((paired, pearson(&xs, &ys)))
}

fn alert_actions(engine: &Engine, metric: &MetricCatalogItem) -> Result<Vec<SuggestedAction>> {
    let next_threshold = engine.anomaly_threshold(&metric.key)? + 1.0;
    Ok(vec![
        SuggestedAction {
            id: PolicyAction::ExceptionLabel.as_str().to_string(),
            label: "예외 상황으로 표시".to_string(),
            action_type: PolicyAction::ExceptionLabel.as_str().to_string(),
            summary: format!("{} 급변은 일시적 예외로 기록", metric.display_name),
        },
        SuggestedAction {
            id: PolicyAction::ThresholdOverride.as_str().to_string(),
            label: format!("민감도 낮추기 (|z| ≥ {next_threshold:.1})"),
            action_type: PolicyAction::ThresholdOverride.as_str().to_string(),
            summary: format!(
                "{} 알림 임계값을 |z| {next_threshold:.1}로 상향",
                metric.display_name
            ),
        },
        SuggestedAction {
            id: PolicyAction::RejectPattern.as_str().to_string(),
            label: "이 패턴 그만 보기".to_string(),
            action_type: PolicyAction::RejectPattern.as_str().to_string(),
            summary: format!("{} 급변 알림 차단", metric.display_name),
        },
    ])
}

struct SummaryInput<'a> {
    aggregation: Aggregation,
    range_days: u32,
    current: f64,
    previous: f64,
    has_comparison: bool,
    group_count: usize,
    window: &'a DailyPoints,
}

fn summarize(
    engine: &Engine,
    metric: &MetricCatalogItem,
    input: &SummaryInput<'_>,
) -> Result<String> {
    let SummaryInput {
        aggregation,
        range_days,
        current,
        previous,
        has_comparison,
        group_count,
        window,
    } = *input;
    let current_window = window;
    let unit = unit_label(&metric.unit);
    let value = if metric.unit == "USD" {
        format!("{current:.2}")
    } else {
        format_value(current)
    };
    let change = if !has_comparison {
        "비교 불가".to_owned()
    } else if metric.unit == "%" {
        format!("{:+.1}%p", current - previous)
    } else {
        format!("{:+.1}%", percent_change(current, previous))
    };
    if metric.key != crate::domain::QUOTA_LEFT
        && engine
            .latest_policy(PolicyAction::GoalTarget, &metric.key)?
            .is_some()
    {
        let target = engine.goal_target(&metric.key)?.unwrap_or(0.0);
        return Ok(format!(
            "목표 {}{unit} 중 {value}{unit} ({change})",
            format_value(target)
        ));
    }
    let summary = match aggregation {
        Aggregation::Latest if group_count > 0 => {
            format!("최근 {value}{unit} · {group_count}개 그룹")
        }
        Aggregation::Latest => format!("최근 {value}{unit} · 이전 기록 대비 {change}"),
        Aggregation::Sum => format!("최근 {range_days}일 {value}{unit} · 이전 기간 대비 {change}"),
        Aggregation::Avg => format!("일평균 {value}{unit} · 이전 기간 대비 {change}"),
        Aggregation::Max => format!("최근 {range_days}일 최고 {value}{unit}"),
        Aggregation::Min => format!("최근 {range_days}일 최저 {value}{unit}"),
    };
    if aggregation == Aggregation::Latest && current_window.len() > 2 {
        let values: Vec<f64> = current_window.iter().map(|point| point.1).collect();
        if let Some(z) = z_score(current, &values[..values.len() - 1])
            && z.abs() >= 2.0
        {
            return Ok(format!("{summary} · z={:.1} 이상치", round2(z)));
        }
    }
    Ok(summary)
}

impl Engine {
    pub(crate) fn hydrate_artifact(&self, artifact: &GrowthArtifact) -> Result<HydratedArtifact> {
        let query_count = artifact.queries.len();
        let mut hydrated_queries = BTreeMap::new();
        for (index, spec) in artifact.queries.iter().enumerate() {
            let partner = (query_count >= 2).then(|| &artifact.queries[(index + 1) % query_count]);
            hydrated_queries.insert(
                spec.id.clone(),
                resolve_query(self, artifact, spec, partner)?,
            );
        }
        let parent = artifact
            .parent_artifact_id
            .as_deref()
            .map(|id| self.store.artifact(id))
            .transpose()?
            .flatten();
        let mut display = artifact.clone();
        if artifact.queries.iter().any(|query| {
            Source::Usage
                .metric_keys()
                .contains(&query.metric_key.as_str())
        }) {
            let settings = self.source_settings(Source::Usage)?;
            let label = if !settings.real_data {
                "샘플"
            } else if settings.token.is_empty() {
                "직접 입력"
            } else {
                "OpenRouter"
            };
            display.title = format!("{label} · {}", display.title);
        }
        let activity_state_json = if let Some(spec) =
            crate::activity::Activity::from_artifact(artifact)
        {
            let query = &artifact.queries[0];
            Some(spec.state(
                self,
                &query.metric_key,
                hydrated_queries[&query.id].current_value,
            )?)
        } else if let [query] = artifact.queries.as_slice()
            && query.metric_key.starts_with("daily.")
        {
            let history = self.store.recent_actions(&query.metric_key)?;
            Some(serde_json::json!({"history":history,"entries":[],"value":hydrated_queries[&query.id].current_value}).to_string())
        } else {
            None
        };
        Ok(HydratedArtifact {
            activity_state_json,
            artifact: display,
            hydrated_queries,
            can_rollback: artifact.status == Status::Active.as_str()
                && parent
                    .as_ref()
                    .is_some_and(|parent| parent.status == Status::Archived.as_str()),
            previous_version_title: parent.as_ref().map(|parent| parent.title.clone()),
            previous_version_component: parent.as_ref().map(|parent| parent.view.component.clone()),
        })
    }

    pub fn mark_feed_read(&self, keys: &[String]) -> Result<AppSnapshot> {
        let mut snapshot = self.snapshot()?;
        snapshot.unread_feed_keys.retain(|key| !keys.contains(key));
        let read = snapshot
            .auto_feed
            .iter()
            .map(feed_key)
            .filter(|key| !snapshot.unread_feed_keys.contains(key))
            .collect::<Vec<_>>();
        self.store.save_read_feed_keys(&read)?;
        Ok(snapshot)
    }

    pub fn snapshot(&self) -> Result<AppSnapshot> {
        let mut pinned = Vec::new();
        let mut auto_feed = Vec::new();
        let mut os_widgets = Vec::new();
        let mut archived = BTreeMap::new();
        for artifact in self.store.artifacts()? {
            let status = Status::parse(&artifact.status);
            let target = SurfaceTarget::parse(&artifact.target);
            match (status, target) {
                (Some(Status::Active), Some(SurfaceTarget::AppPinned)) => {
                    pinned.push(self.hydrate_artifact(&artifact)?);
                }
                (Some(Status::Active), Some(SurfaceTarget::OsWidget)) => {
                    let mut standalone = self.hydrate_artifact(&artifact)?;
                    standalone.artifact.parent_artifact_id = None;
                    os_widgets.push(standalone);
                }
                (Some(Status::Proposed) | Some(Status::PatchPending), _) => {
                    auto_feed.push(self.hydrate_artifact(&artifact)?);
                }
                (Some(Status::Archived), _) => {
                    archived.insert(artifact.id.clone(), artifact);
                }
                _ => {}
            }
        }
        pinned.sort_by_key(|hydrated| hydrated.artifact.slot_order.unwrap_or(u32::MAX));
        os_widgets.extend(
            pinned
                .iter()
                .filter(|hydrated| crate::compiler::is_os_widget_tree(&hydrated.artifact.view))
                .map(|item| os_widget_mirror(item, &archived)),
        );
        let read = self.store.read_feed_keys()?;
        let unread_feed_keys = auto_feed
            .iter()
            .map(feed_key)
            .filter(|key| !read.contains(key))
            .collect();
        Ok(AppSnapshot {
            credentials: self.store.credentials()?,
            api_connections: self.store.api_connections()?,
            unread_feed_keys,
            db_path: self.db_path().to_string(),
            sources: self.store.catalog()?,
            pinned,
            auto_feed,
            os_widgets,
            archived_count: archived.len() as u32,
            policies: self.store.policies()?,
            last_triggers: self.last_triggers.clone(),
            budget: self.budget()?,
            evolution_stage: self.evolution_stage()?,
            source_settings: self.all_source_settings()?,
            signal_mode: self.signal_mode()?,
        })
    }

    pub fn confirm_artifact(&mut self, artifact_id: &str) -> Result<()> {
        let mut artifact = self.require_artifact(artifact_id)?;
        let status = Status::parse(&artifact.status).ok_or_else(|| {
            invalid(format!(
                "artifact '{artifact_id}' has unknown status '{}'",
                artifact.status
            ))
        })?;
        match status {
            Status::Active => return Ok(()),
            Status::Archived => {
                return Err(invalid(format!("artifact '{artifact_id}' is archived")));
            }
            Status::Proposed => {
                if artifact.target != SurfaceTarget::OsWidget.as_str() {
                    artifact.target = SurfaceTarget::AppPinned.as_str().to_string();
                    artifact.slot_order = Some(self.store.next_slot_order()?);
                }
            }
            Status::PatchPending => {
                let parent_id = artifact.parent_artifact_id.clone().ok_or_else(|| {
                    invalid(format!("patch '{artifact_id}' has no parentArtifactId"))
                })?;
                let mut parent = self.require_artifact(&parent_id)?;
                let fallback_slot = self.store.next_slot_order()?;
                let slot_order = parent.slot_order.or(Some(fallback_slot));
                parent.status = Status::Archived.as_str().to_string();
                parent.slot_order = None;
                artifact.target = SurfaceTarget::AppPinned.as_str().to_string();
                artifact.slot_order = slot_order;
                artifact.status = Status::Active.as_str().to_string();
                artifact.confirmed_at = Some(self.today().to_string());
                return self.store_artifact_updates_atomic(&[&parent, &artifact]);
            }
        }
        artifact.status = Status::Active.as_str().to_string();
        artifact.confirmed_at = Some(self.today().to_string());
        self.store_artifact_update(&artifact)
    }

    fn board_versions(&self, id: &str) -> Result<Vec<GrowthArtifact>> {
        let current = self.require_artifact(id)?;
        if current.status != Status::Active.as_str()
            || current.target != SurfaceTarget::AppPinned.as_str()
        {
            return Err(invalid("위젯이 변경됐습니다. 보드에서 다시 열어 주세요."));
        }
        let mut versions = vec![current];
        while let Some(child) = versions.last() {
            let Some(parent_id) = &child.parent_artifact_id else {
                break;
            };
            let parent = self.require_artifact(parent_id)?;
            if parent.status != Status::Archived.as_str()
                || parent.version >= child.version
                || parent.target != SurfaceTarget::AppPinned.as_str()
            {
                break;
            }
            versions.push(parent);
        }
        Ok(versions)
    }

    pub fn version_history(&self, id: &str) -> Result<crate::types::VersionHistory> {
        let versions = self
            .board_versions(id)?
            .iter()
            .map(|item| self.hydrate_artifact(item))
            .collect::<Result<Vec<_>>>()?;
        Ok(crate::types::VersionHistory { versions })
    }

    pub fn restore_version(&mut self, id: &str, version_id: &str) -> Result<()> {
        let versions = self.board_versions(id)?;
        let current = &versions[0];
        let mut next = versions
            .iter()
            .skip(1)
            .find(|item| item.id == version_id)
            .ok_or_else(|| invalid("이 위젯의 이전 버전만 복원할 수 있습니다."))?
            .clone();
        for query in &next.queries {
            if !self.catalog_item(&query.metric_key)?.connected {
                return Err(invalid("이전 버전에 필요한 데이터 소스를 먼저 연결하세요."));
            }
        }
        next.id = crate::hash::stable_id("restore", &[id, version_id]);
        if self.store.artifact(&next.id)?.is_some() {
            return Err(invalid(
                "이미 복원된 버전입니다. 보드에서 다시 열어 주세요.",
            ));
        }
        next.rationale = format!("v{}에서 복원", next.version);
        next.version = current
            .version
            .checked_add(1)
            .ok_or_else(|| invalid("버전 번호가 너무 큽니다."))?;
        next.created_at = self.today().to_string();
        next.parent_artifact_id = Some(id.into());
        next.slot_order = current.slot_order;
        self.hydrate_artifact(&next)?;
        self.save_board_revision(&mut next)
    }

    pub fn rollback_artifact(&mut self, artifact_id: &str) -> Result<()> {
        let mut current = self.require_artifact(artifact_id)?;
        if current.status != Status::Active.as_str() {
            return Err(invalid(format!("artifact '{artifact_id}' is not active")));
        }
        let parent_id = current
            .parent_artifact_id
            .clone()
            .ok_or_else(|| invalid(format!("artifact '{artifact_id}' has no previous version")))?;
        let mut parent = self.require_artifact(&parent_id)?;
        if parent.status != Status::Archived.as_str() {
            return Err(invalid(format!(
                "previous version '{parent_id}' is not archived"
            )));
        }
        parent.status = Status::Active.as_str().to_string();
        parent.slot_order = current.slot_order;
        parent.confirmed_at = Some(self.today().to_string());
        current.status = Status::Archived.as_str().to_string();
        current.slot_order = None;
        self.store_artifact_updates_atomic(&[&parent, &current])
    }

    pub fn dismiss_artifact(&mut self, artifact_id: &str, reject_pattern: bool) -> Result<()> {
        let artifact = self.require_artifact(artifact_id)?;
        if artifact.status == Status::Archived.as_str() {
            return Err(invalid(format!(
                "artifact '{artifact_id}' is already archived"
            )));
        }
        if artifact.status == Status::Active.as_str() {
            let mut removed = vec![artifact.clone()];
            removed.extend(self.store.artifacts()?.into_iter().filter(|item| {
                item.status == Status::PatchPending.as_str()
                    && item.parent_artifact_id.as_deref() == Some(artifact_id)
            }));
            for item in &mut removed {
                item.status = Status::Archived.as_str().into();
                item.slot_order = None;
            }
            self.store_artifact_updates_atomic(&removed.iter().collect::<Vec<_>>())?;
        } else {
            self.archive(artifact_id)?;
        }
        if reject_pattern {
            self.apply_user_policy(&ApplyUserPolicyInput {
                action_type: PolicyAction::RejectPattern.as_str().to_string(),
                related_metric_keys: metric_keys_of(&artifact),
                summary: format!("제안 거절: {}", artifact.title),
                parameters: BTreeMap::new(),
                artifact_id: None,
            })?;
        }
        Ok(())
    }

    pub fn reorder_pinned(&mut self, ordered_ids: &[String]) -> Result<()> {
        let pinned: Vec<GrowthArtifact> = self
            .store
            .artifacts()?
            .into_iter()
            .filter(|artifact| {
                artifact.status == Status::Active.as_str()
                    && artifact.target == SurfaceTarget::AppPinned.as_str()
            })
            .collect();
        let mut seen = BTreeSet::new();
        for id in ordered_ids {
            if !seen.insert(id) {
                return Err(invalid(format!("duplicate pinned artifact id '{id}'")));
            }
            if !pinned.iter().any(|artifact| &artifact.id == id) {
                return Err(invalid(format!("'{id}' is not an active pinned artifact")));
            }
        }
        let mut next = ordered_ids.len() as u32;
        for mut artifact in pinned {
            match ordered_ids.iter().position(|id| *id == artifact.id) {
                Some(index) => artifact.slot_order = Some(index as u32),
                None => {
                    artifact.slot_order = Some(next);
                    next += 1;
                }
            }
            self.store_artifact_update(&artifact)?;
        }
        Ok(())
    }

    pub fn simulate_growth_event(&mut self, event_kind: &str) -> Result<()> {
        let today = self.today();
        match camel_case(event_kind).as_str() {
            "newRepo" => {
                self.ensure_connected(Source::Github, 14)?;
                self.ingest_samples(&seeds::new_repo_samples(today, 2), false)?;
                self.run_triggers()
            }
            "advanceMaturity14d" => {
                self.ensure_connected(Source::Github, 14)?;
                self.ensure_connected(Source::HealthConnect, 14)?;
                self.run_triggers()
            }
            "injectAnomaly" => {
                self.ensure_connected(Source::Github, 14)?;
                self.ensure_connected(Source::HealthConnect, 14)?;
                self.ingest_samples(&seeds::anomaly_samples(today, 14), false)?;
                self.run_triggers()
            }
            "compileMonthlyReport" => {
                let report = monthly_report(self)?;
                let output = self.submit_compiled_artifact(&encode(&report)?)?;
                if !output.accepted {
                    return Err(UnikitError::internal(format!(
                        "monthly report rejected: {}",
                        output.errors.join("; ")
                    )));
                }
                Ok(())
            }
            other => Err(invalid(format!("unknown eventKind '{other}'"))),
        }
    }

    pub(crate) fn store_artifact_update(&mut self, artifact: &GrowthArtifact) -> Result<()> {
        self.store_artifact_updates_atomic(&[artifact])
    }

    pub(crate) fn store_artifact_updates_atomic(
        &mut self,
        artifacts: &[&GrowthArtifact],
    ) -> Result<()> {
        let mut items = Vec::with_capacity(artifacts.len());
        for artifact in artifacts {
            let trigger = self
                .store
                .trigger_kind(&artifact.id)?
                .ok_or_else(|| invalid(format!("artifact not found: {}", artifact.id)))?;
            items.push((*artifact, trigger));
        }
        self.store.upsert_artifacts_atomic(&items)
    }
}

fn os_widget_mirror(
    hydrated: &HydratedArtifact,
    archived: &BTreeMap<String, GrowthArtifact>,
) -> HydratedArtifact {
    let mut root = &hydrated.artifact;
    while let Some(parent) = root
        .parent_artifact_id
        .as_ref()
        .and_then(|id| archived.get(id))
    {
        if parent.version >= root.version || metric_keys_of(parent) != metric_keys_of(root) {
            break;
        }
        root = parent;
    }
    let mut mirror = hydrated.clone();
    mirror.artifact.parent_artifact_id = Some(hydrated.artifact.id.clone());
    mirror.artifact.id = root.id.clone();
    mirror.artifact.target = SurfaceTarget::OsWidget.as_str().to_string();
    mirror
}

fn camel_case(input: &str) -> String {
    input
        .split('_')
        .enumerate()
        .map(|(index, part)| {
            if index == 0 {
                part.to_string()
            } else {
                let mut characters = part.chars();
                characters
                    .next()
                    .map(|first| first.to_uppercase().collect::<String>() + characters.as_str())
                    .unwrap_or_default()
            }
        })
        .collect()
}

pub(crate) fn monthly_report(engine: &Engine) -> Result<GrowthArtifact> {
    let today = engine.today();
    let title = format!("{}월 월간 회고", today.month());
    Ok(GrowthArtifact {
        id: format!("report-{}-{:02}", today.year(), today.month()),
        version: 1,
        status: Status::Proposed.as_str().to_string(),
        target: SurfaceTarget::AppAutofeed.as_str().to_string(),
        slot_order: None,
        title: title.clone(),
        rationale: "지난 30일 저장소별 커밋과 일평균 수면·걸음을 조합한 Stage 4 월간 회고"
            .to_string(),
        queries: vec![
            MetricQuerySpec {
                id: "q1".to_string(),
                metric_key: crate::domain::COMMITS.to_string(),
                aggregation: Aggregation::Latest.as_str().to_string(),
                range_days: 30,
                group_by: Some("repo".to_string()),
                dimension_filter: None,
            },
            MetricQuerySpec {
                id: "q2".to_string(),
                metric_key: crate::domain::SLEEP.to_string(),
                aggregation: Aggregation::Avg.as_str().to_string(),
                range_days: 30,
                group_by: None,
                dimension_filter: None,
            },
            MetricQuerySpec {
                id: "q3".to_string(),
                metric_key: crate::domain::STEPS.to_string(),
                aggregation: Aggregation::Avg.as_str().to_string(),
                range_days: 30,
                group_by: None,
                dimension_filter: None,
            },
        ],
        view: templates::monthly_report(&title),
        alerts: Vec::new(),
        auto_add_policy: crate::domain::AUTO_ADD_MANUAL.to_string(),
        parent_artifact_id: None,
        created_at: today.to_string(),
        confirmed_at: None,
    })
}

fn encode<T: serde::Serialize>(value: &T) -> Result<String> {
    serde_json::to_string(value).map_err(|error| UnikitError::internal(error.to_string()))
}
