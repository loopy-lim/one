use one_core::COMMITS;
use one_core::engine::Engine;
use one_core::types::WidgetChatInput;

mod support;

fn chat(engine: &mut Engine, icon: &str) -> Result<one_core::types::HydratedArtifact, String> {
    engine
        .widget_chat(WidgetChatInput {
        recipe_json: serde_json::json!({
            "title": "커밋",
            "metric": COMMITS,
            "aggregation": "latest",
            "days": 7,
            "chart": "stat",
            "canvas": {
                "background": "#101B19",
                "layers": [
                    { "kind": "value", "x": 20, "y": 20, "w": 120, "h": 60, "color": "#FFFFFF", "bold": true },
                    { "kind": "image", "x": 260, "y": 20, "w": 32, "h": 32, "color": "#7CE3A8", "icon": icon }
                ]
            }
        })
        .to_string(),
        parent_id: String::new(),
        apply: false,
    })
        .map_err(|error| error.to_string())
}

#[test]
fn canvas_image_layers_accept_built_in_icons_only() {
    let mut engine = support::engine();
    engine.connect_source("github", 0).unwrap();
    let preview = chat(&mut engine, "flame").unwrap();
    let canvas = preview.artifact.view.props.get("canvas").unwrap();
    assert!(canvas.contains("\"kind\":\"image\""));
    assert!(canvas.contains("\"icon\":\"flame\""));
    let error = chat(&mut engine, "not-an-icon").unwrap_err();
    assert!(error.to_string().contains("디자인 요소"));
}
