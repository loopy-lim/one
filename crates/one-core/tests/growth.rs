use std::collections::BTreeMap;

use chrono::Duration;
use one_core::engine::{Engine, default_db_path};
use one_core::types::*;
use one_core::{COMMITS, PRS};

mod support;

#[test]
fn sqlite_persists_across_reopen_and_source_record_ids_stay_idempotent() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("data").join("one.sqlite");
    let path = path.to_str().unwrap();
    let mut first = support::engine();
    first.init_store(path).unwrap();
    assert_eq!(first.db_path(), path);
    first.connect_source("github", 3).unwrap();
    let sample = support::sample(COMMITS, "rec-1", support::today(), 4.0, Some("gh-1"));
    first
        .ingest_samples(std::slice::from_ref(&sample), false)
        .unwrap();
    first
        .ingest_samples(std::slice::from_ref(&sample), false)
        .unwrap();
    let snapshot = first.snapshot().unwrap();
    let commits = support::metric(&snapshot, COMMITS);
    assert_eq!(commits.sample_count, 7);
    assert_eq!(commits.sample_days, 3);
    assert!(commits.connected);
    assert_eq!(commits.first_synced_at.as_deref(), Some("2026-12-06"));
    let card = support::only(&snapshot.auto_feed, "MetricStatCard")
        .artifact
        .clone();
    first.confirm_artifact(&card.id).unwrap();
    let mut unknown_dimension = sample.clone();
    unknown_dimension.id = "rec-2".to_string();
    unknown_dimension
        .dimensions
        .insert("team".to_string(), "core".to_string());
    let error = first
        .ingest_samples(&[unknown_dimension], false)
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
    let mut unknown_metric = sample.clone();
    unknown_metric.id = "rec-3".to_string();
    unknown_metric.metric_key = "nope.metric".to_string();
    assert_eq!(
        first
            .ingest_samples(&[unknown_metric], false)
            .unwrap_err()
            .code(),
        "command.invalid_args"
    );
    drop(first);

    let reopened = Engine::open(path).unwrap().with_today(support::today());
    let snapshot = reopened.snapshot().unwrap();
    assert_eq!(snapshot.db_path, path);
    assert_eq!(support::metric(&snapshot, COMMITS).sample_count, 7);
    assert!(support::metric(&snapshot, COMMITS).connected);
    assert_eq!(snapshot.pinned.len(), 1);
    assert_eq!(snapshot.auto_feed.len(), 2);
    assert_eq!(
        snapshot
            .last_triggers
            .iter()
            .map(|t| t.kind.as_str())
            .collect::<Vec<_>>(),
        ["capability", "maturity", "cross_domain", "anomaly_decay"]
    );
    assert!(default_db_path().ends_with("one_personal_os.sqlite"));
}

#[test]
fn daily_water_records_replace_the_day_and_reset_without_inventing_samples() {
    let key = "daily.water.liters";
    for seed_days in [0, 7] {
        let mut engine = support::engine();
        engine.connect_source("daily", seed_days).unwrap();
        let snapshot = engine.snapshot().unwrap();
        assert_eq!(support::metric(&snapshot, key).sample_days, seed_days);
        let water = snapshot
            .auto_feed
            .iter()
            .find(|item| item.artifact.queries[0].metric_key == key)
            .unwrap();
        engine.confirm_artifact(&water.artifact.id).unwrap();
        let day = support::today();
        let id = format!("daily:{key}:{day}");
        for value in [0.25, 0.75] {
            let sample = NormalizedMetricSample {
                dimensions: BTreeMap::new(),
                ..support::sample(key, &id, day, value, Some(&id))
            };
            engine.ingest_samples(&[sample], false).unwrap();
            let saved = engine.snapshot().unwrap();
            assert_eq!(saved.pinned[0].hydrated_queries["q1"].current_value, value);
            assert_eq!(
                saved.os_widgets[0].hydrated_queries["q1"].current_value,
                value
            );
        }
        engine.set_today(day + Duration::days(1));
        let next = engine.snapshot().unwrap();
        let ring = &next.pinned[0].hydrated_queries["q1"];
        assert_eq!(ring.current_value, 0.0);
        assert!(!ring.has_comparison);
        assert_eq!(ring.time_series.last().unwrap().value, 0.75);
        assert_eq!(support::metric(&next, key).sample_days, seed_days.max(1));
    }
}

