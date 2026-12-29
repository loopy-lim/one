use one_core::COMMITS;
use one_core::one_package;
use one_core::types::*;

fn json<T: serde::de::DeserializeOwned>(
    package: &unikit_bridge::Package,
    name: &str,
    input: serde_json::Value,
) -> T {
    serde_json::from_value(package.invoke_json(name, input).unwrap()).unwrap()
}

fn json_snapshot(
    package: &unikit_bridge::Package,
    name: &str,
    input: serde_json::Value,
) -> AppSnapshot {
    json(package, name, input)
}

const COMMANDS: [&str; 30] = [
    "activityAction",
    "apiReading",
    "apiWidget",
    "applyUserPolicy",
    "confirmArtifact",
    "connectSource",
    "disconnectSource",
    "dismissArtifact",
    "getCompilerPayload",
    "getCompilerState",
    "getSnapshot",
    "ingestSamples",
    "initStore",
    "markFeedRead",
    "protectCredential",
    "recordCompilerRun",
    "recordSourceSync",
    "removeUserPolicy",
    "reorderPinned",
    "restoreVersion",
    "rollbackArtifact",
    "setCredential",
    "setSignalMode",
    "simulateGrowthEvent",
    "submitCompiledArtifact",
    "trialActivity",
    "updateCompilerSettings",
    "updateSourceSettings",
    "versionHistory",
    "widgetChat",
];

