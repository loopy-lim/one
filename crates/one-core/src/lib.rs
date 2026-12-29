mod activity;
mod api;
mod compiler;
mod compiler_settings;
mod domain;
pub mod engine;
mod hash;
mod runtime;
mod seeds;
mod source_settings;
mod stats;
mod store;
mod templates;
mod triggers;
pub mod types;
mod ui_settings;

use std::path::PathBuf;
use std::sync::{Mutex, MutexGuard, OnceLock};

use unikit_bridge::ffi::FfiFormat;
use unikit_bridge::prelude::*;

pub use crate::domain::{COFFEE, COMMITS, FOCUS, HABIT, PRS, READING, SLEEP, STEPS, WATER};
use crate::engine::Engine;
use crate::types::{
    ActivityActionInput, ActivityTrialInput, ApiReadingInput, ApiWidgetInput, AppSnapshot,
    ApplyUserPolicyInput, ArtifactIdInput, CompilerPayload, CompilerState, ConnectSourceInput,
    DisconnectSourceInput, DismissArtifactInput, EmptyInput, IngestSamplesInput, InitStoreInput,
    MarkFeedReadInput, ProtectCredentialInput, RecordCompilerRunInput, RecordSourceSyncInput,
    RemoveUserPolicyInput, ReorderPinnedInput, RestoreVersionInput, SetCredentialInput,
    SignalModeInput, SimulateGrowthEventInput, SubmitCompiledInput, SubmitCompiledOutput,
    UpdateCompilerSettingsInput, UpdateSourceSettingsInput, VersionHistory, WidgetChatInput,
    WidgetChatOutput,
};

enum EngineSlot {
    Ready(Engine),
    Failed(String),
}

static ENGINE: OnceLock<Mutex<EngineSlot>> = OnceLock::new();

fn with_engine<T>(run: impl FnOnce(&mut Engine) -> Result<T>) -> Result<T> {
    let mutex = ENGINE.get_or_init(|| {
        Mutex::new(match Engine::open_memory() {
            Ok(engine) => EngineSlot::Ready(engine),
            Err(error) => EngineSlot::Failed(error.to_string()),
        })
    });
    let mut guard = lock(mutex)?;
    match &mut *guard {
        EngineSlot::Ready(engine) => run(engine),
        EngineSlot::Failed(message) => Err(UnikitError::custom(
            "one.engine_unavailable",
            message.clone(),
        )),
    }
}

fn lock(mutex: &'static Mutex<EngineSlot>) -> Result<MutexGuard<'static, EngineSlot>> {
    mutex
        .lock()
        .map_err(|_| UnikitError::custom("one.engine_poisoned", "engine lock poisoned"))
}

#[command]
pub fn init_store(input: InitStoreInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.init_store(&input.db_path)?;
        engine.snapshot()
    })
}

#[command]
pub fn get_snapshot(_: EmptyInput) -> Result<AppSnapshot> {
    with_engine(|engine| engine.snapshot())
}

#[command]
pub fn connect_source(input: ConnectSourceInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.connect_source(&input.source, input.seed_days)?;
        engine.snapshot()
    })
}

#[command]
pub fn disconnect_source(input: DisconnectSourceInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.disconnect_source(&input.source)?;
        engine.snapshot()
    })
}

#[command]
pub fn ingest_samples(input: IngestSamplesInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.ingest_samples(&input.samples, input.run_triggers)?;
        engine.snapshot()
    })
}

#[command]
pub fn simulate_growth_event(input: SimulateGrowthEventInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.simulate_growth_event(&input.event_kind)?;
        engine.snapshot()
    })
}

#[command]
pub fn confirm_artifact(input: ArtifactIdInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.confirm_artifact(&input.artifact_id)?;
        engine.snapshot()
    })
}

#[command]
pub fn version_history(input: ArtifactIdInput) -> Result<VersionHistory> {
    with_engine(|engine| engine.version_history(&input.artifact_id))
}

#[command]
pub fn restore_version(input: RestoreVersionInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.restore_version(&input.artifact_id, &input.version_id)?;
        engine.snapshot()
    })
}

#[command]
pub fn rollback_artifact(input: ArtifactIdInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.rollback_artifact(&input.artifact_id)?;
        engine.snapshot()
    })
}

#[command]
pub fn dismiss_artifact(input: DismissArtifactInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.dismiss_artifact(&input.artifact_id, input.reject_pattern)?;
        engine.snapshot()
    })
}

#[command]
pub fn reorder_pinned(input: ReorderPinnedInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.reorder_pinned(&input.ordered_ids)?;
        engine.snapshot()
    })
}

#[command]
pub fn apply_user_policy(input: ApplyUserPolicyInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.apply_user_policy(&input)?;
        engine.snapshot()
    })
}