#[test]
fn disconnect_marks_source_offline_and_unknown_inputs_are_rejected() {
    let mut engine = support::engine();
    assert_eq!(
        engine.connect_source("strava", 7).unwrap_err().code(),
        "command.invalid_args"
    );
    engine.connect_source("github", 0).unwrap();
    assert_eq!(
        support::metric(&engine.snapshot().unwrap(), COMMITS).sample_count,
        0
    );
    engine.disconnect_source("github").unwrap();
    let snapshot = engine.snapshot().unwrap();
    let commits = support::metric(&snapshot, COMMITS);
    assert!(!commits.connected);
    assert_eq!(commits.first_synced_at, None);
    engine.connect_source("github", 0).unwrap();
    assert_eq!(
        support::metric(&engine.snapshot().unwrap(), COMMITS)
            .first_synced_at
            .as_deref(),
        Some("2026-12-06")
    );
    assert_eq!(
        engine.simulate_growth_event("bogus").unwrap_err().code(),
        "command.invalid_args"
    );
    assert_eq!(
        engine.remove_user_policy("missing").unwrap_err().code(),
        "command.invalid_args"
    );
    assert_eq!(
        engine.confirm_artifact("missing").unwrap_err().code(),
        "command.invalid_args"
    );
}

#[test]
fn capability_starters_confirm_and_new_repo_appends_series_without_llm() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(snapshot.auto_feed.len(), 3);
    let bar = support::only(&snapshot.auto_feed, "PeriodComparisonBar");
    assert_eq!(bar.artifact.auto_add_policy, "append_series");
    let spec = &bar.artifact.queries[0];
    assert_eq!(spec.group_by.as_deref(), Some("repo"));
    let filter = spec.dimension_filter.as_ref().unwrap();
    assert_eq!(
        (filter.field.as_str(), filter.mode.as_str()),
        ("repo", "all")
    );
    assert_eq!(bar.artifact.view.data_bindings["primary"], "$queries.q1");
    assert_eq!(
        bar.artifact.view.data_bindings["series"],
        "$queries.q1.groupedSeries"
    );
    let capability = support::trigger(&snapshot, "capability");
    assert!(capability.fired);
    assert_eq!(capability.proposed_artifact_ids.len(), 3);
    assert_eq!(snapshot.budget.weekly_proposal_limit, 3);
    assert_eq!(snapshot.budget.daily_limit, 3);
    assert_eq!(snapshot.budget.proposed_this_week, 0);
    assert_eq!(snapshot.evolution_stage, 1);
    engine.confirm_artifact(&bar.artifact.id).unwrap();
    let confirmed = engine.snapshot().unwrap();
    let pinned = support::only(&confirmed.pinned, "PeriodComparisonBar");
    let groups: Vec<&str> = pinned.hydrated_queries["q1"]
        .grouped_series
        .iter()
        .map(|group| group.group.as_str())
        .collect();
    assert_eq!(groups, ["one-core", "one-ui"]);

    engine.simulate_growth_event("new_repo").unwrap();
    let snapshot = engine.snapshot().unwrap();
    let query = &support::only(&snapshot.pinned, "PeriodComparisonBar").hydrated_queries["q1"];
    let new_repo = query
        .grouped_series
        .iter()
        .find(|group| group.group == "one-a2ui")
        .expect("new repo series");
    assert!(new_repo.is_new);
    assert_eq!(new_repo.value, 5.0);
    assert_eq!(query.grouped_series.len(), 3);
    assert!(
        query
            .grouped_series
            .iter()
            .filter(|group| group.group != "one-a2ui")
            .all(|group| !group.is_new)
    );
    assert_eq!(query.known_dimensions, ["one-a2ui", "one-core", "one-ui"]);
    assert_eq!(snapshot.evolution_stage, 2);
    assert_eq!(snapshot.auto_feed.len(), 2);
}

#[test]
fn removing_a_board_card_retires_only_its_pending_upgrade() {
    let mut engine = support::engine();
    engine.connect_source("healthkit", 14).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let card = support::only(&snapshot.auto_feed, "MetricStatCard");
    engine.confirm_artifact(&card.artifact.id).unwrap();
    engine
        .simulate_growth_event("advance_maturity_14d")
        .unwrap();
    let before = engine.snapshot().unwrap();
    let patch = support::only(&before.auto_feed, "TrendAgainstBaseline");
    engine.dismiss_artifact(&card.artifact.id, false).unwrap();
    let after = engine.snapshot().unwrap();
    assert!(after.pinned.is_empty());
    assert!(after.os_widgets.is_empty());
    assert_eq!(after.auto_feed.len(), before.auto_feed.len() - 1);
    for remaining in &after.auto_feed {
        assert_ne!(remaining.artifact.id, patch.artifact.id);
        assert!(
            before
                .auto_feed
                .iter()
                .any(|item| item.artifact.id == remaining.artifact.id)
        );
    }
    assert_eq!(after.policies.len(), before.policies.len());
    assert!(engine.confirm_artifact(&patch.artifact.id).is_err());
}