#[test]
fn package_exposes_the_contract_commands_and_runs_the_growth_loop_through_json() {
    let package = one_package();
    assert_eq!(package.id(), "one.core");
    let mut names = package.command_names();
    names.sort();
    assert_eq!(names, COMMANDS);

    let snapshot: AppSnapshot = package
        .invoke(
            "initStore",
            InitStoreInput {
                db_path: ":memory:".to_string(),
            },
        )
        .unwrap();
    assert_eq!(snapshot.db_path, ":memory:");
    assert!(snapshot.auto_feed.is_empty());
    assert_eq!(snapshot.sources.len(), 11);
    assert_eq!(snapshot.signal_mode, "cobalt");

    let snapshot = json_snapshot(
        &package,
        "setSignalMode",
        serde_json::json!({ "mode": "monochrome" }),
    );
    assert_eq!(snapshot.signal_mode, "monochrome");
    let error = package
        .invoke_json("setSignalMode", serde_json::json!({ "mode": "neon" }))
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");

    let snapshot = json_snapshot(
        &package,
        "connectSource",
        serde_json::json!({ "source": "github", "seedDays": 7 }),
    );
    assert_eq!(snapshot.auto_feed.len(), 3);
    assert_eq!(snapshot.signal_mode, "monochrome");
    let bar = snapshot
        .auto_feed
        .iter()
        .find(|hydrated| hydrated.artifact.view.component == "PeriodComparisonBar")
        .unwrap();
    assert!(
        snapshot
            .last_triggers
            .iter()
            .find(|trigger| trigger.kind == "capability")
            .unwrap()
            .fired
    );

    let snapshot: AppSnapshot = package
        .invoke(
            "confirmArtifact",
            ArtifactIdInput {
                artifact_id: bar.artifact.id.clone(),
            },
        )
        .unwrap();
    assert_eq!(snapshot.pinned.len(), 1);
    assert_eq!(snapshot.pinned[0].artifact.slot_order, Some(0));

    let snapshot = json_snapshot(
        &package,
        "simulateGrowthEvent",
        serde_json::json!({ "eventKind": "newRepo" }),
    );
    let series = &snapshot.pinned[0].hydrated_queries["q1"].grouped_series;
    assert!(
        series
            .iter()
            .any(|group| group.group == "one-a2ui" && group.is_new)
    );

    let payload: CompilerPayload = package.invoke("getCompilerPayload", EmptyInput {}).unwrap();
    assert!(!payload.raw_telemetry_included);
    assert_eq!(payload.connected_metrics.len(), 2);

    let state: CompilerState = json(
        &package,
        "updateCompilerSettings",
        serde_json::json!({
            "mode": "local",
            "baseUrl": "http://127.0.0.1:1234/v1/",
            "apiKey": "",
            "model": " qwen3:4b ",
            "autoGrow": true,
        }),
    );
    assert!(state.ready);
    assert!(state.settings.auto_grow);
    assert_eq!(state.settings.base_url, "http://127.0.0.1:1234/v1");
    assert_eq!(state.settings.model, "qwen3:4b");
    let state: CompilerState = json(
        &package,
        "recordCompilerRun",
        serde_json::json!({ "trigger": "auto", "outcome": "accepted", "detail": "ok" }),
    );
    assert_eq!(state.auto_runs_today, 1);
    assert_eq!(state.last_run.unwrap().outcome, "accepted");
    let state: CompilerState = package.invoke("getCompilerState", EmptyInput {}).unwrap();
    assert_eq!(state.auto_runs_today, 1);

    let output: SubmitCompiledOutput = package
        .invoke(
            "submitCompiledArtifact",
            SubmitCompiledInput {
                artifact_json: "{bad".to_string(),
            },
        )
        .unwrap();
    assert!(!output.accepted);
    assert_eq!(output.errors.len(), 1);
    assert!(
        output.errors[0].starts_with("invalid JSON"),
        "{}",
        output.errors[0]
    );

    let snapshot = json_snapshot(
        &package,
        "disconnectSource",
        serde_json::json!({ "source": "github" }),
    );
    assert!(snapshot.sources.iter().all(|metric| !metric.connected));

    let error = package
        .invoke_json(
            "confirmArtifact",
            serde_json::json!({ "artifactId": "missing" }),
        )
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
    let error = package
        .invoke_json("getSnapshot", serde_json::json!({ "extra": true }))
        .unwrap();
    let snapshot: AppSnapshot = serde_json::from_value(error).unwrap();
    assert_eq!(snapshot.pinned.len(), 1);

    let snapshot = json_snapshot(
        &package,
        "updateSourceSettings",
        serde_json::json!({
            "source": "github",
            "realData": true,
            "account": " loopy-lim ",
            "token": " ghp_test ",
            "repos": ["/One/", "one", " leftcar ", ""],
            "syncDays": 400,
            "autoSync": true,
        }),
    );
    let settings = &snapshot.source_settings[0];
    assert_eq!(settings.source, "github");
    assert!(settings.real_data);
    assert_eq!(settings.account, "loopy-lim");
    assert_eq!(settings.token, "ghp_test");
    assert_eq!(settings.repos, ["One", "leftcar"]);
    assert_eq!(settings.sync_days, 90);
    assert!(settings.auto_sync);
    assert!(settings.last_sync_at.is_none());
    assert_eq!(snapshot.source_settings.len(), 5);
    assert!(!snapshot.source_settings[1].real_data);
    let commits = snapshot
        .sources
        .iter()
        .find(|metric| metric.key == COMMITS)
        .unwrap();
    assert_eq!(commits.sample_count, 0, "seeded samples are dropped");

    let snapshot = json_snapshot(
        &package,
        "connectSource",
        serde_json::json!({ "source": "github", "seedDays": 0 }),
    );
    let commits = snapshot
        .sources
        .iter()
        .find(|metric| metric.key == COMMITS)
        .unwrap();
    assert!(commits.connected);
    assert_eq!(commits.sample_count, 0);

    let record = "github:commits:loopy-lim/one:2026-12-06";
    let snapshot = json_snapshot(
        &package,
        "ingestSamples",
        serde_json::json!({
            "samples": [{
                "id": record,
                "metricKey": COMMITS,
                "timestamp": "2026-12-06",
                "value": 3.0,
                "dimensions": { "repo": "one" },
                "sourceRecordId": record,
            }],
            "runTriggers": true,
        }),
    );
    let commits = snapshot
        .sources
        .iter()
        .find(|metric| metric.key == COMMITS)
        .unwrap();
    assert_eq!(commits.sample_count, 1);

    let snapshot = json_snapshot(
        &package,
        "recordSourceSync",
        serde_json::json!({ "source": "github", "outcome": "accepted", "detail": " 2 repos " }),
    );
    let settings = &snapshot.source_settings[0];
    assert!(settings.last_sync_at.is_some());
    assert_eq!(settings.last_sync_detail.as_deref(), Some("2 repos"));

    let error = package
        .invoke_json(
            "updateSourceSettings",
            serde_json::json!({
                "source": "github",
                "realData": true,
                "account": "  ",
                "token": "",
                "repos": [],
                "syncDays": 30,
                "autoSync": true,
            }),
        )
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
    let error = package
        .invoke_json(
            "recordSourceSync",
            serde_json::json!({ "source": "github", "outcome": "maybe", "detail": "" }),
        )
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
}
