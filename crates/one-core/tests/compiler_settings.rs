use one_core::COMMITS;
use one_core::engine::Engine;
use one_core::types::*;

mod support;

fn settings(mode: &str, base_url: &str, api_key: &str, model: &str) -> UpdateCompilerSettingsInput {
    UpdateCompilerSettingsInput {
        mode: mode.to_string(),
        base_url: base_url.to_string(),
        api_key: api_key.to_string(),
        model: model.to_string(),
        auto_grow: false,
    }
}

fn run(trigger: &str, outcome: &str, detail: &str) -> RecordCompilerRunInput {
    RecordCompilerRunInput {
        trigger: trigger.to_string(),
        outcome: outcome.to_string(),
        detail: detail.to_string(),
    }
}

fn active_stat_card(engine: &mut Engine) -> GrowthArtifact {
    engine.connect_source("github", 14).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let card = support::only(&snapshot.auto_feed, "MetricStatCard")
        .artifact
        .clone();
    engine.confirm_artifact(&card.id).unwrap();
    card
}

fn upgrade_json(parent_id: &str, mutate: impl FnOnce(&mut serde_json::Value)) -> String {
    let mut value = serde_json::json!({
        "status": "patch_pending",
        "parentArtifactId": parent_id,
        "title": "커밋 추이 (베이스라인 대비)",
        "rationale": "14일 누적으로 이동 평균 베이스라인 대비 추이를 보여줍니다.",
        "queries": [
            { "id": "q1", "metricKey": COMMITS, "aggregation": "latest", "rangeDays": 14 }
        ],
        "view": {
            "id": "trend",
            "component": "TrendAgainstBaseline",
            "props": { "title": "커밋 추이", "unit": "commits" },
            "dataBindings": {
                "primary": "$queries.q1",
                "baseline": "$queries.q1.baselineValue",
                "series": "$queries.q1.timeSeries"
            },
            "children": []
        }
    });
    mutate(&mut value);
    value.to_string()
}

#[test]
fn compiler_settings_start_empty_local_and_report_what_is_missing() {
    let mut engine = support::engine();
    let state = engine.compiler_state().unwrap();
    assert_eq!(state.settings.mode, "local");
    assert!(!state.ready);
    assert_eq!(
        state.issues,
        ["주소를 입력하세요", "모델 이름을 입력하세요"]
    );
    assert!(state.last_run.is_none());
    assert_eq!(state.auto_runs_today, 0);

    let local = engine
        .update_compiler_settings(&settings(
            "local",
            " HTTP://192.168.0.7:1234/ ",
            "",
            " qwen3:4b ",
        ))
        .unwrap();
    assert!(local.ready, "{:?}", local.issues);
    assert!(local.issues.is_empty());
    assert_eq!(local.settings.base_url, "http://192.168.0.7:1234");
    assert_eq!(local.settings.model, "qwen3:4b");
    assert!(!local.settings.auto_grow);
    assert!(local.settings.updated_at.ends_with('Z'));

    let byok = engine
        .update_compiler_settings(&settings("byok", "https://api.example.com/v1/", "", "m"))
        .unwrap();
    assert!(!byok.ready);
    assert_eq!(byok.issues, ["byok는 API 키가 필요합니다"]);
    let byok = engine
        .update_compiler_settings(&settings(
            "byok",
            "https://api.example.com/v1",
            " sk-test ",
            "m",
        ))
        .unwrap();
    assert!(byok.ready);
    assert_eq!(byok.settings.mode, "byok");
    assert_eq!(byok.settings.api_key, "sk-test");
    assert_eq!(byok.settings.base_url, "https://api.example.com/v1");

    let managed = engine
        .update_compiler_settings(&settings(
            "managed",
            "https://api.one.ll3.kr/v1",
            "",
            "one-beta",
        ))
        .unwrap();
    assert!(managed.ready, "{:?}", managed.issues);
    assert_eq!(managed.settings.mode, "managed");
    assert_eq!(managed.settings.base_url, "https://api.one.ll3.kr/v1");

    engine.connect_source("daily", 7).unwrap();
    let water = engine
        .widget_chat(WidgetChatInput {
            recipe_json: serde_json::json!({
                "title": "물 마시기",
                "metric": one_core::WATER,
                "aggregation": "latest",
                "days": 7,
                "chart": "ring",
                "goal": 2.5
            })
            .to_string(),
            parent_id: String::new(),
            apply: true,
        })
        .unwrap();
    assert_eq!(
        water
            .artifact
            .view
            .props
            .get("targetValue")
            .map(String::as_str),
        Some("2.5")
    );
    for mode in [
        "cobalt",
        "emerald",
        "coral",
        "violet",
        "amber",
        "monochrome",
    ] {
        engine.set_signal_mode(mode).unwrap();
        assert_eq!(engine.signal_mode().unwrap(), mode);
    }
}

#[test]
fn compiler_settings_reject_unknown_modes_and_unusable_addresses() {
    let mut engine = support::engine();
    let error = engine
        .update_compiler_settings(&settings("cloud", "", "", ""))
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
    for bad in [
        "192.168.0.7:1234",
        "ftp://host",
        "http://",
        "http://host with space",
    ] {
        let error = engine
            .update_compiler_settings(&settings("local", bad, "", "m"))
            .unwrap_err();
        assert_eq!(error.code(), "command.invalid_args", "{bad}");
    }
    assert!(
        engine
            .compiler_state()
            .unwrap()
            .settings
            .base_url
            .is_empty(),
        "rejected updates are not stored"
    );
}