#[test]
fn maturity_patch_promotes_archives_parent_and_rolls_back() {
    let mut engine = support::engine();
    engine.connect_source("healthkit", 14).unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert!(
        snapshot
            .sources
            .iter()
            .filter(|metric| metric.domain == "health")
            .all(|metric| metric.connected)
    );
    assert!(
        snapshot
            .sources
            .iter()
            .any(|metric| metric.source == "healthkit")
    );
    assert_eq!(snapshot.auto_feed.len(), 2);
    let ring = support::only(&snapshot.auto_feed, "ProgressRing");
    assert_eq!(ring.hydrated_queries["q1"].target_value, Some(8000.0));
    assert!(ring.hydrated_queries["q1"].current_value > 0.0);
    let card = support::only(&snapshot.auto_feed, "MetricStatCard");
    engine.confirm_artifact(&card.artifact.id).unwrap();
    assert!(!support::trigger(&engine.snapshot().unwrap(), "maturity").fired);

    engine
        .simulate_growth_event("advance_maturity_14d")
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    let patch = support::only(&snapshot.auto_feed, "TrendAgainstBaseline");
    assert_eq!(patch.artifact.status, "patch_pending");
    assert_eq!(patch.artifact.version, 2);
    assert_eq!(
        patch.artifact.parent_artifact_id.as_deref(),
        Some(card.artifact.id.as_str())
    );
    assert_eq!(patch.artifact.target, "app_pinned");
    assert_eq!(patch.previous_version_title.as_deref(), Some("수면 시간"));
    assert_eq!(
        patch.previous_version_component.as_deref(),
        Some("MetricStatCard")
    );
    assert!(!patch.can_rollback);
    assert_eq!(
        patch.artifact.view.data_bindings["baseline"],
        "$queries.q1.baselineValue"
    );
    let trend = &patch.hydrated_queries["q1"];
    assert_eq!(trend.time_series.len(), 14);
    assert!(trend.baseline_value.unwrap() > 6.0);
    assert!(support::trigger(&snapshot, "maturity").fired);
    assert_eq!(snapshot.budget.proposed_this_week, 2);

    engine.confirm_artifact(&patch.artifact.id).unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(snapshot.archived_count, 1);
    let active = support::only(&snapshot.pinned, "TrendAgainstBaseline");
    assert!(active.can_rollback);
    assert_eq!(active.artifact.slot_order, Some(0));
    assert_eq!(active.artifact.confirmed_at.as_deref(), Some("2026-12-06"));
    assert_eq!(snapshot.evolution_stage, 3);

    engine.rollback_artifact(&active.artifact.id).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let restored = support::only(&snapshot.pinned, "MetricStatCard");
    assert_eq!(restored.artifact.id, card.artifact.id);
    assert!(!restored.can_rollback);
    assert_eq!(restored.artifact.slot_order, Some(0));
    assert_eq!(snapshot.archived_count, 1);
    assert!(
        snapshot
            .pinned
            .iter()
            .all(|h| h.artifact.view.component != "TrendAgainstBaseline")
    );
    engine
        .simulate_growth_event("advance_maturity_14d")
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert!(!support::trigger(&snapshot, "maturity").fired);
    assert!(
        snapshot
            .auto_feed
            .iter()
            .all(|h| h.artifact.view.component != "TrendAgainstBaseline")
    );
}

#[test]
fn cross_domain_distinguishes_history_from_overlap_and_refreshes_on_resync() {
    let mut engine = support::engine();
    engine.set_today(support::today() - Duration::days(1));
    engine.connect_source("github", 14).unwrap();
    engine.set_today(support::today());
    engine.connect_source("health_connect", 13).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let trigger = support::trigger(&snapshot, "cross_domain");
    assert_eq!(trigger.reason.matches("데이터 부족 (14일 미만)").count(), 4);

    engine.connect_source("health_connect", 14).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let trigger = support::trigger(&snapshot, "cross_domain");
    assert_eq!(
        trigger.reason.matches("동시 기록 부족 (13/14일)").count(),
        4
    );
    assert!(!trigger.fired);

    engine.connect_source("github", 14).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let trigger = support::trigger(&snapshot, "cross_domain");
    assert!(trigger.fired);
    assert_eq!(
        trigger.reason,
        concat!(
            "수면 시간×일일 커밋 r=0.97 → CorrelationScatter 제안 · ",
            "수면 시간×병합된 PR 상관 약함 (r=0.14) · ",
            "일일 걸음×일일 커밋 상관 약함 (r=0.26) · ",
            "일일 걸음×병합된 PR 상관 약함 (r=0.39)"
        )
    );
}

