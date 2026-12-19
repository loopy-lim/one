use one_core::COMMITS;
use one_core::engine::Engine;
use one_core::types::*;

mod support;

fn day() -> chrono::NaiveDate {
    chrono::NaiveDate::from_ymd_opt(2026, 12, 5).unwrap()
}

const RECORD: &str = "github:commits:loopy-lim/one:2026-12-05";

fn settings(
    source: &str,
    real_data: bool,
    account: &str,
    repos: &[&str],
) -> UpdateSourceSettingsInput {
    UpdateSourceSettingsInput {
        source: source.to_string(),
        real_data,
        account: account.to_string(),
        token: String::new(),
        repos: repos.iter().map(|repo| repo.to_string()).collect(),
        sync_days: 30,
        auto_sync: true,
    }
}

fn commits(snapshot: &AppSnapshot) -> &MetricCatalogItem {
    support::metric(snapshot, COMMITS)
}

#[test]
fn source_settings_start_in_sample_mode_with_a_thirty_day_window() {
    let mut engine = support::engine();
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(snapshot.source_settings.len(), 5);
    for (index, source) in ["github", "health_connect", "healthkit", "usage", "daily"]
        .iter()
        .enumerate()
    {
        let settings = &snapshot.source_settings[index];
        assert_eq!(settings.source, *source);
        assert!(!settings.real_data);
        assert_eq!(settings.sync_days, 30);
        assert!(settings.auto_sync);
        assert!(settings.account.is_empty());
        assert!(settings.token.is_empty());
        assert!(settings.repos.is_empty());
        assert!(settings.last_sync_at.is_none());
    }
    let error = engine
        .update_source_settings(&settings("github", true, "   ", &[]))
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
    let error = engine
        .update_source_settings(&settings("printer", true, "", &[]))
        .unwrap_err();
    assert_eq!(error.code(), "command.invalid_args");
    let device = engine
        .update_source_settings(&settings("health_connect", true, "", &[]))
        .unwrap();
    assert!(device.real_data);
}

#[test]
fn real_and_sample_data_never_mix_for_one_source() {
    let mut engine = support::engine();
    engine.connect_source("github", 7).unwrap();
    assert_eq!(commits(&engine.snapshot().unwrap()).sample_count, 14);
    engine.connect_source("health_connect", 7).unwrap();

    engine
        .update_source_settings(&settings("github", true, "loopy-lim", &["one"]))
        .unwrap();
    let snapshot = engine.snapshot().unwrap();
    assert_eq!(
        commits(&snapshot).sample_count,
        0,
        "seeded commits are dropped"
    );
    assert_eq!(
        support::metric(&snapshot, "health.steps.daily").sample_count,
        14
    );

    engine
        .ingest_samples(
            &[support::sample(COMMITS, RECORD, day(), 2.0, Some(RECORD))],
            false,
        )
        .unwrap();
    assert_eq!(commits(&engine.snapshot().unwrap()).sample_count, 1);

    engine
        .update_source_settings(&settings("github", true, "loopy-lim", &["one", "One"]))
        .unwrap();
    assert_eq!(
        commits(&engine.snapshot().unwrap()).sample_count,
        1,
        "staying on real data keeps the synced samples"
    );

    engine.connect_source("github", 3).unwrap();
    assert_eq!(
        commits(&engine.snapshot().unwrap()).sample_count,
        6,
        "sample mode drops the real samples and reseeds"
    );
}

#[test]
fn sync_results_are_recorded_on_the_source_and_survive_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("one.sqlite");
    let path = path.to_str().unwrap();
    {
        let mut engine = Engine::open(path).unwrap();
        engine
            .update_source_settings(&settings("github", true, "loopy-lim", &["one"]))
            .unwrap();
        let recorded = engine
            .record_source_sync(&RecordSourceSyncInput {
                source: "github".to_string(),
                outcome: "failed".to_string(),
                detail: "x".repeat(400),
            })
            .unwrap();
        assert_eq!(
            recorded
                .last_sync_detail
                .as_deref()
                .unwrap()
                .chars()
                .count(),
            301
        );
        engine
            .update_source_settings(&settings("health_connect", true, "", &[]))
            .unwrap();
    }
    let mut engine = Engine::open(path).unwrap();
    let snapshot = engine.snapshot().unwrap();
    let github = &snapshot.source_settings[0];
    assert!(github.real_data);
    assert_eq!(github.account, "loopy-lim");
    assert_eq!(github.repos, ["one"]);
    assert!(github.last_sync_at.is_some());
    assert_eq!(
        github
            .last_sync_detail
            .as_ref()
            .map(|detail| detail.chars().count()),
        Some(301)
    );
    assert!(snapshot.source_settings[1].real_data);
    assert!(!snapshot.source_settings[2].real_data);

    let cleared = engine
        .update_source_settings(&UpdateSourceSettingsInput {
            real_data: false,
            ..settings("github", false, "", &[])
        })
        .unwrap();
    assert!(!cleared.real_data);
    assert!(cleared.last_sync_at.is_none());
    assert!(cleared.token.is_empty());
    assert_eq!(cleared.sync_days, 30);
}
