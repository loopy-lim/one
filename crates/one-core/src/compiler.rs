use std::collections::{BTreeMap, BTreeSet};

use chrono::Duration;
use serde::Deserialize;
use unikit_bridge::Result;

use crate::domain::{OS_WIDGET_PRIMITIVES, Primitive, Status, SurfaceTarget, TriggerKind};
use crate::engine::{Engine, metric_keys_of};
use crate::hash::stable_id;
use crate::runtime::daily_points;
use crate::stats::{Aggregation, mean, round2, z_score};
use crate::types::{
    A2UINode, AlertConditionSpec, ArtifactSummary, CompilerMetricSummary, CompilerPayload,
    GrowthArtifact, HydratedQueryResult, MetricQuerySpec, SubmitCompiledOutput,
};

const BINDING_PREFIX: &str = "$queries.";
pub(crate) const MAX_RANGE_DAYS: u32 = 365;
const DISMISSED_LIMIT: usize = 10;

type Bindings = BTreeMap<String, String>;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawArtifact {
    id: Option<String>,
    version: Option<u32>,
    status: Option<String>,
    target: Option<String>,
    slot_order: Option<u32>,
    title: String,
    rationale: Option<String>,
    queries: Vec<MetricQuerySpec>,
    view: A2UINode,
    alerts: Option<Vec<AlertConditionSpec>>,
    auto_add_policy: Option<String>,
    parent_artifact_id: Option<String>,
    created_at: Option<String>,
    confirmed_at: Option<String>,
}

