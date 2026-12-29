use serde_json::Value;

fn command<'a>(schema: &'a Value, name: &str) -> &'a Value {
    schema["commands"]
        .as_array()
        .unwrap()
        .iter()
        .find(|command| command["name"] == name)
        .unwrap_or_else(|| panic!("{name} missing from schema"))
}

#[test]
fn export_schema_writes_the_full_contract_as_valid_json() {
    let dir = tempfile::tempdir().unwrap();
    let written = one_core::write_schema(dir.path()).unwrap();
    assert_eq!(written, dir.path().join("schema.json"));
    let json = std::fs::read_to_string(&written).unwrap();
    let schema: Value = serde_json::from_str(&json).unwrap();
    assert_eq!(schema["packageId"], "one.core");
    assert_eq!(schema["schemaVersion"], 1);
    assert_eq!(schema["fieldOrder"], "declaration");
    let commands = schema["commands"].as_array().unwrap();
    assert_eq!(commands.len(), 30);
    assert_eq!(
        command(&schema, "activityAction")["inputType"],
        "ActivityActionInput"
    );
    assert_eq!(
        command(&schema, "trialActivity")["inputType"],
        "ActivityTrialInput"
    );

    let init = command(&schema, "initStore");
    assert_eq!(init["inputType"], "InitStoreInput");
    assert_eq!(init["outputType"], "AppSnapshot");
    assert_eq!(
        init["inputSchema"]["properties"]["dbPath"]["type"],
        "string"
    );
    assert_eq!(
        init["inputSchema"]["required"],
        serde_json::json!(["dbPath"])
    );
    assert_eq!(
        init["inputSchema"]["properties"]["dbPath"],
        serde_json::json!({ "type": "string" })
    );

    let connect = command(&schema, "connectSource");
    assert_eq!(
        connect["inputSchema"]["properties"]["seedDays"]["format"],
        "uint32"
    );
    assert_eq!(
        connect["inputSchema"]["properties"]["seedDays"]["minimum"],
        0.0
    );

    let get_snapshot = command(&schema, "getSnapshot");
    let snapshot = &get_snapshot["outputSchema"];
    assert_eq!(snapshot["properties"]["dbPath"]["type"], "string");
    assert_eq!(
        snapshot["properties"]["osWidgets"]["items"]["$ref"],
        "#/definitions/HydratedArtifact"
    );
    assert_eq!(snapshot["properties"]["evolutionStage"]["format"], "uint32");
    assert_eq!(
        snapshot["properties"]["budget"]["$ref"],
        "#/definitions/NotificationBudgetStatus"
    );
    assert_eq!(
        snapshot["properties"]["pinned"]["items"]["$ref"],
        "#/definitions/HydratedArtifact"
    );
    let definitions = &get_snapshot["definitions"];
    assert_eq!(
        definitions["HydratedArtifact"]["properties"]["hydratedQueries"],
        serde_json::json!({
            "type": "object",
            "additionalProperties": { "$ref": "#/definitions/HydratedQueryResult" }
        })
    );
    assert_eq!(
        definitions["HydratedArtifact"]["properties"]["canRollback"]["type"],
        "boolean"
    );
    assert_eq!(
        definitions["MetricCatalogItem"]["properties"]["firstSyncedAt"],
        serde_json::json!({ "type": ["string", "null"] })
    );
    assert!(
        !definitions["MetricCatalogItem"]["required"]
            .as_array()
            .unwrap()
            .contains(&serde_json::json!("firstSyncedAt"))
    );
    assert_eq!(
        definitions["MetricCatalogItem"]["properties"]["dimensions"]["items"]["type"],
        "string"
    );
    assert_eq!(
        definitions["A2UINode"]["properties"]["children"]["items"]["$ref"],
        "#/definitions/A2UIChildNode"
    );
    assert!(
        definitions["A2UIChildNode"]["properties"]
            .get("children")
            .is_none(),
        "no recursive nodes"
    );

    assert_eq!(
        snapshot["properties"]["sourceSettings"],
        serde_json::json!({ "type": "array", "items": { "$ref": "#/definitions/SourceSettings" } })
    );
    assert_eq!(
        snapshot["properties"]["signalMode"],
        serde_json::json!({ "type": "string" })
    );
    let source = &definitions["SourceSettings"]["properties"];
    assert_eq!(source["realData"], serde_json::json!({ "type": "boolean" }));
    assert_eq!(source["syncDays"]["format"], "uint32");
    assert_eq!(
        source["repos"],
        serde_json::json!({ "type": "array", "items": { "type": "string" } })
    );
    assert_eq!(
        source["lastSyncDetail"],
        serde_json::json!({ "type": ["string", "null"] })
    );
    let update = command(&schema, "updateSourceSettings");
    assert_eq!(update["inputType"], "UpdateSourceSettingsInput");
    assert_eq!(update["outputType"], "AppSnapshot");
    let record = command(&schema, "recordSourceSync");
    assert_eq!(record["inputType"], "RecordSourceSyncInput");
    assert_eq!(
        record["inputSchema"]["required"],
        serde_json::json!(["detail", "outcome", "source"])
    );
    let signal = command(&schema, "setSignalMode");
    assert_eq!(signal["inputType"], "SignalModeInput");
    assert_eq!(signal["outputType"], "AppSnapshot");
    assert_eq!(
        signal["inputSchema"]["required"],
        serde_json::json!(["mode"])
    );
}

#[test]
fn generated_types_render_without_unknown_fallbacks() {
    let generated = one_core::one_package().generate_typescript().unwrap();
    assert!(generated.warnings.is_empty(), "{:?}", generated.warnings);
    assert!(
        generated
            .types_ts
            .contains("export type AppSnapshot = {\n  dbPath: string;")
    );
    assert!(
        generated
            .types_ts
            .contains("hydratedQueries: Record<string, HydratedQueryResult>;")
    );
    assert!(
        generated
            .types_ts
            .contains("firstSyncedAt?: string | null;")
    );
    assert!(generated.types_ts.contains("knownDimensions: string[];"));
    assert!(
        generated
            .types_ts
            .contains("export type SubmitCompiledOutput = {")
    );
    assert!(
        generated
            .types_ts
            .contains("sourceSettings: SourceSettings[];")
    );
    assert!(generated.types_ts.contains("lastSyncAt?: string | null;"));
    let unknown_lines: Vec<&str> = generated
        .types_ts
        .lines()
        .filter(|line| line.contains("unknown"))
        .collect();
    assert_eq!(
        unknown_lines,
        ["export type EmptyInput = Record<string, unknown>;"]
    );
    assert_eq!(
        generated.contract_ts,
        format!(
            "export const GENERATED_CONTRACT_HASH = '{}';\nexport const SCHEMA_VERSION = 1;\n",
            generated.contract_hash
        )
    );
    assert_eq!(one_core::schema_json().unwrap(), generated.schema_json);
}