#[test]
fn cross_domain_correlation_proposes_scatter_until_rejected() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    assert!(!support::trigger(&engine.snapshot().unwrap(), "cross_domain").fired);
    engine.connect_source("health_connect", 14).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let scatters: Vec<&HydratedArtifact> = snapshot
        .auto_feed
        .iter()
        .filter(|h| h.artifact.view.component == "CorrelationScatter")
        .collect();
    assert_eq!(
        scatters.len(),
        1,
        "independent pairs must stay below the threshold"
    );
    let scatter = scatters[0];
    assert_eq!(scatter.artifact.title, "수면 시간 대비 커밋 생산성");
    let sleep = &scatter.hydrated_queries["q1"];
    assert_eq!(sleep.metric_key, "health.sleep.duration");
    assert!(sleep.pearson_r.unwrap() >= 0.45);
    assert_eq!(sleep.paired_series.len(), 14);
    let commits = &scatter.hydrated_queries["q2"];
    assert_eq!(commits.metric_key, COMMITS);
    assert!(commits.pearson_r.unwrap() >= 0.45);
    assert!(
        commits
            .paired_series
            .iter()
            .all(|point| point.label.contains('-'))
    );
    let trigger = support::trigger(&snapshot, "cross_domain");
    assert!(trigger.fired);
    assert!(trigger.reason.contains("r="), "{}", trigger.reason);
    assert_eq!(snapshot.budget.proposed_this_week, 1);
    engine
        .simulate_growth_event("advance_maturity_14d")
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert!(
        !support::trigger(&snapshot, "cross_domain").fired,
        "idempotent: already proposed"
    );

    engine.dismiss_artifact(&scatter.artifact.id, true).unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(snapshot.policies.len(), 1);
    let policy = &snapshot.policies[0];
    assert_eq!(policy.action_type, "reject_pattern");
    assert_eq!(
        policy.related_metric_keys,
        ["health.sleep.duration", COMMITS]
    );
    assert_eq!(
        policy.parameters["pair"],
        "github.commits.daily,health.sleep.duration"
    );
    assert_eq!(policy.summary, "제안 거절: 수면 시간 대비 커밋 생산성");
    assert_eq!(snapshot.archived_count, 1);
    assert!(
        snapshot
            .auto_feed
            .iter()
            .all(|h| h.artifact.view.component != "CorrelationScatter")
    );
    engine
        .simulate_growth_event("advance_maturity_14d")
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    let trigger = support::trigger(&snapshot, "cross_domain");
    assert!(!trigger.fired);
    assert!(trigger.reason.contains("거절 패턴"), "{}", trigger.reason);
    assert!(
        snapshot
            .auto_feed
            .iter()
            .all(|h| h.artifact.view.component != "CorrelationScatter")
    );
    engine.remove_user_policy(&policy.id).unwrap();
    assert!(snapshot.policies.is_empty() || engine.snapshot().unwrap().policies.is_empty());
}

