#![allow(dead_code)]

use std::collections::BTreeMap;

use chrono::NaiveDate;
use one_core::engine::Engine;
use one_core::types::*;
use one_core::{SLEEP, STEPS};

pub fn today() -> NaiveDate {
    NaiveDate::from_ymd_opt(2026, 12, 6).unwrap()
}

pub fn engine() -> Engine {
    Engine::open_memory().unwrap().with_today(today())
}

pub fn connect_both(engine: &mut Engine) {
    engine.connect_source("github", 14).unwrap();
    engine.connect_source("health_connect", 14).unwrap();
}

pub fn metric<'a>(snapshot: &'a AppSnapshot, key: &str) -> &'a MetricCatalogItem {
    snapshot
        .sources
        .iter()
        .find(|metric| metric.key == key)
        .unwrap()
}

pub fn only<'a>(items: &'a [HydratedArtifact], component: &str) -> &'a HydratedArtifact {
    let matches: Vec<&HydratedArtifact> = items
        .iter()
        .filter(|hydrated| hydrated.artifact.view.component == component)
        .collect();
    assert_eq!(matches.len(), 1, "expected exactly one {component}");
    matches[0]
}

pub fn trigger<'a>(snapshot: &'a AppSnapshot, kind: &str) -> &'a TriggerEvaluation {
    snapshot
        .last_triggers
        .iter()
        .find(|trigger| trigger.kind == kind)
        .unwrap()
}

pub fn policy_input(action: &str, artifact_id: Option<&str>) -> ApplyUserPolicyInput {
    ApplyUserPolicyInput {
        action_type: action.to_string(),
        related_metric_keys: Vec::new(),
        summary: String::new(),
        parameters: BTreeMap::new(),
        artifact_id: artifact_id.map(str::to_string),
    }
}

pub fn sample(
    metric_key: &str,
    id: &str,
    day: NaiveDate,
    value: f64,
    source_record_id: Option<&str>,
) -> NormalizedMetricSample {
    NormalizedMetricSample {
        id: id.to_string(),
        metric_key: metric_key.to_string(),
        timestamp: day.to_string(),
        value,
        dimensions: BTreeMap::from([("repo".to_string(), "one-core".to_string())]),
        source_record_id: source_record_id.map(str::to_string),
    }
}

pub fn sleep_sample(day: NaiveDate, hours: f64) -> NormalizedMetricSample {
    NormalizedMetricSample {
        dimensions: BTreeMap::from([("stage".to_string(), "total".to_string())]),
        ..sample(SLEEP, &format!("test:sleep:{day}"), day, hours, None)
    }
}

pub fn steps_sample(day: NaiveDate, steps: f64) -> NormalizedMetricSample {
    NormalizedMetricSample {
        dimensions: BTreeMap::from([("activity".to_string(), "walking".to_string())]),
        ..sample(STEPS, &format!("test:steps:{day}"), day, steps, None)
    }
}

pub fn repo_sample(
    metric_key: &str,
    repo: &str,
    day: NaiveDate,
    value: f64,
) -> NormalizedMetricSample {
    NormalizedMetricSample {
        dimensions: BTreeMap::from([("repo".to_string(), repo.to_string())]),
        ..sample(
            metric_key,
            &format!("test:{metric_key}:{repo}:{day}"),
            day,
            value,
            None,
        )
    }
}

pub fn sleep_alerts(snapshot: &AppSnapshot) -> Vec<&HydratedArtifact> {
    snapshot
        .auto_feed
        .iter()
        .filter(|hydrated| {
            hydrated.artifact.view.component == "ActionAlertBanner"
                && hydrated.artifact.queries[0].metric_key == SLEEP
        })
        .collect()
}

pub fn compiled_json(engine: &Engine, mutate: impl FnOnce(&mut serde_json::Value)) -> String {
    let snapshot = engine.snapshot().unwrap();
    let card = only(&snapshot.auto_feed, "MetricStatCard").artifact.clone();
    let mut value = serde_json::to_value(&card).unwrap();
    value["status"] = serde_json::json!("proposed");
    value["target"] = serde_json::json!("app_autofeed");
    mutate(&mut value);
    value.to_string()
}
