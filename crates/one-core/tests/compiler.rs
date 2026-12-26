use std::collections::BTreeMap;

use one_core::COMMITS;
use one_core::engine::Engine;
use one_core::types::*;

mod support;

fn assert_rejected(output: SubmitCompiledOutput, expected: &str, feed_before: usize) {
    assert!(!output.accepted, "expected rejection mentioning {expected}");
    assert!(!output.retried);
    assert!(
        output.errors.iter().any(|error| error.contains(expected)),
        "want {expected:?}, got {:?}",
        output.errors
    );
    assert_eq!(
        output.snapshot.auto_feed.len(),
        feed_before,
        "store untouched"
    );
}

fn reject_raw(engine: &mut Engine, json: &str, expected: &str, feed_before: usize) {
    let output = engine.submit_compiled_artifact(json).unwrap();
    assert_rejected(output, expected, feed_before);
}

fn reject(
    engine: &mut Engine,
    mutate: impl FnOnce(&mut serde_json::Value),
    expected: &str,
    feed_before: usize,
) {
    let json = support::compiled_json(engine, mutate);
    let output = engine.submit_compiled_artifact(&json).unwrap();
    assert_rejected(output, expected, feed_before);
}

fn accept(engine: &mut Engine, json: String) -> SubmitCompiledOutput {
    let output = engine.submit_compiled_artifact(&json).unwrap();
    assert!(output.accepted, "{:?}", output.errors);
    assert!(output.errors.is_empty());
    output
}

#[test]
fn compiler_uses_calendar_windows_and_counts_days_outside_the_baseline() {
    let mut engine = support::engine();
    engine.connect_source("github", 0).unwrap();
    let latest = support::today() - chrono::Duration::days(3);
    let samples = [
        (14, 91.0),
        (13, 1.0),
        (7, 3.0),
        (6, 5.0),
        (1, 7.0),
        (0, 10.0),
        (0, 2.0),
    ]
    .into_iter()
    .enumerate()
    .map(|(index, (offset, value))| {
        support::sample(
            COMMITS,
            &format!("sample-{index}"),
            latest - chrono::Duration::days(offset),
            value,
            None,
        )
    })
    .collect::<Vec<_>>();
    engine.ingest_samples(&samples, false).unwrap();
    let payload = engine.get_compiler_payload().unwrap();
    assert_eq!(payload.connected_metrics.len(), 1);
    let commits = &payload.connected_metrics[0];
    assert_eq!(commits.metric_key, COMMITS);
    assert_eq!(commits.sample_days, 6);
    assert_eq!(commits.latest_value, 12.0);
    assert_eq!(commits.seven_day_avg, 8.0);
    assert_eq!(commits.z_score, 3.58);
}