#[test]
fn anomaly_alert_carries_z_score_and_one_tap_policy_feedback() {
    let mut engine = support::engine();
    support::connect_both(&mut engine);
    let snapshot = engine.snapshot().unwrap();
    assert!(
        snapshot
            .auto_feed
            .iter()
            .all(|h| h.artifact.view.component != "ActionAlertBanner"),
        "plain seeds must not alert"
    );
    assert!(
        support::trigger(&snapshot, "anomaly_decay")
            .reason
            .contains("정상")
    );

    engine.simulate_growth_event("inject_anomaly").unwrap();
    let snapshot = engine.snapshot().unwrap();
    let alerts: Vec<&HydratedArtifact> = snapshot
        .auto_feed
        .iter()
        .filter(|h| h.artifact.view.component == "ActionAlertBanner")
        .collect();
    assert_eq!(alerts.len(), 2, "sleep drop and commit spike both alert");
    let sleep_alert = alerts
        .iter()
        .find(|h| h.artifact.queries[0].metric_key == "health.sleep.duration")
        .unwrap();
    assert!(sleep_alert.artifact.title.contains("급감"));
    assert_eq!(sleep_alert.artifact.auto_add_policy, "manual");
    assert_eq!(sleep_alert.artifact.alerts[0].cooldown_hours, 24);
    let query = &sleep_alert.hydrated_queries["q1"];
    assert_eq!(query.current_value, 3.2);
    assert!(query.z_score.unwrap() <= -2.0);
    assert!(query.summary.contains("이상치"));
    let action_types: Vec<&str> = query
        .suggested_actions
        .iter()
        .map(|action| action.action_type.as_str())
        .collect();
    assert_eq!(
        action_types,
        ["exception_label", "threshold_override", "reject_pattern"]
    );
    assert!(query.suggested_actions[1].label.contains("|z| ≥ 3.0"));
    assert_eq!(snapshot.budget.sent_today, 2);
    assert!(support::trigger(&snapshot, "anomaly_decay").fired);

    engine
        .apply_user_policy(&support::policy_input(
            "exception_label",
            Some(&sleep_alert.artifact.id),
        ))
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    let policy = snapshot
        .policies
        .iter()
        .find(|policy| policy.action_type == "exception_label")
        .unwrap();
    assert!(!policy.parameters["reason"].is_empty());
    assert_eq!(policy.related_metric_keys, ["health.sleep.duration"]);
    assert!(
        snapshot
            .auto_feed
            .iter()
            .all(|h| h.artifact.id != sleep_alert.artifact.id)
    );
    engine.simulate_growth_event("inject_anomaly").unwrap();
    assert_eq!(
        support::sleep_alerts(&engine.snapshot().unwrap()).len(),
        0,
        "labeled exception stays suppressed"
    );

    let next_day = support::today() + Duration::days(1);
    engine.set_today(next_day);
    engine
        .ingest_samples(&[support::sleep_sample(next_day, 3.0)], true)
        .unwrap();
    assert_eq!(
        support::sleep_alerts(&engine.snapshot().unwrap()).len(),
        1,
        "a new day's drop alerts again"
    );
}

#[test]
fn threshold_override_raises_alert_bar_until_removed() {
    let mut engine = support::engine();
    engine.connect_source("health_connect", 14).unwrap();
    let day_two = support::today() + Duration::days(1);
    engine.set_today(day_two);
    engine
        .ingest_samples(&[support::sleep_sample(day_two, 5.6)], true)
        .unwrap();
    let alerted = engine.snapshot().unwrap();
    let alert = support::sleep_alerts(&alerted)[0];
    let z = alert.hydrated_queries["q1"].z_score.unwrap();
    assert!((-3.0..-2.0).contains(&z), "mild drop z was {z}");
    engine
        .apply_user_policy(&support::policy_input(
            "threshold_override",
            Some(&alert.artifact.id),
        ))
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    let policy = snapshot
        .policies
        .iter()
        .find(|policy| policy.action_type == "threshold_override")
        .unwrap();
    assert_eq!(policy.parameters["threshold"], "3");
    assert!(support::sleep_alerts(&snapshot).is_empty());

    let day_three = day_two + Duration::days(1);
    engine.set_today(day_three);
    engine
        .ingest_samples(&[support::sleep_sample(day_three, 5.5)], true)
        .unwrap();
    assert!(
        support::sleep_alerts(&engine.snapshot().unwrap()).is_empty(),
        "raised threshold suppresses mild drops"
    );
    engine.remove_user_policy(&policy.id).unwrap();
    engine.run_triggers().unwrap();
    let snapshot = engine.snapshot().unwrap();
    let alerts = support::sleep_alerts(&snapshot);
    assert_eq!(alerts.len(), 1);
    assert_eq!(alerts[0].artifact.alerts[0].threshold, 2.0);
    assert_eq!(snapshot.policies.len(), 0);
}

#[test]
fn goal_target_policy_updates_progress_ring_target() {
    let mut engine = support::engine();
    engine.connect_source("health_connect", 14).unwrap();
    assert_eq!(
        support::only(&engine.snapshot().unwrap().auto_feed, "ProgressRing").hydrated_queries["q1"]
            .target_value,
        Some(8000.0)
    );
    let input = ApplyUserPolicyInput {
        action_type: "goal_target".to_string(),
        related_metric_keys: vec!["health.steps.daily".to_string()],
        summary: "걸음 목표 1만 보".to_string(),
        parameters: BTreeMap::from([("targetValue".to_string(), "10000".to_string())]),
        artifact_id: None,
    };
    engine.apply_user_policy(&input).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let ring = support::only(&snapshot.auto_feed, "ProgressRing");
    assert_eq!(ring.hydrated_queries["q1"].target_value, Some(10000.0));
    assert!(
        ring.hydrated_queries["q1"]
            .summary
            .contains("목표 10000걸음")
    );
    assert_eq!(snapshot.policies[0].summary, "걸음 목표 1만 보");
    let error = engine
        .apply_user_policy(&support::policy_input("goal_target", None))
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
    let mut unknown_action = support::policy_input("goal_target", None);
    unknown_action
        .parameters
        .insert("targetValue".to_string(), "1".to_string());
    unknown_action.action_type = "snooze".to_string();
    assert_eq!(
        engine
            .apply_user_policy(&unknown_action)
            .unwrap_err()
            .code(),
        "command.invalid_args"
    );
}

