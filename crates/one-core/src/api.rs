use crate::engine::{Engine, invalid};
use crate::hash::stable_id;
use crate::types::{
    ApiConnection, ApiReadingInput, ApiWidgetInput, AppSnapshot, HydratedArtifact,
    NormalizedMetricSample, WidgetChatInput,
};
use chrono::Utc;
use serde::Deserialize;
use std::collections::BTreeMap;
use unikit_bridge::Result;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Plan {
    name: String,
    unit: String,
    base_url: String,
    path: String,
    auth: String,
    binding: Option<String>,
    field: String,
    reduce: String,
    scale: f64,
    offset: f64,
    interval_minutes: u32,
    headers: BTreeMap<String, String>,
    pagination: Option<Pagination>,
    oauth: Option<OAuth>,
    #[serde(default)]
    combine: Vec<Operand>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Operand {
    op: String,
    source: Plan,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Pagination {
    param: String,
    next: String,
    max_pages: u32,
    start: Option<u32>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct OAuth {
    issuer: Option<String>,
    device_origin: Option<String>,
    token_origin: Option<String>,
    verification_origin: Option<String>,
    device_path: Option<String>,
    authorization_path: Option<String>,
    authorization_origin: Option<String>,
    token_path: String,
    scope: String,
}

fn public_origin(value: &str) -> bool {
    let Some(host) = value.strip_prefix("https://") else {
        return false;
    };
    let Some((_, tld)) = host.rsplit_once('.') else {
        return false;
    };
    host.len() <= 253
        && (2..=63).contains(&tld.len())
        && tld.bytes().all(|c| c.is_ascii_lowercase())
        && !matches!(
            tld,
            "localhost" | "internal" | "local" | "lan" | "home" | "onion" | "arpa"
        )
        && host.split('.').all(|label| {
            (1..=63).contains(&label.len())
                && !label.starts_with('-')
                && !label.ends_with('-')
                && label
                    .bytes()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-')
        })
}

impl OAuth {
    fn valid(&self, base_url: &str) -> bool {
        let Some(host) = base_url
            .strip_prefix("https://")
            .and_then(|s| s.split('/').next())
        else {
            return false;
        };
        let api = format!("https://{host}");
        let (start, path) = match (&self.device_path, &self.authorization_path) {
            (Some(path), None) if self.authorization_origin.is_none() => {
                (self.device_origin.as_deref().unwrap_or(&api), path)
            }
            (None, Some(path))
                if self.device_origin.is_none() && self.verification_origin.is_none() =>
            {
                (self.authorization_origin.as_deref().unwrap_or(&api), path)
            }
            _ => return false,
        };
        let token = self.token_origin.as_deref().unwrap_or(start);
        let verification = self.verification_origin.as_deref().unwrap_or(start);
        if self.issuer.as_ref().is_some_and(|issuer| {
            issuer != start
                && !issuer.strip_prefix(start).is_some_and(|rest| {
                    rest.starts_with('/')
                        && !rest.starts_with("//")
                        && !rest.contains("..")
                        && rest
                            .bytes()
                            .all(|c| c.is_ascii_alphanumeric() || b"/_-.~".contains(&c))
                })
        }) {
            return false;
        }
        [&api, start, token, verification]
            .into_iter()
            .all(public_origin)
            && (start != token || path != &self.token_path)
            && [path, &self.token_path].into_iter().all(|path| {
                (2..=242).contains(&path.len())
                    && path.starts_with('/')
                    && !path.starts_with("//")
                    && !path.contains("..")
                    && path
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"/_-.~".contains(&c))
            })
            && (1..=256).contains(&self.scope.len())
    }
}

impl Plan {
    fn parse(raw: &str) -> Result<Self> {
        let plan: Self =
            serde_json::from_str(raw).map_err(|_| invalid("API 연결 형식을 확인하세요"))?;
        if raw.len() > 16384
            || plan.combine.len() > 3
            || plan.combine.iter().any(|step| {
                !matches!(step.op.as_str(), "add" | "subtract" | "multiply" | "divide")
                    || step.source.is_quota()
                    || !step.source.combine.is_empty()
                    || step.source.interval_minutes != 0
            })
        {
            return Err(invalid("지원하지 않는 API 조합입니다"));
        }
        for source in plan.sources() {
            source.validate()?;
        }
        Ok(plan)
    }

    fn sources(&self) -> impl Iterator<Item = &Self> {
        std::iter::once(self).chain(self.combine.iter().map(|step| &step.source))
    }

    fn bundled(&self) -> bool {
        matches!(self.auth.as_str(), "oauth" | "relay") || !self.combine.is_empty()
    }

    fn check_inputs(&self, raw: &str) -> Result<()> {
        let values: Vec<String> =
            serde_json::from_str(raw).map_err(|_| invalid("인증 목록을 확인하세요"))?;
        if !self.bundled()
            || values.len() != self.sources().count()
            || self.sources().zip(values).any(|(plan, value)| {
                if plan.auth == "none" {
                    !value.is_empty()
                } else {
                    !value.starts_with("one:sealed:v1:") || !(52..=32768).contains(&value.len())
                }
            })
        {
            return Err(invalid("각 연결의 암호화된 인증이 필요합니다"));
        }
        Ok(())
    }

    fn is_quota(&self) -> bool {
        matches!(self.auth.as_str(), "codex" | "google" | "relay")
    }

    fn valid_auth(&self) -> bool {
        if !self.is_quota() {
            return self.binding.is_none()
                && matches!(
                    self.auth.as_str(),
                    "none" | "bearer" | "x-api-key" | "oauth"
                );
        }
        let valid_source = match self.auth.as_str() {
            "google" => {
                let mut parts = self.field.split(':');
                let valid_part = |part: &str| {
                    (1..=96).contains(&part.len())
                        && part.as_bytes()[0].is_ascii_alphanumeric()
                        && part
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"._-".contains(&b))
                };
                self.binding.as_ref().is_some_and(|id| {
                    id.len() == 43
                        && id
                            .bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
                }) && self.base_url == "https://cloudcode-pa.googleapis.com"
                    && self.path == "/v1internal:retrieveUserQuota"
                    && parts.next().is_some_and(valid_part)
                    && parts.next().is_none_or(valid_part)
                    && parts.next().is_none()
            }
            "relay" => {
                self.binding.is_none()
                    && public_origin(&self.base_url)
                    && self.path == "/v1/claude/quota"
                    && matches!(self.field.as_str(), "five_hour" | "seven_day")
            }
            _ => {
                self.binding.as_ref().is_some_and(|id| {
                    id.len() == 36 && id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-')
                }) && self.base_url == "https://chatgpt.com/backend-api"
                    && self.path == "/wham/usage"
                    && matches!(self.field.as_str(), "fiveHour.used" | "weekly.used")
            }
        };
        let conversion = if self.auth == "google" {
            (100.0, 0.0)
        } else {
            (-1.0, 100.0)
        };
        valid_source
            && self.unit == "%"
            && self.reduce == "single"
            && (self.scale, self.offset) == conversion
            && self.interval_minutes == 120
            && self.headers.is_empty()
            && self.pagination.is_none()
            && self.combine.is_empty()
    }

    fn validate(&self) -> Result<()> {
        let plan = self;
        if plan.name.trim().is_empty()
            || plan.name.chars().count() > 40
            || plan.unit.chars().count() > 16
            || !plan.base_url.starts_with("https://")
            || plan.base_url.contains(['@', '?', '#', '\\'])
            || !plan.path.starts_with('/')
            || plan.path.starts_with("//")
            || plan.path.contains(['#', '\\'])
            || !plan.valid_auth()
            || (plan.auth == "oauth") != plan.oauth.is_some()
            || plan
                .oauth
                .as_ref()
                .is_some_and(|o| !o.valid(&plan.base_url))
            || plan.pagination.as_ref().is_some_and(|p| {
                p.param.is_empty()
                    || p.next.is_empty()
                    || !(2..=10).contains(&p.max_pages)
                    || p.start.is_some_and(|n| n > 1)
            })
            || !matches!(
                plan.reduce.as_str(),
                "single" | "sum" | "avg" | "max" | "min"
            )
            || !matches!(plan.interval_minutes, 0 | 120 | 360 | 1440)
            || plan.field.is_empty()
            || !plan.scale.is_finite()
            || !plan.offset.is_finite()
            || plan.headers.keys().any(|k| !k.ends_with("-version"))
        {
            return Err(invalid("지원하지 않는 API 연결입니다"));
        }
        Ok(())
    }
}

impl Engine {
    pub(crate) fn api_transaction<T>(
        &mut self,
        apply: bool,
        work: impl FnOnce(&mut Self) -> Result<T>,
    ) -> Result<T> {
        self.store.begin_api()?;
        let result = work(self);
        self.store.finish_api(apply && result.is_ok())?;
        result
    }

    fn save_reading(&mut self, key: &str, value: f64) -> Result<()> {
        if !value.is_finite() || value.abs() > 1e15 {
            return Err(invalid("조회한 값이 범위를 벗어났습니다"));
        }
        let timestamp = self.today().to_string();
        let id = format!("{key}:{timestamp}");
        self.ingest_samples(
            &[NormalizedMetricSample {
                id: id.clone(),
                metric_key: key.into(),
                timestamp,
                value,
                dimensions: BTreeMap::new(),
                source_record_id: Some(id),
            }],
            false,
        )
    }

    fn save_connections(&self, plans: &BTreeMap<String, ApiConnection>) -> Result<()> {
        self.store.save_ui_setting(
            "api_connections",
            &serde_json::to_string(plans).map_err(|_| invalid("연결 저장 실패"))?,
        )
    }

    pub fn api_widget(&mut self, input: ApiWidgetInput) -> Result<HydratedArtifact> {
        let plan = Plan::parse(&input.plan_json)?;
        let key = stable_id("api", &[&input.plan_json]);
        let mut recipe: serde_json::Value = serde_json::from_str(&input.recipe_json)
            .map_err(|_| invalid("위젯 형식을 확인하세요"))?;
        let fields = recipe
            .as_object_mut()
            .ok_or_else(|| invalid("위젯 형식을 확인하세요"))?;
        if fields.contains_key("compare") {
            return Err(invalid("API 연결에는 단일 지표가 필요합니다"));
        }
        fields.insert("metric".into(), key.clone().into());
        self.api_transaction(input.apply, |engine| {
            let mut plans = engine.store.api_connections()?;
            let mut scope = String::new();
            let mut sealed_inputs = String::new();
            if plan.is_quota() && !(0.0..=100.0).contains(&input.value) {
                return Err(invalid("구독 한도 값을 확인하세요"));
            }
            if plan.bundled() {
                plan.check_inputs(&input.credential)?;
                sealed_inputs = input.credential;
            } else if plan.is_quota() {
                if !input.credential.is_empty() {
                    return Err(invalid("구독 한도 연결을 확인하세요"));
                }
            } else if plan.auth != "none" {
                scope = plan.base_url;
                if !input.credential.starts_with("one:sealed:v1:")
                    || !(52..=16384).contains(&input.credential.len())
                {
                    return Err(invalid("암호화된 인증이 필요합니다"));
                }
                let mut saved = engine.store.credentials()?;
                if let Some(previous) = saved.insert(scope.clone(), input.credential)
                    && saved[&scope] != previous
                {
                    return Err(invalid("저장된 인증이 변경되었습니다. 다시 확인하세요"));
                }
                engine.store.save_ui_setting(
                    "credentials",
                    &serde_json::to_string(&saved).map_err(|_| invalid("인증 저장 실패"))?,
                )?;
            }
            if let Some(old) = plans.get(&key)
                && old.plan_json != input.plan_json
            {
                return Err(invalid("중복 연결 식별자입니다"));
            }
            plans.insert(
                key.clone(),
                ApiConnection {
                    plan_json: input.plan_json,
                    credential_scope: scope,
                    sealed_inputs,
                    last_sync: Utc::now().to_rfc3339(),
                },
            );
            engine.save_connections(&plans)?;
            engine
                .store
                .register_api(&key, &plan.name, &plan.unit, &engine.today().to_string())?;
            engine.save_reading(&key, input.value)?;
            engine.widget_chat(WidgetChatInput {
                recipe_json: recipe.to_string(),
                parent_id: String::new(),
                apply: input.apply,
            })
        })
    }

    pub fn api_reading(&mut self, input: ApiReadingInput) -> Result<AppSnapshot> {
        self.api_transaction(true, |engine| {
            let mut plans = engine.store.api_connections()?;
            let key = &input.metric_key;
            let entry = plans
                .get_mut(key)
                .filter(|entry| entry.last_sync == input.last_sync)
                .ok_or_else(|| invalid("연결 상태가 변경되었습니다"))?;
            if input.disconnect {
                plans.remove(key);
                engine.store.set_disconnected(&[key])?;
            } else {
                let plan = Plan::parse(&entry.plan_json)?;
                let rotating = !input.sealed_inputs.is_empty();
                if rotating {
                    if entry.sealed_inputs != input.previous_inputs {
                        return Err(invalid("인증이 변경되었습니다"));
                    }
                    plan.check_inputs(&input.sealed_inputs)?;
                    entry.sealed_inputs = input.sealed_inputs;
                }
                if !rotating || plan.auth == "relay" {
                    if plan.is_quota() && !(0.0..=100.0).contains(&input.value) {
                        return Err(invalid("구독 한도 값을 확인하세요"));
                    }
                    engine.save_reading(key, input.value)?;
                    entry.last_sync = Utc::now().to_rfc3339();
                }
            }
            engine.save_connections(&plans)?;
            engine.snapshot()
        })
    }
}