pub(crate) fn is_os_widget_tree(view: &A2UINode) -> bool {
    let root_ok = Primitive::parse(&view.component).is_some_and(Primitive::is_os_widget);
    let children_ok = view
        .children
        .iter()
        .all(|child| Primitive::parse(&child.component).is_some_and(Primitive::is_os_widget));
    root_ok && children_ok
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WidgetRecipe {
    title: String,
    metric: String,
    aggregation: String,
    days: u32,
    chart: String,
    goal: Option<f64>,
    compare: Option<String>,
    #[serde(default)]
    extra_metrics: Vec<String>,
    layout: Option<Vec<Vec<LayoutBlock>>>,
    canvas: Option<CanvasDesign>,
    activity: Option<crate::activity::Activity>,
    condition: Option<Condition>,
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Condition {
    op: String,
    value: f64,
    color: String,
    notify: bool,
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct LayoutBlock {
    kind: String,
    #[serde(default = "default_weight")]
    weight: u8,
    #[serde(default)]
    text: String,
}

fn default_weight() -> u8 {
    1
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct CanvasDesign {
    background: String,
    layers: Vec<CanvasLayer>,
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct CanvasLayer {
    kind: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    color: String,
    #[serde(default)]
    text: String,
    #[serde(default)]
    radius: f64,
    #[serde(default)]
    bold: bool,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    icon: String,
}

const CANVAS_ICONS: [&str; 31] = [
    "water", "moon", "steps", "reading", "focus", "coffee", "habit", "github", "usage", "health",
    "flame", "dumbbell", "money", "star", "sun", "leaf", "bolt", "calendar", "bell", "gift",
    "music", "laptop", "note", "check", "chart", "heart", "trophy", "sparkles", "clock", "code",
    "apple",
];

fn canvas_json(canvas: &CanvasDesign) -> std::result::Result<String, String> {
    let color = |s: &str| {
        s.len() == 7 && s.starts_with('#') && s[1..].bytes().all(|b| b.is_ascii_hexdigit())
    };
    if !color(&canvas.background) || canvas.layers.len() > 128 {
        return Err("배경색이나 디자인 용량을 확인하세요.".into());
    }
    let mut dynamic = false;
    for l in &canvas.layers {
        if !matches!(
            l.kind.as_str(),
            "value"
                | "unit"
                | "date"
                | "delta"
                | "text"
                | "rect"
                | "bars"
                | "line"
                | "ring"
                | "image"
        ) || !color(&l.color)
            || l.x < 0.
            || l.y < 0.
            || l.w <= 0.
            || l.h <= 0.
            || l.x + l.w > 360.
            || l.y + l.h > 200.
            || !(0.0..=200.0).contains(&l.radius)
            || (l.kind == "text") == l.text.trim().is_empty()
            || l.text.chars().any(char::is_control)
            || l.text.chars().count() > 120
            || (l.kind == "image" && !CANVAS_ICONS.contains(&l.icon.as_str()))
        {
            return Err("디자인 요소의 위치, 종류, 색상 또는 문구를 확인하세요.".into());
        }
        dynamic |= matches!(
            l.kind.as_str(),
            "value" | "delta" | "bars" | "line" | "ring"
        );
    }
    if !dynamic {
        return Err("실제 기록을 표시할 요소가 필요합니다.".into());
    }
    serde_json::to_string(canvas).map_err(|e| e.to_string())
}

fn layout_json(rows: &[Vec<LayoutBlock>]) -> std::result::Result<String, String> {
    if rows.is_empty() || rows.iter().any(Vec::is_empty) || rows.iter().flatten().count() > 128 {
        return Err("빈 행을 없애거나 배치 요소를 줄여 주세요.".into());
    }
    let mut has_data = false;
    for block in rows.iter().flatten() {
        let label = block.kind == "text";
        if !matches!(
            block.kind.as_str(),
            "value" | "chart" | "delta" | "date" | "text"
        ) || !(1..=3).contains(&block.weight)
            || label == block.text.trim().is_empty()
            || block.text.chars().count() > 36
            || block.text.chars().any(char::is_control)
        {
            return Err("요소 종류, 너비(1~3) 또는 문구(1~36자)를 확인하세요.".into());
        }
        has_data |= matches!(block.kind.as_str(), "value" | "chart" | "delta");
    }
    if !has_data {
        return Err("숫자, 차트, 증감 중 하나 이상을 넣어 주세요.".into());
    }
    serde_json::to_string(rows).map_err(|e| e.to_string())
}

fn widget_proposal(
    engine: &Engine,
    value: serde_json::Value,
) -> std::result::Result<GrowthArtifact, String> {
    use crate::templates;
    let recipe: WidgetRecipe =
        serde_json::from_value(value).map_err(|e| format!("위젯 형식 오류: {e}"))?;
    let title = recipe.title.trim();
    if title.is_empty() || title.chars().count() > 40 || title.chars().any(char::is_control) {
        return Err("제목은 한 줄로 1~40자 이내로 입력하세요.".into());
    }
    let connected = |key: &str| {
        engine
            .catalog_item(key)
            .ok()
            .filter(|m| m.connected)
            .ok_or_else(|| format!("연결되지 않은 지표: {key}"))
    };
    let metric = connected(recipe.metric.trim())?;
    if (metric.source == "activity" && recipe.activity.is_none())
        || recipe
            .compare
            .as_deref()
            .is_some_and(|k| k.trim().starts_with("activity-"))
    {
        return Err("직접 만든 기록은 새 위젯에서 공유를 선택하세요.".into());
    }
    let query = |id: &str, key: &str, aggregation: &str| MetricQuerySpec {
        id: id.into(),
        metric_key: key.into(),
        aggregation: aggregation.into(),
        range_days: recipe.days,
        group_by: None,
        dimension_filter: None,
    };
    if recipe.chart != "stats" && !recipe.extra_metrics.is_empty() {
        return Err("여러 지표는 묶음 카드로만 표시할 수 있습니다.".into());
    }
    let mut queries = vec![query("q1", &metric.key, &recipe.aggregation)];
    let mut view = match (
        recipe.chart.as_str(),
        recipe.goal,
        recipe.compare.as_deref().map(str::trim),
    ) {
        ("stats", None, None) => {
            if !(1..=3).contains(&recipe.extra_metrics.len()) || recipe.condition.is_some() {
                return Err("묶음 카드는 조건 없이 지표 2~4개를 선택하세요.".into());
            }
            let mut grid = templates::stat_card(title, &metric.unit);
            grid.id = "metric-grid".into();
            grid.props
                .insert("label".into(), metric.display_name.clone());
            for key in &recipe.extra_metrics {
                let other = connected(key.trim())?;
                if other.source == "activity" || queries.iter().any(|q| q.metric_key == other.key) {
                    return Err("연결된 서로 다른 지표를 선택하세요.".into());
                }
                let id = format!("q{}", queries.len() + 1);
                queries.push(query(&id, &other.key, &other.default_aggregation));
                grid.children.push(crate::types::A2UIChildNode {
                    id: format!("stat-{id}"),
                    component: grid.component.clone(),
                    props: BTreeMap::from([("title".into(), other.display_name)]),
                    data_bindings: BTreeMap::from([("primary".into(), format!("$queries.{id}"))]),
                });
            }
            grid
        }
        ("stat", None, None) => templates::stat_card(title, &metric.unit),
        ("calendar", None, None) => templates::heatmap(title, &metric.unit),
        ("ring", Some(goal), None)
            if goal.is_finite() && goal > 0.0 && goal <= f64::from(u32::MAX) =>
        {
            if let Some(saved) = engine.goal_target(&metric.key).map_err(|e| e.to_string())?
                && (saved - goal).abs() > f64::EPSILON
            {
                return Err(format!(
                    "{}의 저장된 목표는 {saved}입니다. 같은 목표를 요청하거나 목표 정책을 먼저 변경하세요.",
                    metric.display_name
                ));
            }
            templates::progress_ring(title, &metric.unit, goal)
        }
        ("trend", None, None) if recipe.days >= 14 => templates::trend(title, &metric.unit),
        ("scatter", None, Some(key)) if key != metric.key && recipe.days >= 14 => {
            let other = connected(key)?;
            queries.push(query("q2", key, &other.default_aggregation));
            templates::scatter(title, &metric.display_name, &other.display_name)
        }
        _ => return Err("차트 종류와 기간, 목표 또는 비교 지표를 확인하세요.".into()),
    };
    if let Some(rule) = recipe.condition {
        if !matches!(rule.op.as_str(), "gte" | "lte" | "gt" | "lt" | "eq")
            || !rule.value.is_finite()
            || rule.color.len() != 7
            || !rule.color.starts_with('#')
            || !rule.color[1..].bytes().all(|c| c.is_ascii_hexdigit())
        {
            return Err("비교 조건과 강조색을 확인하세요.".into());
        }
        view.props.insert(
            "condition".into(),
            serde_json::to_string(&rule).map_err(|e| e.to_string())?,
        );
    }
    if let Some(activity) = recipe.activity {
        if metric.source != "activity" || queries.len() != 1 {
            return Err("기록 버튼은 직접 만든 기록에만 사용할 수 있습니다.".into());
        }
        if activity.needs_latest() && recipe.aggregation != "latest" {
            return Err("목록과 완료 상태는 현재 값만 표시할 수 있습니다.".into());
        }
        if activity.hours.is_some()
            && (!matches!(recipe.chart.as_str(), "stat" | "ring")
                || !matches!(recipe.aggregation.as_str(), "sum" | "latest"))
        {
            return Err("시간별 기록 합계는 숫자와 목표 링으로 표시할 수 있습니다.".into());
        }
        view.props.insert(
            "activity".into(),
            serde_json::to_string(&activity).map_err(|e| e.to_string())?,
        );
    }
    if let Some(canvas) = recipe.canvas {
        if recipe.layout.is_some() || !matches!(recipe.chart.as_str(), "stat" | "ring" | "calendar")
        {
            return Err("자유 디자인은 기본 지표 하나와 함께 사용하세요.".into());
        }
        if canvas.layers.iter().any(|l| l.kind == "ring")
            && recipe.goal.is_none()
            && metric.unit != "%"
        {
            return Err("링의 목표값을 지정하세요.".into());
        }
        view.props.insert("canvas".into(), canvas_json(&canvas)?);
    }
    if let Some(rows) = recipe.layout {
        if !matches!(recipe.chart.as_str(), "stat" | "ring" | "calendar") {
            return Err("자유 배치는 숫자, 링, 달력 위젯에서 지원합니다.".into());
        }
        view.props.insert("layout".into(), layout_json(&rows)?);
    }
    let signature = serde_json::to_string(&(&queries, &view)).map_err(|e| e.to_string())?;
    Ok(GrowthArtifact {
        id: stable_id("widget", &[&signature]),
        version: 1,
        status: Status::Proposed.as_str().into(),
        target: SurfaceTarget::AppAutofeed.as_str().into(),
        title: title.into(),
        rationale: format!(
            "{} · 최근 {}일 · {}",
            metric.display_name, recipe.days, recipe.aggregation
        ),
        queries,
        view,
        alerts: vec![],
        auto_add_policy: crate::domain::AUTO_ADD_MANUAL.into(),
        slot_order: None,
        parent_artifact_id: None,
        created_at: engine.today().to_string(),
        confirmed_at: None,
    })
}

fn parse_artifact(json: &str, engine: &Engine) -> std::result::Result<GrowthArtifact, String> {
    let mut value: serde_json::Value =
        serde_json::from_str(json).map_err(|error| format!("invalid JSON: {error}"))?;
    if !value.is_object() {
        return Err("artifact JSON must be an object".to_string());
    }
    if let Some(recipe) = value.get_mut("oneWidgetV1") {
        return widget_proposal(engine, recipe.take());
    }
    let today = engine.today();
    let raw: RawArtifact =
        serde_json::from_value(value).map_err(|error| format!("artifact shape: {error}"))?;
    let view_json =
        serde_json::to_string(&raw.view).map_err(|error| format!("view encode: {error}"))?;
    Ok(GrowthArtifact {
        id: raw
            .id
            .filter(|id| !id.is_empty())
            .unwrap_or_else(|| stable_id("art", &[&raw.title, &view_json])),
        version: raw.version.filter(|version| *version > 0).unwrap_or(1),
        status: raw
            .status
            .unwrap_or_else(|| Status::Proposed.as_str().to_string()),
        target: raw
            .target
            .filter(|target| !target.is_empty())
            .unwrap_or_else(|| SurfaceTarget::AppAutofeed.as_str().to_string()),
        slot_order: raw.slot_order,
        rationale: raw
            .rationale
            .filter(|rationale| !rationale.is_empty())
            .unwrap_or_else(|| raw.title.clone()),
        title: raw.title,
        queries: raw.queries,
        view: raw.view,
        alerts: raw.alerts.unwrap_or_default(),
        auto_add_policy: raw
            .auto_add_policy
            .filter(|policy| !policy.is_empty())
            .unwrap_or_else(|| crate::domain::AUTO_ADD_MANUAL.to_string()),
        parent_artifact_id: raw.parent_artifact_id.filter(|parent| !parent.is_empty()),
        created_at: raw
            .created_at
            .filter(|created| !created.is_empty())
            .unwrap_or_else(|| today.to_string()),
        confirmed_at: raw.confirmed_at,
    })
}

pub(crate) fn validate_artifact(engine: &Engine, artifact: &GrowthArtifact) -> Result<Vec<String>> {
    let mut errors = Vec::new();
    match Primitive::parse(&artifact.view.component) {
        None => errors.push(format!(
            "view.component '{}' is not one of the 7 semantic primitives",
            artifact.view.component
        )),
        Some(primitive) => {
            if artifact.target == SurfaceTarget::OsWidget.as_str() && !primitive.is_os_widget() {
                errors.push(format!(
                    "target 'os_widget' only allows {:?}, got '{}'",
                    OS_WIDGET_PRIMITIVES,
                    primitive.as_str()
                ));
            }
            let bound = bound_keys(artifact);
            for required in primitive.required_bindings() {
                if !bound.contains(required) {
                    errors.push(format!(
                        "{} requires a data binding '{required}'",
                        primitive.as_str()
                    ));
                }
            }
        }
    }
    for child in &artifact.view.children {
        match Primitive::parse(&child.component) {
            None => errors.push(format!(
                "view.children[{}].component '{}' is not one of the 7 semantic primitives",
                child.id, child.component
            )),
            Some(primitive) => {
                if artifact.target == SurfaceTarget::OsWidget.as_str() && !primitive.is_os_widget()
                {
                    errors.push(format!(
                        "target 'os_widget' child '{}' only allows {:?}, got '{}'",
                        child.id,
                        OS_WIDGET_PRIMITIVES,
                        primitive.as_str()
                    ));
                }
            }
        }
    }
    match Status::parse(&artifact.status) {
        Some(Status::Proposed) => {}
        Some(Status::PatchPending) => validate_patch(engine, artifact, &mut errors)?,
        Some(status) => errors.push(format!(
            "compiled artifacts must enter as 'proposed' or 'patch_pending', got '{}'",
            status.as_str()
        )),
        None => errors.push(format!("unknown status '{}'", artifact.status)),
    }
    if SurfaceTarget::parse(&artifact.target).is_none() {
        errors.push(format!("unknown target '{}'", artifact.target));
    }
    let query_ids: BTreeSet<&str> = artifact
        .queries
        .iter()
        .map(|query| query.id.as_str())
        .collect();
    if artifact.queries.is_empty() {
        errors.push("queries must not be empty".to_string());
    }
    for (index, query) in artifact.queries.iter().enumerate() {
        if query.id.is_empty() {
            errors.push(format!("queries[{index}] has an empty id"));
        }
        if engine.catalog_item(&query.metric_key).is_err() {
            errors.push(format!(
                "query '{}' references unknown metricKey '{}'",
                query.id, query.metric_key
            ));
        }
        if Aggregation::parse(&query.aggregation).is_none() {
            errors.push(format!(
                "query '{}' has unknown aggregation '{}'",
                query.id, query.aggregation
            ));
        }
        if query.range_days == 0 || query.range_days > MAX_RANGE_DAYS {
            errors.push(format!(
                "query '{}' needs rangeDays in 1..={MAX_RANGE_DAYS}, got {}",
                query.id, query.range_days
            ));
        }
    }
    for (path, bindings) in bindings_of(artifact) {
        for (key, value) in bindings {
            match query_reference(value) {
                Some(query_id) if query_ids.contains(query_id) => {}
                Some(query_id) => errors.push(format!(
                    "{path} binding '{key}' references unknown query '{query_id}'"
                )),
                None => errors.push(format!(
                    "{path} binding '{key}' must reference $queries.<queryId>, got '{value}'"
                )),
            }
            if let Some(field) = hydrated_field(value)
                && !hydrated_fields().contains(field)
            {
                errors.push(format!(
                    "{path} binding '{key}' references unknown hydrated field '{field}'"
                ));
            }
        }
    }
    for alert in &artifact.alerts {
        if !query_ids.contains(alert.query_id.as_str()) {
            errors.push(format!(
                "alert '{}' references unknown query '{}'",
                alert.id, alert.query_id
            ));
        }
    }
    if let Some(existing) = engine.store.artifact(&artifact.id)? {
        if existing.status == Status::Active.as_str() {
            if artifact.id.starts_with("widget-") {
                errors.push(
                    "이미 보드에 있는 위젯입니다. 제목이나 설정을 바꿔 새로 만들어 보세요.".into(),
                );
            } else {
                errors.push(format!(
                    "artifact '{}' is already active; submit a new version with a new id",
                    artifact.id
                ));
            }
        } else if is_rollback_ancestor(engine, &artifact.id)? {
            errors.push(format!(
                "artifact '{}' is referenced as a rollback parent; submit a new version with a new id",
                artifact.id
            ));
        }
    }
    Ok(errors)
}

fn validate_patch(engine: &Engine, patch: &GrowthArtifact, errors: &mut Vec<String>) -> Result<()> {
    let Some(parent_id) = patch
        .parent_artifact_id
        .as_deref()
        .filter(|id| !id.is_empty())
    else {
        errors.push(
            "patch_pending artifacts need parentArtifactId pointing at the active artifact they replace"
                .to_string(),
        );
        return Ok(());
    };
    let Some(parent) = engine.store.artifact(parent_id)? else {
        errors.push(format!("parentArtifactId '{parent_id}' does not exist"));
        return Ok(());
    };
    if parent.status != Status::Active.as_str() {
        errors.push(format!(
            "parent artifact '{parent_id}' is not active (status '{}')",
            parent.status
        ));
    }
    let rival = engine.store.artifacts()?.iter().any(|other| {
        other.id != patch.id
            && other.status == Status::PatchPending.as_str()
            && other.parent_artifact_id.as_deref() == Some(parent_id)
    });
    if rival {
        errors.push(format!(
            "parent artifact '{parent_id}' already has a pending patch"
        ));
    }
    Ok(())
}

fn is_rollback_ancestor(engine: &Engine, target_id: &str) -> Result<bool> {
    let artifacts = engine.store.artifacts()?;
    let parents: BTreeMap<&str, Option<&str>> = artifacts
        .iter()
        .map(|item| (item.id.as_str(), item.parent_artifact_id.as_deref()))
        .collect();
    let mut visited = BTreeSet::new();
    let mut stack: Vec<&str> = artifacts
        .iter()
        .filter(|item| item.status != Status::Archived.as_str())
        .filter_map(|item| item.parent_artifact_id.as_deref())
        .collect();
    while let Some(ancestor) = stack.pop() {
        if ancestor == target_id {
            return Ok(true);
        }
        if visited.insert(ancestor)
            && let Some(Some(next_parent)) = parents.get(ancestor)
        {
            stack.push(next_parent);
        }
    }
    Ok(false)
}

fn bound_keys(artifact: &GrowthArtifact) -> BTreeSet<&str> {
    bindings_of(artifact)
        .into_iter()
        .flat_map(|(_, bindings)| bindings.keys().map(String::as_str))
        .collect()
}

fn bindings_of(artifact: &GrowthArtifact) -> Vec<(String, &Bindings)> {
    let mut collected = vec![("view".to_string(), &artifact.view.data_bindings)];
    collected.extend(
        artifact
            .view
            .children
            .iter()
            .map(|child| (format!("view.children[{}]", child.id), &child.data_bindings)),
    );
    collected
}

fn query_reference(binding: &str) -> Option<&str> {
    let reference = binding.strip_prefix(BINDING_PREFIX)?;
    let query_id = reference.split('.').next().unwrap_or("");
    (!query_id.is_empty()).then_some(query_id)
}

fn hydrated_field(binding: &str) -> Option<&str> {
    let reference = binding.strip_prefix(BINDING_PREFIX)?;
    reference.split_once('.').map(|(_, field)| field)
}

fn hydrated_fields() -> BTreeSet<String> {
    schemars::schema_for!(HydratedQueryResult)
        .schema
        .object
        .iter()
        .flat_map(|object| object.properties.keys())
        .cloned()
        .collect()
}

fn inherit_patch_version(engine: &Engine, artifact: &mut GrowthArtifact) {
    if artifact.status != Status::PatchPending.as_str() {
        return;
    }
    let Some(parent_id) = artifact.parent_artifact_id.as_deref() else {
        return;
    };
    if let Ok(Some(parent)) = engine.store.artifact(parent_id) {
        artifact.version = parent.version + 1;
    }
}

fn summary(artifact: &GrowthArtifact) -> ArtifactSummary {
    ArtifactSummary {
        id: artifact.id.clone(),
        version: artifact.version,
        status: artifact.status.clone(),
        target: artifact.target.clone(),
        title: artifact.title.clone(),
        component: artifact.view.component.clone(),
        metric_keys: metric_keys_of(artifact),
    }
}

pub(crate) fn payload(engine: &Engine) -> Result<CompilerPayload> {
    let mut connected_metrics = Vec::new();
    for metric in engine
        .store
        .catalog()?
        .into_iter()
        .filter(|metric| metric.connected)
    {
        let Some(latest_day) = engine.store.latest_day(&metric.key)? else {
            continue;
        };
        let points = daily_points(
            engine,
            &metric,
            None,
            latest_day - Duration::days(13),
            latest_day,
        )?;
        let week_start = latest_day - Duration::days(6);
        let week_values: Vec<f64> = points
            .iter()
            .filter(|(day, _)| *day >= week_start)
            .map(|(_, value)| *value)
            .collect();
        let baseline_values: Vec<f64> = points
            .iter()
            .filter(|(day, _)| *day < latest_day)
            .map(|(_, value)| *value)
            .collect();
        let latest_value = week_values.last().copied().unwrap_or(0.0);
        connected_metrics.push(CompilerMetricSummary {
            metric_key: metric.key,
            display_name: metric.display_name,
            domain: metric.domain,
            unit: metric.unit,
            default_aggregation: metric.default_aggregation,
            dimensions: metric.dimensions,
            recommended_primitives: metric.recommended_primitives,
            sample_days: metric.sample_days,
            latest_value: round2(latest_value),
            seven_day_avg: round2(mean(&week_values).unwrap_or(0.0)),
            z_score: round2(z_score(latest_value, &baseline_values).unwrap_or(0.0)),
        });
    }
    let artifacts = engine.store.artifacts()?;
    let active_artifacts = artifacts
        .iter()
        .filter(|artifact| artifact.status == Status::Active.as_str())
        .map(summary)
        .collect();
    let pending_artifacts = artifacts
        .iter()
        .filter(|artifact| {
            matches!(
                Status::parse(&artifact.status),
                Some(Status::Proposed | Status::PatchPending)
            )
        })
        .map(summary)
        .collect();
    let dismissed_artifacts = engine
        .store
        .recent_artifacts_with_status(Status::Archived.as_str(), DISMISSED_LIMIT)?;
    let dismissed_artifacts = dismissed_artifacts.iter().map(summary).collect();
    let policy_rules = engine
        .store
        .policies()?
        .iter()
        .map(|policy| policy.summary.clone())
        .collect();
    Ok(CompilerPayload {
        connected_metrics,
        today: engine.today().to_string(),
        evolution_stage: engine.evolution_stage()?,
        active_artifacts,
        pending_artifacts,
        dismissed_artifacts,
        policy_rules,
        allowed_primitives: Primitive::ALL
            .iter()
            .map(|primitive| primitive.as_str().to_string())
            .collect(),
        os_widget_primitives: OS_WIDGET_PRIMITIVES
            .iter()
            .map(|primitive| primitive.as_str().to_string())
            .collect(),
        raw_telemetry_included: false,
    })
}

impl Engine {
    pub fn get_compiler_payload(&self) -> Result<CompilerPayload> {
        payload(self)
    }

    pub fn widget_chat(
        &mut self,
        input: crate::types::WidgetChatInput,
    ) -> Result<crate::types::HydratedArtifact> {
        self.widget_with_trials(input, Vec::new())
    }

    pub(crate) fn trial_activity(
        &mut self,
        input: crate::types::ActivityTrialInput,
    ) -> Result<crate::types::HydratedArtifact> {
        use crate::engine::invalid;
        if input.requests_json.len() > 65536 {
            return Err(invalid("체험을 다시 시작하세요."));
        }
        let trials: Vec<(crate::activity::Request, i64)> =
            serde_json::from_str(&input.requests_json)
                .map_err(|_| invalid("체험 동작을 확인하세요."))?;
        if trials.len() > 50 {
            return Err(invalid(
                "체험은 50번까지 가능합니다. 초기화한 뒤 다시 시도하세요.",
            ));
        }
        self.widget_with_trials(
            crate::types::WidgetChatInput {
                recipe_json: input.recipe_json,
                parent_id: input.parent_id,
                apply: false,
            },
            trials,
        )
    }

    fn widget_with_trials(
        &mut self,
        input: crate::types::WidgetChatInput,
        trials: Vec<(crate::activity::Request, i64)>,
    ) -> Result<crate::types::HydratedArtifact> {
        use crate::engine::invalid;
        let mut recipe: serde_json::Value =
            serde_json::from_str(&input.recipe_json).map_err(|e| invalid(e.to_string()))?;
        if let Some(raw) = recipe.get("activity") {
            let activity: crate::activity::Activity =
                serde_json::from_value(raw.clone()).map_err(|e| invalid(e.to_string()))?;
            return self.api_transaction(input.apply, |engine| {
                let key =
                    activity.register(engine, recipe["metric"].as_str().unwrap_or_default())?;
                let now = chrono::Utc::now();
                for (request, ms) in trials {
                    let at = chrono::DateTime::from_timestamp_millis(ms)
                        .ok_or_else(|| invalid("체험 시각을 확인하세요."))?
                        .min(now);
                    activity.execute(engine, &key, request, at)?;
                }
                recipe["metric"] = key.into();
                engine.apply_widget_recipe(input, recipe)
            });
        }
        if !trials.is_empty() {
            return Err(invalid("체험할 기록 동작이 없습니다."));
        }
        self.apply_widget_recipe(input, recipe)
    }

    fn apply_widget_recipe(
        &mut self,
        input: crate::types::WidgetChatInput,
        recipe: serde_json::Value,
    ) -> Result<crate::types::HydratedArtifact> {
        use crate::engine::invalid;
        let mut next = widget_proposal(self, recipe).map_err(invalid)?;
        if !input.parent_id.is_empty() {
            let id = input.parent_id;
            let parent = self.require_artifact(&id)?;
            if parent.status != Status::Active.as_str()
                || parent.target != SurfaceTarget::AppPinned.as_str()
            {
                return Err(invalid(
                    "원본 카드가 변경됐습니다. 보드에서 다시 열어 주세요.",
                ));
            }
            if metric_keys_of(&parent) != metric_keys_of(&next) {
                return Err(invalid("다른 지표는 새 대화에서 만들어 주세요."));
            }
            next.id = stable_id("revision", &[&id, &next.id]);
            next.version = parent
                .version
                .checked_add(1)
                .ok_or_else(|| invalid("버전 번호가 너무 큽니다."))?;
            next.parent_artifact_id = Some(id);
            next.slot_order = parent.slot_order;
        } else if crate::activity::Activity::from_artifact(&next).is_some()
            && self.store.artifact(&next.id)?.is_some()
        {
            next.id = stable_id("widget", &[&next.id, &self.store.new_activity_key()?]);
        }
        let errors = validate_artifact(self, &next)?;
        if !errors.is_empty() {
            return Err(invalid(errors.join(" · ")));
        }
        let preview = self.hydrate_artifact(&next)?;
        if !input.apply {
            return Ok(preview);
        }
        self.save_board_revision(&mut next)?;
        self.hydrate_artifact(&next)
    }

    pub(crate) fn save_board_revision(&mut self, next: &mut GrowthArtifact) -> Result<()> {
        use crate::engine::invalid;
        let mut replaced = Vec::new();
        if let Some(id) = &next.parent_artifact_id {
            for mut old in self.store.artifacts()? {
                if old.id == *id
                    || (old.status == Status::PatchPending.as_str()
                        && old.parent_artifact_id.as_ref() == Some(id))
                {
                    old.status = Status::Archived.as_str().into();
                    old.slot_order = None;
                    replaced.push(old);
                }
            }
        }
        next.status = Status::Active.as_str().into();
        next.target = SurfaceTarget::AppPinned.as_str().into();
        if next.slot_order.is_none() {
            next.slot_order = Some(self.store.next_slot_order()?);
        }
        next.confirmed_at = Some(self.today().to_string());
        let mut updates = vec![(&*next, TriggerKind::Compiled)];
        for old in &replaced {
            updates.push((
                old,
                self.store
                    .trigger_kind(&old.id)?
                    .ok_or_else(|| invalid("원본 카드가 없습니다."))?,
            ));
        }
        self.store.upsert_artifacts_atomic(&updates)
    }

    pub fn submit_compiled_artifact(
        &mut self,
        artifact_json: &str,
    ) -> Result<SubmitCompiledOutput> {
        let validated = match parse_artifact(artifact_json, self) {
            Err(error) => Err(vec![error]),
            Ok(artifact)
                if artifact
                    .queries
                    .iter()
                    .any(|query| query.metric_key.starts_with("activity-"))
                    || artifact.view.props.contains_key("activity") =>
            {
                Err(vec![
                    "직접 만든 기록의 수정과 공유는 새 위젯에서 선택하세요.".into(),
                ])
            }
            Ok(artifact) => {
                let mut artifact = artifact;
                inherit_patch_version(self, &mut artifact);
                let errors = validate_artifact(self, &artifact)?;
                if errors.is_empty() {
                    Ok(artifact)
                } else {
                    Err(errors)
                }
            }
        };
        match validated {
            Ok(artifact) => {
                let retried = self.store.artifact(&artifact.id)?.is_some();
                self.store
                    .upsert_artifact(&artifact, TriggerKind::Compiled)?;
                Ok(SubmitCompiledOutput {
                    accepted: true,
                    retried,
                    errors: Vec::new(),
                    snapshot: self.snapshot()?,
                })
            }
            Err(errors) => Ok(SubmitCompiledOutput {
                accepted: false,
                retried: false,
                errors,
                snapshot: self.snapshot()?,
            }),
        }
    }
}