#[test]
fn compile_monthly_report_lands_a_stage_4_composite_in_the_feed() {
    let mut engine = support::engine();
    support::connect_both(&mut engine);
    engine
        .simulate_growth_event("compile_monthly_report")
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    let report = snapshot
        .auto_feed
        .iter()
        .find(|h| h.artifact.id.starts_with("report-"))
        .expect("monthly report");
    assert_eq!(report.artifact.id, "report-2026-12");
    assert_eq!(report.artifact.status, "proposed");
    assert_eq!(report.artifact.title, "12월 월간 회고");
    assert_eq!(report.artifact.view.component, "TrendAgainstBaseline");
    assert_eq!(report.artifact.view.children.len(), 3);
    assert_eq!(report.artifact.queries.len(), 3);
    assert_eq!(report.hydrated_queries.len(), 3);
    assert_eq!(report.hydrated_queries["q1"].grouped_series.len(), 2);
    let children: Vec<&str> = report
        .artifact
        .view
        .children
        .iter()
        .map(|child| child.component.as_str())
        .collect();
    assert_eq!(
        children,
        ["PeriodComparisonBar", "MetricStatCard", "MetricStatCard"]
    );
    assert_eq!(report.artifact.queries[2].aggregation, "avg");
    let steps = &report.hydrated_queries["q3"];
    let mean =
        steps.time_series.iter().map(|p| p.value).sum::<f64>() / steps.time_series.len() as f64;
    assert!(
        (steps.current_value - mean).abs() < 0.011,
        "{}",
        steps.current_value
    );
    engine
        .simulate_growth_event("compileMonthlyReport")
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(
        snapshot
            .auto_feed
            .iter()
            .filter(|h| h.artifact.id == report.artifact.id)
            .count(),
        1
    );
    engine.confirm_artifact(&report.artifact.id).unwrap();
    assert_eq!(engine.snapshot().unwrap().evolution_stage, 4);
}

#[test]
fn os_widgets_mirror_compatible_pinned_artifacts() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    let ids: Vec<String> = engine
        .snapshot()
        .unwrap()
        .auto_feed
        .iter()
        .map(|h| h.artifact.id.clone())
        .collect();
    let widget_json = support::compiled_json(&engine, |value| {
        value["id"] = serde_json::json!("widget-1");
        value["target"] = serde_json::json!("os_widget");
        value["parentArtifactId"] = serde_json::json!(ids[0]);
    });
    for id in &ids {
        engine.confirm_artifact(id).unwrap();
    }
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(snapshot.pinned.len(), 3);
    assert_eq!(snapshot.os_widgets.len(), 2);
    for mirror in &snapshot.os_widgets {
        assert_eq!(mirror.artifact.target, "os_widget");
        assert_eq!(
            mirror.artifact.parent_artifact_id.as_deref(),
            Some(mirror.artifact.id.as_str())
        );
        assert!(
            snapshot
                .pinned
                .iter()
                .any(|pinned| pinned.artifact.id == mirror.artifact.id)
        );
        assert_eq!(mirror.hydrated_queries.len(), 1);
    }
    assert!(
        snapshot
            .os_widgets
            .iter()
            .all(|mirror| mirror.artifact.view.component != "PeriodComparisonBar")
    );

    let output = engine.submit_compiled_artifact(&widget_json).unwrap();
    assert!(output.accepted, "{:?}", output.errors);
    assert!(
        output
            .snapshot
            .auto_feed
            .iter()
            .any(|item| item.artifact.id == "widget-1"),
        "proposed os_widget should enter auto_feed before confirmation"
    );
    assert!(
        !output
            .snapshot
            .os_widgets
            .iter()
            .any(|item| item.artifact.id == "widget-1"),
        "unconfirmed os_widget should not enter active os_widgets"
    );
    engine.confirm_artifact("widget-1").unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(snapshot.pinned.len(), 3);
    assert_eq!(snapshot.os_widgets.len(), 3);
    assert_eq!(
        snapshot
            .os_widgets
            .iter()
            .filter(|mirror| mirror.artifact.id == "widget-1")
            .count(),
        1
    );
    let standalone = snapshot
        .os_widgets
        .iter()
        .find(|mirror| mirror.artifact.id == "widget-1")
        .unwrap();
    assert_eq!(standalone.artifact.slot_order, None);
    assert_eq!(standalone.artifact.parent_artifact_id, None);
    engine
        .dismiss_artifact(&standalone.artifact.id, false)
        .unwrap();
    let after = engine.snapshot().unwrap();
    assert_eq!(after.pinned.len(), 3);
    assert_eq!(after.os_widgets.len(), 2);
}

