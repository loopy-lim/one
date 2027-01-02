use unikit_bridge::Result;

use crate::domain::Source;
use crate::engine::{Engine, invalid, parse_source};
use crate::types::{RecordSourceSyncInput, SourceSettings, UpdateSourceSettingsInput};

pub(crate) const DEFAULT_SYNC_DAYS: u32 = 30;
pub(crate) const MAX_SYNC_DAYS: u32 = 90;
pub(crate) const MAX_REPOS: usize = 12;
const SYNC_OUTCOMES: [&str; 2] = ["accepted", "failed"];
const DETAIL_MAX_CHARS: usize = 300;

impl Engine {
    pub fn update_source_settings(
        &mut self,
        input: &UpdateSourceSettingsInput,
    ) -> Result<SourceSettings> {
        let source = parse_source(&input.source)?;
        let account = input.account.trim().to_string();
        if input.real_data && source == Source::Github && account.is_empty() {
            return Err(invalid(
                "GitHub 실제 연결에는 사용자명 또는 조직 이름이 필요합니다",
            ));
        }
        let mut repos: Vec<String> = Vec::new();
        for repo in &input.repos {
            let repo = repo.trim().trim_matches('/');
            if repo.is_empty()
                || repos
                    .iter()
                    .any(|known| known.as_str().eq_ignore_ascii_case(repo))
            {
                continue;
            }
            repos.push(repo.to_string());
        }
        if repos.len() > MAX_REPOS {
            return Err(invalid(format!(
                "저장소는 최대 {MAX_REPOS}개까지 추적합니다"
            )));
        }
        let before = self.source_settings(source)?;
        let changed_usage_key = source == Source::Usage && before.token != input.token.trim();
        let changed_github = source == Source::Github
            && (before.account != account
                || before.repos != repos
                || before.token != input.token.trim());
        let keeps_sync_history =
            !changed_usage_key && !changed_github && (input.real_data || !before.real_data);
        let settings = SourceSettings {
            source: source.as_str().to_string(),
            real_data: input.real_data,
            account,
            token: input.token.trim().to_string(),
            repos,
            sync_days: input.sync_days.clamp(1, MAX_SYNC_DAYS),
            auto_sync: input.auto_sync,
            updated_at: now(),
            last_sync_at: before.last_sync_at.filter(|_| keeps_sync_history),
            last_sync_detail: before.last_sync_detail.filter(|_| keeps_sync_history),
            last_sync_outcome: before.last_sync_outcome.filter(|_| keeps_sync_history),
        };
        self.store.save_source_settings(&settings)?;
        if changed_usage_key {
            self.store.delete_samples(source.metric_keys(), false)?;
        }
        if settings.real_data && !before.real_data {
            self.store.delete_samples(source.metric_keys(), true)?;
        }
        Ok(settings)
    }

    pub fn record_source_sync(&mut self, input: &RecordSourceSyncInput) -> Result<SourceSettings> {
        let source = parse_source(&input.source)?;
        if !SYNC_OUTCOMES.contains(&input.outcome.as_str()) {
            return Err(invalid(format!(
                "unknown source sync outcome '{}' (expected one of {})",
                input.outcome,
                SYNC_OUTCOMES.join(", ")
            )));
        }
        let mut settings = self.source_settings(source)?;
        settings.last_sync_at = Some(now());
        settings.last_sync_detail = Some(truncate(&input.detail));
        settings.last_sync_outcome = Some(input.outcome.clone());
        self.store.save_source_settings(&settings)?;
        Ok(settings)
    }

    pub(crate) fn source_settings(&self, source: Source) -> Result<SourceSettings> {
        Ok(self
            .store
            .source_settings(source.as_str())?
            .unwrap_or_else(|| default_settings(source.as_str())))
    }

    pub(crate) fn all_source_settings(&self) -> Result<Vec<SourceSettings>> {
        [
            Source::Github,
            Source::HealthConnect,
            Source::HealthKit,
            Source::Usage,
            Source::Daily,
        ]
        .into_iter()
        .map(|source| self.source_settings(source))
        .collect()
    }
}

fn default_settings(source: &str) -> SourceSettings {
    SourceSettings {
        source: source.to_string(),
        real_data: false,
        account: String::new(),
        token: String::new(),
        repos: Vec::new(),
        sync_days: DEFAULT_SYNC_DAYS,
        auto_sync: true,
        updated_at: String::new(),
        last_sync_at: None,
        last_sync_detail: None,
        last_sync_outcome: None,
    }
}

fn now() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

fn truncate(text: &str) -> String {
    let trimmed = text.trim();
    if trimmed.chars().count() <= DETAIL_MAX_CHARS {
        return trimmed.to_string();
    }
    let mut cut: String = trimmed.chars().take(DETAIL_MAX_CHARS).collect();
    cut.push('…');
    cut
}