#[test]
fn compiler_payload_exposes_aggregates_only() {
    let mut engine = support::engine();
    support::connect_both(&mut engine);
    let payload = engine.get_compiler_payload().unwrap();
    assert!(!payload.raw_telemetry_included);
    assert_eq!(payload.connected_metrics.len(), 4);
    let commits = payload
        .connected_metrics
        .iter()
        .find(|metric| metric.metric_key == COMMITS)
        .unwrap();
    assert_eq!(commits.sample_days, 14);
    assert_eq!(commits.dimensions, ["repo"]);
    assert_eq!(commits.default_aggregation, "sum");
    assert!(
        commits
            .recommended_primitives
            .contains(&"PeriodComparisonBar".to_string())
    );
    assert!(commits.seven_day_avg > 0.0);
    assert!(commits.latest_value > 0.0);
    assert!(commits.z_score.abs() < 2.0);
    assert_eq!(
        payload.allowed_primitives,
        [
            "MetricStatCard",
            "ProgressRing",
            "TrendAgainstBaseline",
            "PeriodComparisonBar",
            "ActivityHeatmap",
            "CorrelationScatter",
            "ActionAlertBanner",
        ]
    );
    assert_eq!(
        payload.os_widget_primitives,
        ["MetricStatCard", "ProgressRing", "ActivityHeatmap"]
    );
    let json = serde_json::to_string(&payload).unwrap();
    assert!(!json.contains("seed:"), "no sample ids");
    assert!(!json.contains("2026-11-"), "no sample dates");
    assert!(!json.contains("one-core"), "no raw dimension values");

    let snapshot = engine.snapshot().unwrap();
    let card = snapshot
        .auto_feed
        .iter()
        .find(|hydrated| {
            hydrated.artifact.view.component == "MetricStatCard"
                && hydrated.artifact.queries[0].metric_key == COMMITS
        })
        .unwrap()
        .artifact
        .clone();
    engine.confirm_artifact(&card.id).unwrap();
    let payload = engine.get_compiler_payload().unwrap();
    assert_eq!(payload.today, "2026-12-06");
    assert_eq!(
        payload.evolution_stage, 2,
        "an active starter widget is Stage 2"
    );
    assert_eq!(payload.active_artifacts.len(), 1);
    let active = payload
        .active_artifacts
        .iter()
        .find(|artifact| artifact.id == card.id)
        .unwrap();
    assert_eq!(active.component, "MetricStatCard");
    assert_eq!(active.metric_keys, [COMMITS]);
    assert_eq!(active.status, "active");
    assert!(payload.pending_artifacts.len() >= 4);
    assert!(
        payload
            .pending_artifacts
            .iter()
            .all(|artifact| artifact.status == "proposed" && artifact.id != card.id)
    );
    assert!(payload.dismissed_artifacts.is_empty());
    let heatmap = snapshot
        .auto_feed
        .iter()
        .find(|hydrated| hydrated.artifact.view.component == "ActivityHeatmap")
        .unwrap()
        .artifact
        .id
        .clone();
    engine.dismiss_artifact(&heatmap, false).unwrap();
    let payload = engine.get_compiler_payload().unwrap();
    assert_eq!(payload.dismissed_artifacts.len(), 1);
    assert_eq!(payload.dismissed_artifacts[0].component, "ActivityHeatmap");
    assert_eq!(payload.dismissed_artifacts[0].status, "archived");
    assert!(
        payload
            .pending_artifacts
            .iter()
            .all(|artifact| artifact.id != heatmap)
    );
    let mut input = support::policy_input("goal_target", None);
    input.related_metric_keys = vec!["health.steps.daily".to_string()];
    input.summary = "걸음 목표".to_string();
    input.parameters = BTreeMap::from([("targetValue".to_string(), "9000".to_string())]);
    engine.apply_user_policy(&input).unwrap();
    assert_eq!(
        engine.get_compiler_payload().unwrap().policy_rules,
        ["걸음 목표"]
    );
}

