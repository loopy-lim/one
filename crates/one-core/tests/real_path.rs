use one_core::one_package;
use one_core::types::*;

fn json_snapshot(
    package: &unikit_bridge::Package,
    name: &str,
    input: serde_json::Value,
) -> AppSnapshot {
    serde_json::from_value(package.invoke_json(name, input).unwrap()).unwrap()
}

const COMMANDS: [&str; 14] = [
    "applyUserPolicy",
    "confirmArtifact",
    "connectSource",
    "disconnectSource",
    "dismissArtifact",
    "getCompilerPayload",
    "getSnapshot",
    "ingestSamples",
    "initStore",
    "removeUserPolicy",
    "reorderPinned",
    "rollbackArtifact",
    "simulateGrowthEvent",
    "submitCompiledArtifact",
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
    assert_eq!(snapshot.sources.len(), 4);

    let snapshot = json_snapshot(
        &package,
        "connectSource",
        serde_json::json!({ "source": "github", "seedDays": 7 }),
    );
    assert_eq!(snapshot.auto_feed.len(), 3);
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
}