#[test]
fn reorder_pinned_reassigns_slot_orders_and_rejects_unknown_ids() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    let ids: Vec<String> = engine
        .snapshot()
        .unwrap()
        .auto_feed
        .iter()
        .map(|h| h.artifact.id.clone())
        .collect();
    for (index, id) in ids.iter().enumerate() {
        engine.confirm_artifact(id).unwrap();
        assert_eq!(
            engine
                .snapshot()
                .unwrap()
                .pinned
                .last()
                .unwrap()
                .artifact
                .slot_order,
            Some(index as u32)
        );
    }
    let order = |engine: &Engine| -> Vec<(String, Option<u32>)> {
        engine
            .snapshot()
            .unwrap()
            .pinned
            .iter()
            .map(|h| (h.artifact.id.clone(), h.artifact.slot_order))
            .collect()
    };
    engine
        .reorder_pinned(&[ids[2].clone(), ids[0].clone()])
        .unwrap();
    assert_eq!(
        order(&engine),
        vec![
            (ids[2].clone(), Some(0)),
            (ids[0].clone(), Some(1)),
            (ids[1].clone(), Some(2))
        ]
    );
    assert_eq!(
        engine
            .reorder_pinned(&["nope".to_string()])
            .unwrap_err()
            .code(),
        "command.invalid_args"
    );
    assert_eq!(
        engine
            .reorder_pinned(&[ids[0].clone(), ids[0].clone()])
            .unwrap_err()
            .code(),
        "command.invalid_args"
    );
    engine.dismiss_artifact(&ids[0], false).unwrap();
    assert_eq!(order(&engine).len(), 2);
    assert_eq!(
        engine.dismiss_artifact(&ids[0], false).unwrap_err().code(),
        "command.invalid_args"
    );
}

#[test]
fn daily_alert_limit_caps_unsolicited_banners_at_three() {
    let mut engine = support::engine();
    engine.connect_source("github", 0).unwrap();
    engine.connect_source("health_connect", 0).unwrap();
    let today = support::today();
    let mut samples = vec![
        support::sleep_sample(today, 3.0),
        support::steps_sample(today, 300.0),
        support::repo_sample(COMMITS, "one-core", today, 40.0),
        support::repo_sample(PRS, "one-core", today, 12.0),
    ];
    for offset in 1..14 {
        let day = today - Duration::days(offset);
        samples.push(support::sleep_sample(day, 6.5 + (offset % 3) as f64 * 0.2));
        samples.push(support::steps_sample(
            day,
            6000.0 + (offset % 4) as f64 * 100.0,
        ));
        samples.push(support::repo_sample(
            COMMITS,
            "one-core",
            day,
            5.0 + (offset % 3) as f64,
        ));
        samples.push(support::repo_sample(
            PRS,
            "one-core",
            day,
            1.0 + (offset % 2) as f64,
        ));
    }
    engine.ingest_samples(&samples, true).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let reason = &support::trigger(&snapshot, "anomaly_decay").reason;
    let alerts: Vec<&str> = snapshot
        .auto_feed
        .iter()
        .filter(|hydrated| hydrated.artifact.view.component == "ActionAlertBanner")
        .map(|hydrated| hydrated.artifact.queries[0].metric_key.as_str())
        .collect();
    assert_eq!(alerts, [COMMITS, PRS, "health.sleep.duration"], "{reason}");
    assert_eq!(snapshot.budget.sent_today, 3);
    assert_eq!(snapshot.budget.daily_limit, 3);
    assert!(reason.contains("일일 알림 한도 도달"), "{reason}");
}