#[test]
fn compiler_runs_are_logged_and_auto_runs_are_counted_per_engine_day() {
    let mut engine = support::engine();
    let state = engine
        .record_compiler_run(&run("manual", "accepted", " 커밋 추이 "))
        .unwrap();
    assert_eq!(state.auto_runs_today, 0);
    let last = state.last_run.unwrap();
    assert_eq!(last.detail, "커밋 추이");
    assert_eq!(last.trigger, "manual");
    assert!(last.created_at.ends_with('Z'));

    let state = engine
        .record_compiler_run(&run("auto", "failed", &"x".repeat(400)))
        .unwrap();
    assert_eq!(state.auto_runs_today, 1);
    let last = state.last_run.unwrap();
    assert_eq!(last.outcome, "failed");
    assert_eq!(last.detail.chars().count(), 301);

    for (trigger, outcome) in [("cron", "accepted"), ("auto", "maybe")] {
        let error = engine
            .record_compiler_run(&run(trigger, outcome, ""))
            .unwrap_err();
        assert_eq!(error.code(), "command.invalid_args");
    }
    engine.set_today(support::today() + chrono::Duration::days(1));
    assert_eq!(engine.compiler_state().unwrap().auto_runs_today, 0);
}

#[test]
fn compiler_settings_and_runs_survive_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("one.sqlite");
    let path = path.to_str().unwrap();
    {
        let mut engine = Engine::open(path).unwrap();
        engine
            .update_compiler_settings(&settings(
                "byok",
                "https://api.example.com/v1",
                "sk-test",
                "m",
            ))
            .unwrap();
        engine
            .record_compiler_run(&run("auto", "accepted", "ok"))
            .unwrap();
    }
    let engine = Engine::open(path).unwrap();
    let state = engine.compiler_state().unwrap();
    assert!(state.ready);
    assert_eq!(state.settings.api_key, "sk-test");
    assert_eq!(state.last_run.unwrap().detail, "ok");
    assert!(
        state.auto_runs_today <= 1,
        "the clock keeps running; the run is at most one engine day old"
    );
}

#[test]
fn compiled_upgrade_replaces_an_active_artifact_after_confirmation() {
    let mut engine = support::engine();
    let card = active_stat_card(&mut engine);
    let json = upgrade_json(&card.id, |value| {
        value["version"] = serde_json::json!(7);
    });
    let output = engine.submit_compiled_artifact(&json).unwrap();
    assert!(output.accepted, "{:?}", output.errors);
    let patch = output
        .snapshot
        .auto_feed
        .iter()
        .find(|hydrated| hydrated.artifact.parent_artifact_id.as_deref() == Some(card.id.as_str()))
        .expect("patch proposal in the inbox")
        .artifact
        .clone();
    assert_eq!(patch.status, "patch_pending");
    assert_eq!(
        patch.version,
        card.version + 1,
        "version follows the parent"
    );

    let rival = upgrade_json(&card.id, |value| {
        value["title"] = serde_json::json!("다른 업그레이드");
        value["view"]["id"] = serde_json::json!("other");
    });
    let output = engine.submit_compiled_artifact(&rival).unwrap();
    assert!(!output.accepted);
    assert!(
        output
            .errors
            .iter()
            .any(|error| error.contains("already has a pending patch")),
        "{:?}",
        output.errors
    );

    let payload = engine.get_compiler_payload().unwrap();
    assert_eq!(payload.active_artifacts[0].id, card.id);
    assert!(
        payload
            .pending_artifacts
            .iter()
            .any(|artifact| artifact.id == patch.id && artifact.status == "patch_pending")
    );

    engine.confirm_artifact(&patch.id).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let upgraded = snapshot
        .pinned
        .iter()
        .find(|hydrated| hydrated.artifact.id == patch.id)
        .unwrap();
    assert!(upgraded.can_rollback);
    assert_eq!(
        upgraded.previous_version_title.as_deref(),
        Some(card.title.as_str())
    );
    assert_eq!(
        upgraded.previous_version_component.as_deref(),
        Some("MetricStatCard")
    );
    assert!(!snapshot.pinned.iter().any(|h| h.artifact.id == card.id));

    engine.rollback_artifact(&patch.id).unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert!(snapshot.pinned.iter().any(|h| h.artifact.id == card.id));
    let payload = engine.get_compiler_payload().unwrap();
    assert!(
        payload
            .dismissed_artifacts
            .iter()
            .any(|artifact| artifact.id == patch.id)
    );
}

#[test]
fn compiled_upgrade_needs_one_active_parent() {
    let mut engine = support::engine();
    engine.connect_source("github", 14).unwrap();
    let proposed = support::only(&engine.snapshot().unwrap().auto_feed, "MetricStatCard")
        .artifact
        .id
        .clone();

    let output = engine
        .submit_compiled_artifact(&upgrade_json(&proposed, |_| {}))
        .unwrap();
    assert_rejected(&output, "is not active");

    let output = engine
        .submit_compiled_artifact(&upgrade_json("missing", |_| {}))
        .unwrap();
    assert_rejected(&output, "does not exist");

    let orphan = upgrade_json(&proposed, |value| {
        value.as_object_mut().unwrap().remove("parentArtifactId");
    });
    let output = engine.submit_compiled_artifact(&orphan).unwrap();
    assert_rejected(&output, "need parentArtifactId");

    let output = engine
        .submit_compiled_artifact(&upgrade_json(&proposed, |value| {
            value["status"] = serde_json::json!("active");
        }))
        .unwrap();
    assert_rejected(&output, "must enter as 'proposed' or 'patch_pending'");
    assert_eq!(engine.snapshot().unwrap().auto_feed.len(), 3);
}

fn assert_rejected(output: &SubmitCompiledOutput, expected: &str) {
    assert!(!output.accepted, "expected rejection mentioning {expected}");
    assert!(
        output.errors.iter().any(|error| error.contains(expected)),
        "want {expected:?}, got {:?}",
        output.errors
    );
}
