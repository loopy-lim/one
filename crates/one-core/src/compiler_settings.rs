use unikit_bridge::Result;

use crate::domain::{COMPILER_MODES, COMPILER_RUN_OUTCOMES, COMPILER_RUN_TRIGGERS};
use crate::engine::{Engine, invalid};
use crate::types::{
    CompilerRun, CompilerSettings, CompilerState, RecordCompilerRunInput,
    UpdateCompilerSettingsInput,
};

pub(crate) const MODE_MANAGED: &str = "managed";
pub(crate) const MODE_LOCAL: &str = "local";
pub(crate) const MODE_BYOK: &str = "byok";
pub(crate) const TRIGGER_AUTO: &str = "auto";

const DETAIL_MAX_CHARS: usize = 300;
const SCHEMES: [&str; 2] = ["https://", "http://"];

impl Engine {
    pub fn compiler_state(&self) -> Result<CompilerState> {
        let settings = self
            .store
            .compiler_settings()?
            .unwrap_or_else(default_settings);
        let issues = settings_issues(&settings);
        Ok(CompilerState {
            ready: issues.is_empty(),
            issues,
            last_run: self.store.last_compiler_run()?,
            auto_runs_today: self.store.count_compiler_runs(TRIGGER_AUTO, self.today())?,
            settings,
        })
    }

    pub fn update_compiler_settings(
        &mut self,
        input: &UpdateCompilerSettingsInput,
    ) -> Result<CompilerState> {
        if !COMPILER_MODES.contains(&input.mode.as_str()) {
            return Err(invalid(format!(
                "unknown compiler mode '{}' (expected one of {})",
                input.mode,
                COMPILER_MODES.join(", ")
            )));
        }
        let base_url = normalize_base_url(&input.base_url);
        if let Some(reason) = base_url_issue(&base_url) {
            return Err(invalid(reason));
        }
        self.store.save_compiler_settings(&CompilerSettings {
            mode: input.mode.clone(),
            base_url,
            api_key: input.api_key.trim().to_string(),
            model: input.model.trim().to_string(),
            auto_grow: input.auto_grow,
            updated_at: now(),
        })?;
        self.compiler_state()
    }

    pub fn record_compiler_run(&mut self, input: &RecordCompilerRunInput) -> Result<CompilerState> {
        if !COMPILER_RUN_TRIGGERS.contains(&input.trigger.as_str()) {
            return Err(invalid(format!(
                "unknown compiler run trigger '{}' (expected one of {})",
                input.trigger,
                COMPILER_RUN_TRIGGERS.join(", ")
            )));
        }
        if !COMPILER_RUN_OUTCOMES.contains(&input.outcome.as_str()) {
            return Err(invalid(format!(
                "unknown compiler run outcome '{}' (expected one of {})",
                input.outcome,
                COMPILER_RUN_OUTCOMES.join(", ")
            )));
        }
        self.store.add_compiler_run(
            &CompilerRun {
                trigger: input.trigger.clone(),
                outcome: input.outcome.clone(),
                detail: truncate(&input.detail),
                created_at: now(),
            },
            self.today(),
        )?;
        self.compiler_state()
    }
}

fn default_settings() -> CompilerSettings {
    CompilerSettings {
        mode: MODE_LOCAL.to_string(),
        base_url: String::new(),
        api_key: String::new(),
        model: String::new(),
        auto_grow: false,
        updated_at: String::new(),
    }
}

fn now() -> String {
    chrono::Utc::now().format("%Y-%m-%dT%H:%M:%SZ").to_string()
}

pub(crate) fn normalize_base_url(input: &str) -> String {
    let trimmed = input.trim().trim_end_matches('/');
    for scheme in SCHEMES {
        if trimmed
            .get(..scheme.len())
            .is_some_and(|head| head.eq_ignore_ascii_case(scheme))
        {
            return format!("{scheme}{}", &trimmed[scheme.len()..]);
        }
    }
    trimmed.to_string()
}

fn base_url_issue(url: &str) -> Option<String> {
    if url.is_empty() {
        return None;
    }
    let Some(rest) = SCHEMES.iter().find_map(|scheme| url.strip_prefix(scheme)) else {
        return Some("주소는 http:// 또는 https://로 시작해야 합니다".to_string());
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or_default();
    if authority.is_empty() {
        return Some("주소에 호스트 이름이나 IP를 포함해야 합니다".to_string());
    }
    if url.chars().any(char::is_whitespace) {
        return Some("주소에 공백을 쓸 수 없습니다".to_string());
    }
    None
}

pub(crate) fn settings_issues(settings: &CompilerSettings) -> Vec<String> {
    let mut issues = Vec::new();
    if settings.base_url.is_empty() {
        issues.push("주소를 입력하세요".to_string());
    } else if let Some(reason) = base_url_issue(&settings.base_url) {
        issues.push(reason);
    }
    if settings.model.is_empty() {
        issues.push("모델 이름을 입력하세요".to_string());
    }
    if settings.mode == MODE_BYOK && settings.api_key.is_empty() {
        issues.push("byok는 API 키가 필요합니다".to_string());
    }
    if settings.mode == MODE_MANAGED
        && !settings.base_url.is_empty()
        && !settings.base_url.starts_with("https://")
        && !settings.base_url.starts_with("http://127.0.0.1")
        && !settings.base_url.starts_with("http://localhost")
    {
        issues.push("베타 AI 서버 주소는 https://로 시작해야 합니다".to_string());
    }
    issues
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