#[command]
pub fn remove_user_policy(input: RemoveUserPolicyInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.remove_user_policy(&input.policy_id)?;
        engine.snapshot()
    })
}

#[command]
pub fn get_compiler_payload(_: EmptyInput) -> Result<CompilerPayload> {
    with_engine(|engine| engine.get_compiler_payload())
}

#[command]
pub fn api_widget(input: ApiWidgetInput) -> Result<WidgetChatOutput> {
    with_engine(|engine| {
        engine
            .api_widget(input)
            .map(|item| WidgetChatOutput { item })
    })
}

#[command]
pub fn api_reading(input: ApiReadingInput) -> Result<AppSnapshot> {
    with_engine(|engine| engine.api_reading(input))
}

#[command]
pub fn activity_action(input: ActivityActionInput) -> Result<AppSnapshot> {
    with_engine(|engine| engine.activity_action(input))
}

#[command]
pub fn trial_activity(input: ActivityTrialInput) -> Result<WidgetChatOutput> {
    with_engine(|engine| {
        engine
            .trial_activity(input)
            .map(|item| WidgetChatOutput { item })
    })
}

#[command]
pub fn widget_chat(input: WidgetChatInput) -> Result<WidgetChatOutput> {
    with_engine(|engine| {
        engine
            .widget_chat(input)
            .map(|item| WidgetChatOutput { item })
    })
}

#[command]
pub fn submit_compiled_artifact(input: SubmitCompiledInput) -> Result<SubmitCompiledOutput> {
    with_engine(|engine| engine.submit_compiled_artifact(&input.artifact_json))
}

#[command]
pub fn get_compiler_state(_: EmptyInput) -> Result<CompilerState> {
    with_engine(|engine| engine.compiler_state())
}

#[command]
pub fn update_compiler_settings(input: UpdateCompilerSettingsInput) -> Result<CompilerState> {
    with_engine(|engine| engine.update_compiler_settings(&input))
}

#[command]
pub fn record_compiler_run(input: RecordCompilerRunInput) -> Result<CompilerState> {
    with_engine(|engine| engine.record_compiler_run(&input))
}

#[command]
pub fn update_source_settings(input: UpdateSourceSettingsInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.update_source_settings(&input)?;
        engine.snapshot()
    })
}

#[command]
pub fn record_source_sync(input: RecordSourceSyncInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.record_source_sync(&input)?;
        engine.snapshot()
    })
}

#[command]
pub fn set_credential(input: SetCredentialInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.store.set_credential(&input)?;
        engine.snapshot()
    })
}

#[command]
pub fn protect_credential(input: ProtectCredentialInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.store.protect_credential(&input)?;
        engine.snapshot()
    })
}

#[command]
pub fn mark_feed_read(input: MarkFeedReadInput) -> Result<AppSnapshot> {
    with_engine(|engine| engine.mark_feed_read(&input.keys))
}

#[command]
pub fn set_signal_mode(input: SignalModeInput) -> Result<AppSnapshot> {
    with_engine(|engine| {
        engine.set_signal_mode(&input.mode)?;
        engine.snapshot()
    })
}

static PACKAGE: OnceLock<Package> = OnceLock::new();

pub fn one_package() -> Package {
    PACKAGE
        .get_or_init(|| {
            let package = register!(
                Package::builder("one.core"),
                init_store,
                get_snapshot,
                connect_source,
                disconnect_source,
                ingest_samples,
                simulate_growth_event,
                confirm_artifact,
                rollback_artifact,
                dismiss_artifact,
                reorder_pinned,
                apply_user_policy,
                remove_user_policy,
                get_compiler_payload,
                submit_compiled_artifact,
                api_widget,
                api_reading,
                widget_chat,
                activity_action,
                trial_activity,
                version_history,
                restore_version,
                get_compiler_state,
                update_compiler_settings,
                record_compiler_run,
                update_source_settings,
                record_source_sync,
                set_credential,
                protect_credential,
                mark_feed_read,
                set_signal_mode
            )
            .build();
            package.register_ffi_with_default(FfiFormat::Json);
            package
        })
        .clone()
}

unikit_bridge::native_entry!(one_package);

pub fn schema_json() -> Result<String> {
    Ok(one_package().generate_typescript()?.schema_json)
}

pub fn write_schema(default_dir: impl AsRef<std::path::Path>) -> Result<PathBuf> {
    let generated = one_package().generate_typescript()?;
    generated.write_schema_to_dir(&default_dir)?;
    let dir = match std::env::var_os("UNIKIT_SCHEMA_OUT") {
        Some(dir) if !dir.is_empty() => PathBuf::from(dir),
        _ => default_dir.as_ref().to_path_buf(),
    };
    Ok(dir.join("schema.json"))
}
