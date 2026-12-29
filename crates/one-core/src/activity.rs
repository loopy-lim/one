use crate::engine::{Engine, invalid};
use crate::store::{
    SampleRow,
    actions::{Entry, Inverse},
};
use crate::types::{ActivityActionInput, AppSnapshot, GrowthArtifact};
use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use unikit_bridge::Result;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Activity {
    name: String,
    unit: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) hours: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    position: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    notify_at: Option<f64>,
    actions: Vec<Action>,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Action {
    label: String,
    op: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    value: Option<f64>,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub(crate) enum Request {
    Press {
        index: usize,
        value: Option<f64>,
        text: Option<String>,
    },
    Undo {
        id: Option<String>,
    },
    Edit {
        id: String,
        text: String,
    },
    Delete {
        id: String,
    },
    Toggle {
        id: String,
    },
}

fn label(text: &str, max: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= max && !text.chars().any(char::is_control)
}

fn amount(value: f64) -> bool {
    value.abs() <= 1e9 && (value * 100.0).round() / 100.0 == value
}

fn rounded(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

impl Activity {
    fn kind(&self) -> &str {
        self.kind.as_deref().unwrap_or("number")
    }

    pub(crate) fn from_artifact(artifact: &GrowthArtifact) -> Option<Self> {
        let key = &artifact.queries.first()?.metric_key;
        if !key.starts_with("activity-") || artifact.queries.len() != 1 {
            return None;
        }
        let spec: Self = serde_json::from_str(artifact.view.props.get("activity")?).ok()?;
        spec.validate().ok()?;
        Some(spec)
    }

    fn validate(&self) -> Result<()> {
        if !label(&self.name, 40)
            || !label(&self.unit, 12)
            || !(1..=6).contains(&self.actions.len())
            || self
                .hours
                .is_some_and(|h| !(1..=168).contains(&h) || self.kind() != "number")
            || self
                .position
                .as_deref()
                .is_some_and(|p| !matches!(p, "top" | "bottom"))
            || self.notify_at.is_some_and(|v| !amount(v) || v <= 0.0)
        {
            return Err(invalid(
                "이름, 단위, 버튼 수, 알림 또는 시간 범위를 확인해 주세요.",
            ));
        }
        for action in &self.actions {
            let valid = match (self.kind(), action.op.as_str(), action.value) {
                ("number", "input", None)
                | ("text" | "list" | "date", "append", None)
                | ("status", "finish" | "clear", None)
                | ("timer", "start" | "stop", None) => true,
                ("number", "add", Some(v)) => amount(v) && v != 0.0,
                ("number", "set", Some(v)) => amount(v) && self.hours.is_none(),
                _ => false,
            };
            if !label(&action.label, 24) || !valid {
                return Err(invalid(
                    "지원하지 않는 기록 동작입니다. 수치는 소수 둘째 자리까지 입력하세요.",
                ));
            }
        }
        if self.kind() == "timer"
            && (self.unit != "분"
                || ["start", "stop"]
                    .iter()
                    .any(|op| !self.actions.iter().any(|a| &a.op == op)))
        {
            return Err(invalid("타이머에는 분 단위와 시작·정지 버튼이 필요합니다."));
        }
        Ok(())
    }

    pub(crate) fn register(&self, engine: &Engine, metric: &str) -> Result<String> {
        self.validate()?;
        if metric != "$new" {
            let source = engine.catalog_item(metric)?;
            if source.connected
                && source.source == "activity"
                && source.display_name == self.name
                && source.unit == self.unit
                && engine.store.artifacts()?.iter().any(|artifact| {
                    artifact.status == "active"
                        && artifact
                            .queries
                            .first()
                            .is_some_and(|q| q.metric_key == metric)
                        && Self::from_artifact(artifact).is_some_and(|s| {
                            s.kind() == self.kind() && s.hours.is_some() == self.hours.is_some()
                        })
                })
            {
                return Ok(metric.to_owned());
            }
            return Err(invalid(
                "기존 기록의 이름·단위·종류를 바꾸려면 새 기록으로 만드세요.",
            ));
        }
        let key = engine.store.new_activity_key()?;
        engine.store.register_activity(
            &key,
            &self.name,
            &self.unit,
            &engine.local_today().to_string(),
        )?;
        Ok(key)
    }

    pub(crate) fn hours(artifact: &GrowthArtifact) -> Option<u32> {
        Self::from_artifact(artifact)?.hours
    }

    pub(crate) fn needs_latest(&self) -> bool {
        self.collection() || self.kind() == "status"
    }

    pub(crate) fn collection(&self) -> bool {
        matches!(self.kind(), "list" | "text" | "date")
    }

    fn count(&self, entries: &[Entry]) -> f64 {
        entries.iter().filter(|entry| !entry.done).count() as f64
    }

    pub(crate) fn state(&self, engine: &Engine, key: &str, current: f64) -> Result<String> {
        let mut entries = engine.store.entries(key)?;
        let started = if self.kind() == "timer" {
            entries.pop().map(|e| e.text)
        } else {
            None
        };
        let history = engine.store.recent_actions(key)?;
        Ok(serde_json::json!({"entries":entries,"startedAt":started,"history":history,"value":current}).to_string())
    }

    fn check_text(&self, text: &str) -> Result<()> {
        if !label(text, 240) {
            return Err(invalid("내용을 한 줄로 1~240자까지 입력하세요."));
        }
        if self.kind() == "date"
            && (text.len() != 10 || NaiveDate::parse_from_str(text, "%Y-%m-%d").is_err())
        {
            return Err(invalid("날짜를 YYYY-MM-DD로 입력하세요."));
        }
        Ok(())
    }

    fn change_entry(
        &self,
        engine: &Engine,
        key: &str,
        request: Request,
        inverse: &mut Inverse,
    ) -> Result<String> {
        if !self.collection() {
            return Err(invalid("항목을 편집할 수 없습니다."));
        }
        let (id, label) = match &request {
            Request::Edit { id, .. } => (id, "수정"),
            Request::Delete { id } => (id, "삭제"),
            Request::Toggle { id } if self.kind() == "list" => (id, "완료 변경"),
            _ => return Err(invalid("지원하지 않는 작업입니다.")),
        };
        let mut entry = engine
            .store
            .entries(key)?
            .into_iter()
            .find(|e| &e.id == id)
            .ok_or_else(|| invalid("이미 삭제된 항목입니다."))?;
        inverse.entry = Some((id.clone(), Some(entry.clone())));
        let next = match &request {
            Request::Edit { text, .. } => {
                self.check_text(text)?;
                entry.text = text.trim().into();
                Some(&entry)
            }
            Request::Toggle { .. } => {
                entry.done = !entry.done;
                Some(&entry)
            }
            _ => None,
        };
        engine.store.write_entry(key, id, next)?;
        Ok(format!("{label} · {}", entry.text))
    }

    pub(crate) fn execute(
        &self,
        engine: &mut Engine,
        key: &str,
        request: Request,
        now: DateTime<Utc>,
    ) -> Result<()> {
        if let Request::Undo { id } = request {
            return engine.store.undo_action(key, id.as_deref());
        }
        let date = engine.local_today();
        let at = now.to_rfc3339();
        let mut inverse = Inverse::default();
        let daily_id = format!("{key}:{date}");
        let before = engine
            .store
            .samples_in_range(key, date, date)?
            .into_iter()
            .find(|row| row.id == daily_id)
            .map(|row| row.value);
        let today = before.unwrap_or(0.0);
        let mut write = true;
        let (label, mut next) = if let Request::Press { index, value, text } = request {
            let action = self
                .actions
                .get(index)
                .ok_or_else(|| invalid("버튼을 다시 확인하세요."))?;
            let mut name = action.label.clone();
            let value = match action.op.as_str() {
                "input" => value.filter(|v| amount(*v)).ok_or_else(|| {
                    invalid("10억 이내의 숫자를 소수 둘째 자리까지 입력해 주세요.")
                })?,
                "add" => {
                    action.value.unwrap_or_default()
                        + if self.hours.is_none() { today } else { 0.0 }
                }
                "set" => action.value.unwrap_or_default(),
                "finish" => 1.0,
                "clear" => 0.0,
                "append" => {
                    let text = text.as_deref().unwrap_or_default().trim();
                    self.check_text(text)?;
                    if engine.store.entries(key)?.len() >= 200 {
                        return Err(invalid("항목은 200개까지 저장할 수 있습니다."));
                    }
                    inverse.entry = Some((engine.store.add_entry(key, text)?, None));
                    name = format!("{name} · {text}");
                    0.0
                }
                "start" => {
                    if !engine.store.entries(key)?.is_empty() {
                        return Err(invalid("이미 진행 중입니다."));
                    }
                    inverse.entry = Some((engine.store.add_entry(key, &at)?, None));
                    write = false;
                    today
                }
                "stop" => {
                    let entry = engine
                        .store
                        .entries(key)?
                        .pop()
                        .ok_or_else(|| invalid("진행 중인 타이머가 없습니다."))?;
                    let start = DateTime::parse_from_rfc3339(&entry.text)
                        .map_err(|_| invalid("시작 시간을 확인하세요."))?;
                    let elapsed = now.signed_duration_since(start).num_milliseconds();
                    if elapsed < 0 {
                        return Err(invalid("기기 시간을 확인하세요."));
                    }
                    engine.store.write_entry(key, &entry.id, None)?;
                    inverse.entry = Some((entry.id.clone(), Some(entry)));
                    today + elapsed as f64 / 60000.0
                }
                _ => return Err(invalid("지원하지 않는 버튼입니다.")),
            };
            (name, value)
        } else {
            (self.change_entry(engine, key, request, &mut inverse)?, 0.0)
        };
        if self.collection() {
            next = self.count(&engine.store.entries(key)?);
        }
        next = rounded(next);
        if write {
            let event = self.hours.is_some();
            let id = if event {
                engine.store.new_activity_key()?
            } else {
                daily_id
            };
            inverse.sample = Some((id.clone(), if event { None } else { before }));
            engine.store.insert_samples(&[SampleRow {
                id: id.clone(),
                metric_key: key.into(),
                timestamp: if event { at.clone() } else { date.to_string() },
                day: if event { now.date_naive() } else { date },
                value: next,
                dimensions: Default::default(),
                source_record_id: Some(id),
            }])?;
        }
        let value = if let Some(hours) = self.hours {
            window_total(engine, key, hours, now)?
        } else {
            next
        };
        engine.store.log_action(key, &at, &label, value, &inverse)
    }
}

impl Engine {
    pub(crate) fn activity_action(&mut self, input: ActivityActionInput) -> Result<AppSnapshot> {
        let request: Request = serde_json::from_str(&input.request_json)
            .map_err(|_| invalid("버튼 입력을 확인하세요."))?;
        self.api_transaction(true, |engine| {
            let artifact = engine.require_artifact(&input.artifact_id)?;
            let [query] = artifact.queries.as_slice() else {
                return Err(invalid("단일 기록만 수정할 수 있습니다."));
            };
            let key = &query.metric_key;
            let source = engine.catalog_item(key)?;
            if artifact.status != "active" || artifact.target != "app_pinned" || !source.connected {
                return Err(invalid("위젯이 변경되었습니다. 보드에서 다시 확인하세요."));
            }
            if source.source == "daily"
                && let Request::Undo { id } = request
            {
                engine.store.undo_action(key, id.as_deref())?;
            } else if source.source == "activity"
                && let Some(spec) = Activity::from_artifact(&artifact)
            {
                spec.execute(engine, key, request, Utc::now())?;
            } else {
                return Err(invalid("기록 위젯이 아닙니다."));
            }
            engine.snapshot()
        })
    }
}

pub(crate) fn window_total(
    engine: &Engine,
    key: &str,
    hours: u32,
    now: DateTime<Utc>,
) -> Result<f64> {
    let start = now
        .checked_sub_signed(Duration::hours(i64::from(hours)))
        .ok_or_else(|| invalid("조회할 시간 범위를 확인하세요."))?;
    let rows = engine
        .store
        .samples_in_range(key, start.date_naive(), now.date_naive())?;
    Ok(rows
        .iter()
        .filter(|row| {
            DateTime::parse_from_rfc3339(&row.timestamp).is_ok_and(|at| at > start && at <= now)
        })
        .map(|row| row.value)
        .sum())
}