#[test]
fn weekly_limit_caps_unsolicited_proposals_at_three() {
    let mut engine = support::engine();
    engine.connect_source("github", 0).unwrap();
    engine.connect_source("health_connect", 0).unwrap();
    let today = support::today();
    let mut samples = Vec::new();
    for offset in 0..14 {
        let day = today - Duration::days(offset);
        let level = (14 - offset) as f64;
        samples.push(support::sleep_sample(day, 5.0 + level * 0.1));
        samples.push(support::steps_sample(day, 3000.0 + level * 100.0));
        samples.push(support::repo_sample(COMMITS, "one-core", day, level));
        samples.push(support::repo_sample(PRS, "one-core", day, level));
    }
    engine.ingest_samples(&samples, true).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let scatters = snapshot
        .auto_feed
        .iter()
        .filter(|hydrated| hydrated.artifact.view.component == "CorrelationScatter")
        .count();
    assert_eq!(
        scatters, 3,
        "four correlated pairs exist but only three are proposed"
    );
    assert_eq!(snapshot.budget.proposed_this_week, 3);
    assert_eq!(snapshot.budget.weekly_proposal_limit, 3);
    let reason = &support::trigger(&snapshot, "cross_domain").reason;
    assert_eq!(
        reason.matches("주간 자동 제안 한도 도달").count(),
        1,
        "{reason}"
    );
}

#[test]
fn same_day_policies_follow_insertion_order_and_threshold_override_uses_current_policy() {
    let mut engine = support::engine();
    engine.connect_source("health_connect", 14).unwrap();
    let ring = engine
        .snapshot()
        .unwrap()
        .auto_feed
        .into_iter()
        .find(|h| h.artifact.view.component == "ProgressRing")
        .unwrap()
        .artifact;
    engine.confirm_artifact(&ring.id).unwrap();

    for value in ["1000", "2000", "3000"] {
        let mut input = support::policy_input("goal_target", Some(&ring.id));
        input.related_metric_keys = vec!["health.steps.daily".to_string()];
        input.parameters = BTreeMap::from([("targetValue".to_string(), value.to_string())]);
        engine.apply_user_policy(&input).unwrap();
    }
    let snapshot = engine.snapshot().unwrap();
    let hydrated = snapshot
        .pinned
        .iter()
        .find(|h| h.artifact.id == ring.id)
        .unwrap();
    assert_eq!(hydrated.hydrated_queries["q1"].target_value, Some(3000.0));

    engine.simulate_growth_event("inject_anomaly").unwrap();
    let alert_id = engine
        .snapshot()
        .unwrap()
        .auto_feed
        .into_iter()
        .find(|h| h.artifact.view.component == "ActionAlertBanner")
        .unwrap()
        .artifact
        .id;

    let mut set_five = support::policy_input("threshold_override", None);
    set_five.related_metric_keys = vec!["health.sleep.duration".to_string()];
    set_five.parameters = BTreeMap::from([("threshold".to_string(), "5.0".to_string())]);
    engine.apply_user_policy(&set_five).unwrap();

    let mut one_tap = support::policy_input("threshold_override", Some(&alert_id));
    one_tap.related_metric_keys = vec!["health.sleep.duration".to_string()];
    engine.apply_user_policy(&one_tap).unwrap();
    let latest = engine
        .snapshot()
        .unwrap()
        .policies
        .into_iter()
        .rfind(|p| p.action_type == "threshold_override")
        .unwrap();
    assert_eq!(
        latest.parameters.get("threshold").map(String::as_str),
        Some("6")
    );
}

#[test]
fn multi_hop_rollback_ancestors_cannot_be_overwritten_by_resubmission() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    let a = support::compiled_json(&engine, |v| {
        v["id"] = serde_json::json!("chain-a");
        v["title"] = serde_json::json!("Chain A");
    });
    assert!(engine.submit_compiled_artifact(&a).unwrap().accepted);
    engine.confirm_artifact("chain-a").unwrap();

    let b = support::compiled_json(&engine, |v| {
        v["id"] = serde_json::json!("chain-b");
        v["version"] = serde_json::json!(2);
        v["status"] = serde_json::json!("proposed");
        v["parentArtifactId"] = serde_json::json!("chain-a");
        v["title"] = serde_json::json!("Chain B");
    });
    assert!(engine.submit_compiled_artifact(&b).unwrap().accepted);
    engine.dismiss_artifact("chain-a", false).unwrap();
    engine.confirm_artifact("chain-b").unwrap();

    let c = support::compiled_json(&engine, |v| {
        v["id"] = serde_json::json!("chain-c");
        v["version"] = serde_json::json!(3);
        v["parentArtifactId"] = serde_json::json!("chain-b");
        v["title"] = serde_json::json!("Chain C");
    });
    assert!(engine.submit_compiled_artifact(&c).unwrap().accepted);
    engine.dismiss_artifact("chain-b", false).unwrap();
    engine.confirm_artifact("chain-c").unwrap();

    let overwrite_a = engine.submit_compiled_artifact(&a).unwrap();
    assert!(!overwrite_a.accepted, "ancestor A must be protected");
    assert!(
        overwrite_a
            .errors
            .iter()
            .any(|err| err.contains("rollback parent"))
    );
}