#[test]
fn submit_compiled_rejects_broken_artifacts_without_touching_the_store() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    let before = engine.snapshot().unwrap().auto_feed.len();

    reject_raw(&mut engine, "{not json", "invalid JSON", before);
    reject_raw(&mut engine, "[]", "must be an object", before);
    reject(
        &mut engine,
        |value| {
            value["view"]["component"] = serde_json::json!("MagicWidget");
        },
        "7 semantic primitives",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["target"] = serde_json::json!("os_widget");
            value["view"]["component"] = serde_json::json!("CorrelationScatter");
        },
        "os_widget",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["view"]["dataBindings"]["primary"] = serde_json::json!("$queries.nope");
        },
        "unknown query 'nope'",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["view"]["dataBindings"]["series"] = serde_json::json!("$queries.q1.bogus");
        },
        "unknown hydrated field 'bogus'",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["view"]["dataBindings"]["trend"] = serde_json::json!("q1.deltaPct");
        },
        "must reference $queries.<queryId>",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["view"]["component"] = serde_json::json!("TrendAgainstBaseline");
            value["view"]["dataBindings"] = serde_json::json!({ "primary": "$queries.q1" });
        },
        "requires a data binding 'baseline'",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["queries"][0]["metricKey"] = serde_json::json!("nope.metric");
        },
        "unknown metricKey 'nope.metric'",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["queries"][0]["aggregation"] = serde_json::json!("median");
        },
        "unknown aggregation 'median'",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["status"] = serde_json::json!("active");
        },
        "must enter as 'proposed'",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["target"] = serde_json::json!("lock_screen");
        },
        "unknown target 'lock_screen'",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["queries"][0]["rangeDays"] = serde_json::json!(9999);
        },
        "rangeDays",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["target"] = serde_json::json!("os_widget");
            value["view"]["component"] = serde_json::json!("MetricStatCard");
            value["view"]["children"] = serde_json::json!([
                {
                    "id": "bad-child",
                    "component": "CorrelationScatter",
                    "props": {},
                    "dataBindings": { "primary": "$queries.q1" }
                }
            ]);
        },
        "os_widget",
        before,
    );
    reject(
        &mut engine,
        |value| {
            value["view"]["children"] = serde_json::json!([
                {
                    "id": "non-primitive",
                    "component": "Text",
                    "props": {},
                    "dataBindings": { "primary": "$queries.q1" }
                }
            ]);
        },
        "7 semantic primitives",
        before,
    );
    assert_eq!(engine.snapshot().unwrap().auto_feed.len(), before);

    let camel_json = support::compiled_json(&engine, |value| {
        value["id"] = serde_json::json!("camel-check");
        value["autoAddPolicy"] = serde_json::json!("append_series");
        value["createdAt"] = serde_json::json!("2026-12-01");
    });
    let camel_out = accept(&mut engine, camel_json);
    let camel = camel_out
        .snapshot
        .auto_feed
        .iter()
        .find(|item| item.artifact.id == "camel-check")
        .unwrap();
    assert_eq!(camel.artifact.auto_add_policy, "append_series");
    assert_eq!(camel.artifact.created_at, "2026-12-01");
    engine.dismiss_artifact("camel-check", false).unwrap();

    let json = support::compiled_json(&engine, |value| {
        value["id"] = serde_json::json!("compiled-1");
        value["title"] = serde_json::json!("내 커밋 카드");
        value["rationale"] = serde_json::json!("");
        let object = value.as_object_mut().unwrap();
        object.remove("alerts");
        object.remove("autoAddPolicy");
    });
    let output = accept(&mut engine, json.clone());
    assert!(!output.retried);
    let compiled = output
        .snapshot
        .auto_feed
        .iter()
        .find(|hydrated| hydrated.artifact.id == "compiled-1")
        .unwrap();
    assert_eq!(compiled.artifact.rationale, "내 커밋 카드");
    assert_eq!(compiled.artifact.auto_add_policy, "manual");
    assert!(compiled.artifact.alerts.is_empty());
    assert_eq!(compiled.hydrated_queries["q1"].metric_key, COMMITS);
    assert_eq!(engine.snapshot().unwrap().evolution_stage, 1);

    engine.confirm_artifact("compiled-1").unwrap();
    assert_eq!(engine.snapshot().unwrap().evolution_stage, 4);
    let again = engine.submit_compiled_artifact(&json).unwrap();
    assert_rejected(again, "already active", before);
    engine.dismiss_artifact("compiled-1", false).unwrap();
    let retried = accept(&mut engine, json);
    assert!(
        retried.retried,
        "resubmitting a dismissed artifact replaces it"
    );
    assert!(
        retried
            .snapshot
            .auto_feed
            .iter()
            .any(|hydrated| hydrated.artifact.id == "compiled-1")
    );
}

#[test]
fn accepted_artifact_without_id_gets_a_content_derived_id() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    let json = support::compiled_json(&engine, |value| {
        value["id"] = serde_json::json!("");
        value["version"] = serde_json::json!(0);
    });
    let output = accept(&mut engine, json.clone());
    assert!(!output.retried);
    let derived = output
        .snapshot
        .auto_feed
        .iter()
        .find(|hydrated| hydrated.artifact.id.starts_with("art-"))
        .expect("content-derived id");
    assert_eq!(derived.artifact.version, 1);
    assert_eq!(derived.artifact.status, "proposed");
    assert_eq!(derived.artifact.target, "app_autofeed");
    assert_eq!(derived.artifact.created_at, "2026-12-06");
    engine
        .dismiss_artifact(&derived.artifact.id, false)
        .unwrap();
    let again = accept(&mut engine, json);
    assert!(again.retried);
}
