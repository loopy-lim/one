use std::collections::BTreeMap;
use std::path::Path;

use chrono::NaiveDate;
use rusqlite::{Connection, OptionalExtension, params};
use unikit_bridge::{Result, UnikitError};

use crate::domain::{TriggerKind, catalog_seed};
use crate::stats::parse_day;
use crate::types::{
    CompilerRun, CompilerSettings, GrowthArtifact, MetricCatalogItem, NormalizedMetricSample,
    SourceSettings, UserPolicyRule,
};

pub(crate) mod actions;

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS metric_catalog (
    key TEXT PRIMARY KEY,
    domain TEXT NOT NULL,
    source TEXT NOT NULL,
    display_name TEXT NOT NULL,
    kind TEXT NOT NULL,
    unit TEXT NOT NULL,
    default_aggregation TEXT NOT NULL,
    dimensions TEXT NOT NULL,
    recommended_primitives TEXT NOT NULL,
    connected INTEGER NOT NULL DEFAULT 0,
    first_synced_at TEXT
);
CREATE TABLE IF NOT EXISTS metric_samples (
    id TEXT PRIMARY KEY,
    metric_key TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    day TEXT NOT NULL,
    value REAL NOT NULL,
    dimensions TEXT NOT NULL,
    source_record_id TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS metric_samples_metric_source_record
    ON metric_samples(metric_key, source_record_id)
    WHERE source_record_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS metric_samples_metric_day ON metric_samples(metric_key, day);
CREATE TABLE IF NOT EXISTS activity_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    metric_key TEXT NOT NULL,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS activity_items_key ON activity_items(metric_key, id);
CREATE TABLE IF NOT EXISTS activity_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    metric_key TEXT NOT NULL,
    at TEXT NOT NULL,
    label TEXT NOT NULL,
    value REAL NOT NULL,
    inverse TEXT NOT NULL,
    undone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS activity_events_key ON activity_events(metric_key, undone, id);
CREATE TABLE IF NOT EXISTS growth_artifacts (
    id TEXT PRIMARY KEY,
    version INTEGER NOT NULL,
    status TEXT NOT NULL,
    target TEXT NOT NULL,
    slot_order INTEGER,
    title TEXT NOT NULL,
    rationale TEXT NOT NULL,
    queries TEXT NOT NULL,
    view TEXT NOT NULL,
    alerts TEXT NOT NULL,
    auto_add_policy TEXT NOT NULL,
    parent_artifact_id TEXT,
    trigger_kind TEXT NOT NULL,
    created_at TEXT NOT NULL,
    confirmed_at TEXT
);
CREATE TABLE IF NOT EXISTS user_policies (
    id TEXT PRIMARY KEY,
    action_type TEXT NOT NULL,
    related_metric_keys TEXT NOT NULL,
    summary TEXT NOT NULL,
    parameters TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT
);
CREATE TABLE IF NOT EXISTS alert_events (
    id TEXT PRIMARY KEY,
    artifact_id TEXT NOT NULL,
    metric_key TEXT NOT NULL,
    z_score REAL NOT NULL,
    value REAL NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS compiler_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    mode TEXT NOT NULL,
    base_url TEXT NOT NULL,
    api_key TEXT NOT NULL,
    model TEXT NOT NULL,
    auto_grow INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS compiler_runs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    trigger_kind TEXT NOT NULL,
    outcome TEXT NOT NULL,
    detail TEXT NOT NULL,
    day TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS compiler_runs_trigger_day ON compiler_runs(trigger_kind, day);
CREATE TABLE IF NOT EXISTS source_settings (
    source TEXT PRIMARY KEY,
    real_data INTEGER NOT NULL DEFAULT 0,
    account TEXT NOT NULL,
    token TEXT NOT NULL,
    repos TEXT NOT NULL,
    sync_days INTEGER NOT NULL,
    auto_sync INTEGER NOT NULL DEFAULT 1,
    updated_at TEXT NOT NULL,
    last_sync_at TEXT,
    last_sync_detail TEXT,
    last_sync_outcome TEXT
);
CREATE TABLE IF NOT EXISTS ui_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
";

pub(crate) struct SampleRow {
    pub id: String,
    pub metric_key: String,
    pub timestamp: String,
    pub day: NaiveDate,
    pub value: f64,
    pub dimensions: BTreeMap<String, String>,
    pub source_record_id: Option<String>,
}

impl SampleRow {
    pub(crate) fn from_sample(sample: &NormalizedMetricSample) -> Option<Self> {
        Some(Self {
            id: sample.id.clone(),
            metric_key: sample.metric_key.clone(),
            timestamp: sample.timestamp.clone(),
            day: parse_day(&sample.timestamp)?,
            value: sample.value,
            dimensions: sample.dimensions.clone(),
            source_record_id: sample
                .source_record_id
                .clone()
                .filter(|record_id| !record_id.is_empty()),
        })
    }
}

pub(crate) struct AlertEvent {
    pub id: String,
    pub artifact_id: String,
    pub metric_key: String,
    pub z_score: f64,
    pub value: f64,
    pub created_at: String,
}

#[derive(Debug)]
pub(crate) struct Store {
    conn: Connection,
    path: String,
}

impl Store {
    pub(crate) fn open(path: &str) -> Result<Self> {
        if path != ":memory:" {
            let parent = Path::new(path)
                .parent()
                .filter(|parent| !parent.as_os_str().is_empty());
            if let Some(parent) = parent {
                std::fs::create_dir_all(parent).map_err(io_error)?;
            }
        }
        let conn = Connection::open(path).map_err(sql)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA secure_delete = ON;")
            .map_err(sql)?;
        conn.execute_batch("DROP INDEX IF EXISTS metric_samples_source_record_id;")
            .map_err(sql)?;
        conn.execute_batch(SCHEMA).map_err(sql)?;
        let has_outcome: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM pragma_table_info('source_settings') WHERE name = 'last_sync_outcome')",
                [],
                |row| row.get(0),
            )
            .map_err(sql)?;
        if !has_outcome {
            conn.execute_batch("ALTER TABLE source_settings ADD COLUMN last_sync_outcome TEXT;")
                .map_err(sql)?;
        }
        let store = Self {
            conn,
            path: path.to_string(),
        };
        store.seed_catalog()?;
        Ok(store)
    }

    pub(crate) fn path(&self) -> &str {
        &self.path
    }

    fn seed_catalog(&self) -> Result<()> {
        for item in catalog_seed() {
            self.conn
                .execute(
                    "INSERT OR IGNORE INTO metric_catalog (
                        key, domain, source, display_name, kind, unit, default_aggregation,
                        dimensions, recommended_primitives, connected, first_synced_at
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0, NULL)",
                    params![
                        item.key,
                        item.domain,
                        item.source,
                        item.display_name,
                        item.kind,
                        item.unit,
                        item.default_aggregation,
                        encode(&item.dimensions)?,
                        encode(&item.recommended_primitives)?,
                    ],
                )
                .map_err(sql)?;
        }
        Ok(())
    }

    pub(crate) fn catalog(&self) -> Result<Vec<MetricCatalogItem>> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT c.key, c.domain, c.source, c.display_name, c.kind, c.unit,
                        c.default_aggregation, c.dimensions, c.recommended_primitives,
                        c.connected, c.first_synced_at,
                        (SELECT COUNT(DISTINCT s.day) FROM metric_samples s WHERE s.metric_key = c.key),
                        (SELECT COUNT(*) FROM metric_samples s WHERE s.metric_key = c.key)
                 FROM metric_catalog c
                 ORDER BY c.key",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map([], catalog_item_from_row)
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(sql)?;
        Ok(rows)
    }

    pub(crate) fn set_connected(&self, keys: &[&str], source: &str, today: &str) -> Result<()> {
        for key in keys {
            self.conn
                .execute(
                    "UPDATE metric_catalog
                     SET connected = 1, source = ?1, first_synced_at = COALESCE(first_synced_at, ?2)
                     WHERE key = ?3",
                    params![source, today, key],
                )
                .map_err(sql)?;
        }
        Ok(())
    }

    pub(crate) fn set_disconnected(&self, keys: &[&str]) -> Result<()> {
        for key in keys {
            self.conn
                .execute(
                    "UPDATE metric_catalog SET connected = 0, first_synced_at = NULL WHERE key = ?1",
                    params![key],
                )
                .map_err(sql)?;
        }
        Ok(())
    }

    pub(crate) fn insert_samples(&mut self, rows: &[SampleRow]) -> Result<()> {
        let transaction = self.conn.savepoint().map_err(sql)?;
        for row in rows {
            let dimensions = encode(&row.dimensions)?;
            let day = row.day.to_string();
            let existing_metric: Option<String> = transaction
                .query_row(
                    "SELECT metric_key FROM metric_samples WHERE id = ?1",
                    params![row.id],
                    |record| record.get(0),
                )
                .optional()
                .map_err(sql)?;
            if let Some(existing_metric) = existing_metric
                && existing_metric != row.metric_key
            {
                return Err(UnikitError::invalid_args(format!(
                    "sample id '{}' already belongs to metric '{}', cannot overwrite with '{}'",
                    row.id, existing_metric, row.metric_key
                )));
            }
            if let Some(source_record_id) = row.source_record_id.as_deref() {
                let updated = transaction
                    .execute(
                        "UPDATE metric_samples
                         SET timestamp = ?1, day = ?2, value = ?3, dimensions = ?4
                         WHERE metric_key = ?5 AND source_record_id = ?6",
                        params![
                            row.timestamp,
                            day,
                            row.value,
                            dimensions,
                            row.metric_key,
                            source_record_id,
                        ],
                    )
                    .map_err(sql)?;
                if updated > 0 {
                    continue;
                }
            }
            transaction
                .execute(
                    "INSERT INTO metric_samples (
                        id, metric_key, timestamp, day, value, dimensions, source_record_id
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                     ON CONFLICT(id) DO UPDATE SET
                        timestamp = excluded.timestamp,
                        day = excluded.day,
                        value = excluded.value,
                        dimensions = excluded.dimensions,
                        source_record_id = excluded.source_record_id",
                    params![
                        row.id,
                        row.metric_key,
                        row.timestamp,
                        day,
                        row.value,
                        dimensions,
                        row.source_record_id,
                    ],
                )
                .map_err(sql)?;
        }
        transaction.commit().map_err(sql)
    }

    pub(crate) fn samples_in_range(
        &self,
        metric_key: &str,
        start: NaiveDate,
        end: NaiveDate,
    ) -> Result<Vec<SampleRow>> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, metric_key, timestamp, day, value, dimensions, source_record_id
                 FROM metric_samples
                 WHERE metric_key = ?1 AND day >= ?2 AND day <= ?3
                 ORDER BY day, timestamp, id",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map(
                params![metric_key, start.to_string(), end.to_string()],
                sample_from_row,
            )
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(sql)?;
        Ok(rows)
    }

    pub(crate) fn sample_days(&self, metric_key: &str) -> Result<u32> {
        let days: u32 = self
            .conn
            .query_row(
                "SELECT COUNT(DISTINCT day) FROM metric_samples WHERE metric_key = ?1",
                params![metric_key],
                |row| row.get(0),
            )
            .map_err(sql)?;
        Ok(days)
    }

    pub(crate) fn latest_day(&self, metric_key: &str) -> Result<Option<NaiveDate>> {
        let day: Option<Option<String>> = self
            .conn
            .query_row(
                "SELECT MAX(day) FROM metric_samples WHERE metric_key = ?1",
                params![metric_key],
                |row| row.get(0),
            )
            .optional()
            .map_err(sql)?;
        Ok(day
            .flatten()
            .and_then(|day| NaiveDate::parse_from_str(&day, "%Y-%m-%d").ok()))
    }

    pub(crate) fn first_seen_days(
        &self,
        metric_key: &str,
        field: &str,
    ) -> Result<BTreeMap<String, NaiveDate>> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT dimensions, day FROM metric_samples
                 WHERE metric_key = ?1 ORDER BY day, id",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map(params![metric_key], |row| {
                Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
            })
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(sql)?;
        let mut first_seen = BTreeMap::new();
        for (dimensions, day) in rows {
            let dimensions: BTreeMap<String, String> = decode(&dimensions)?;
            let Some(value) = dimensions.get(field) else {
                continue;
            };
            let day = NaiveDate::parse_from_str(&day, "%Y-%m-%d")
                .map_err(|error| UnikitError::internal(error.to_string()))?;
            first_seen.entry(value.clone()).or_insert(day);
        }
        Ok(first_seen)
    }

    pub(crate) fn upsert_artifact(
        &mut self,
        artifact: &GrowthArtifact,
        trigger_kind: TriggerKind,
    ) -> Result<()> {
        self.upsert_artifacts_atomic(&[(artifact, trigger_kind)])
    }

    pub(crate) fn upsert_artifacts_atomic(
        &mut self,
        items: &[(&GrowthArtifact, TriggerKind)],
    ) -> Result<()> {
        let transaction = self.conn.savepoint().map_err(sql)?;
        for (artifact, trigger_kind) in items {
            transaction
                .execute(
                    "INSERT OR REPLACE INTO growth_artifacts (
                        id, version, status, target, slot_order, title, rationale, queries, view,
                        alerts, auto_add_policy, parent_artifact_id, trigger_kind, created_at, confirmed_at
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)",
                    params![
                        artifact.id,
                        artifact.version,
                        artifact.status,
                        artifact.target,
                        artifact.slot_order,
                        artifact.title,
                        artifact.rationale,
                        encode(&artifact.queries)?,
                        encode(&artifact.view)?,
                        encode(&artifact.alerts)?,
                        artifact.auto_add_policy,
                        artifact.parent_artifact_id,
                        trigger_kind.as_str(),
                        artifact.created_at,
                        artifact.confirmed_at,
                    ],
                )
                .map_err(sql)?;
        }
        transaction.commit().map_err(sql)
    }

    pub(crate) fn artifact(&self, id: &str) -> Result<Option<GrowthArtifact>> {
        self.conn
            .query_row(
                "SELECT id, version, status, target, slot_order, title, rationale, queries, view,
                        alerts, auto_add_policy, parent_artifact_id, created_at, confirmed_at
                 FROM growth_artifacts WHERE id = ?1",
                params![id],
                artifact_from_row,
            )
            .optional()
            .map_err(sql)
    }

    pub(crate) fn artifacts(&self) -> Result<Vec<GrowthArtifact>> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, version, status, target, slot_order, title, rationale, queries, view,
                        alerts, auto_add_policy, parent_artifact_id, created_at, confirmed_at
                 FROM growth_artifacts ORDER BY rowid",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map([], artifact_from_row)
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(sql)?;
        Ok(rows)
    }

    pub(crate) fn recent_artifacts_with_status(
        &self,
        status: &str,
        limit: usize,
    ) -> Result<Vec<GrowthArtifact>> {
        let mut statement = self
            .conn
            .prepare(&format!(
                "SELECT id, version, status, target, slot_order, title, rationale, queries, view,
                        alerts, auto_add_policy, parent_artifact_id, created_at, confirmed_at
                 FROM growth_artifacts WHERE status = ?1 ORDER BY rowid DESC LIMIT {limit}"
            ))
            .map_err(sql)?;
        let rows = statement
            .query_map(params![status], artifact_from_row)
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(sql)?;
        Ok(rows)
    }

    pub(crate) fn count_created_since(
        &self,
        trigger_kinds: &[TriggerKind],
        since: NaiveDate,
    ) -> Result<u32> {
        self.count_created(trigger_kinds, since, ">=")
    }

    pub(crate) fn count_created_on(
        &self,
        trigger_kinds: &[TriggerKind],
        day: NaiveDate,
    ) -> Result<u32> {
        self.count_created(trigger_kinds, day, "=")
    }

    fn count_created(
        &self,
        trigger_kinds: &[TriggerKind],
        day: NaiveDate,
        comparison: &str,
    ) -> Result<u32> {
        let kinds: Vec<String> = trigger_kinds
            .iter()
            .map(|kind| kind.as_str().to_string())
            .collect();
        let count: u32 = self
            .conn
            .query_row(
                &format!(
                    "SELECT COUNT(*) FROM growth_artifacts
                     WHERE trigger_kind IN ({}) AND created_at {comparison} ?{}",
                    placeholders(kinds.len()),
                    kinds.len() + 1
                ),
                rusqlite::params_from_iter(kinds.iter().chain(std::iter::once(&day.to_string()))),
                |row| row.get(0),
            )
            .map_err(sql)?;
        Ok(count)
    }

    pub(crate) fn has_active_with_trigger(&self, trigger_kinds: &[TriggerKind]) -> Result<bool> {
        let kinds: Vec<String> = trigger_kinds
            .iter()
            .map(|kind| kind.as_str().to_string())
            .collect();
        let count: u32 = self
            .conn
            .query_row(
                &format!(
                    "SELECT COUNT(*) FROM growth_artifacts
                     WHERE status = 'active' AND trigger_kind IN ({})",
                    placeholders(kinds.len())
                ),
                rusqlite::params_from_iter(kinds.iter()),
                |row| row.get(0),
            )
            .map_err(sql)?;
        Ok(count > 0)
    }

    pub(crate) fn trigger_kind(&self, id: &str) -> Result<Option<TriggerKind>> {
        let kind: Option<String> = self
            .conn
            .query_row(
                "SELECT trigger_kind FROM growth_artifacts WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()
            .map_err(sql)?;
        Ok(kind.and_then(|kind| {
            TriggerKind::ALL
                .iter()
                .chain(std::iter::once(&TriggerKind::Compiled))
                .copied()
                .find(|candidate| candidate.as_str() == kind)
        }))
    }

    pub(crate) fn next_slot_order(&self) -> Result<u32> {
        let next: i64 = self
            .conn
            .query_row(
                "SELECT COALESCE(MAX(slot_order), -1) + 1 FROM growth_artifacts
                 WHERE status = 'active' AND target = 'app_pinned'",
                [],
                |row| row.get(0),
            )
            .map_err(sql)?;
        Ok(u32::try_from(next).unwrap_or(0))
    }

    pub(crate) fn upsert_policy(&mut self, policy: &UserPolicyRule) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO user_policies (
                    id, action_type, related_metric_keys, summary, parameters, created_at, expires_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    policy.id,
                    policy.action_type,
                    encode(&policy.related_metric_keys)?,
                    policy.summary,
                    encode(&policy.parameters)?,
                    policy.created_at,
                    policy.expires_at,
                ],
            )
            .map_err(sql)?;
        Ok(())
    }

    pub(crate) fn delete_policy(&mut self, id: &str) -> Result<bool> {
        let deleted = self
            .conn
            .execute("DELETE FROM user_policies WHERE id = ?1", params![id])
            .map_err(sql)?;
        Ok(deleted > 0)
    }

    pub(crate) fn policies(&self) -> Result<Vec<UserPolicyRule>> {
        let mut statement = self
            .conn
            .prepare(
                "SELECT id, action_type, related_metric_keys, summary, parameters, created_at, expires_at
                 FROM user_policies ORDER BY created_at, rowid",
            )
            .map_err(sql)?;
        let rows = statement
            .query_map([], policy_from_row)
            .map_err(sql)?
            .collect::<rusqlite::Result<Vec<_>>>()
            .map_err(sql)?;
        Ok(rows)
    }

    pub(crate) fn record_alert(&mut self, event: &AlertEvent) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO alert_events (
                    id, artifact_id, metric_key, z_score, value, created_at
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    event.id,
                    event.artifact_id,
                    event.metric_key,
                    event.z_score,
                    event.value,
                    event.created_at
                ],
            )
            .map_err(sql)?;
        Ok(())
    }

    pub(crate) fn last_alert_day(&self, metric_key: &str) -> Result<Option<NaiveDate>> {
        let day: Option<Option<String>> = self
            .conn
            .query_row(
                "SELECT MAX(created_at) FROM alert_events WHERE metric_key = ?1",
                params![metric_key],
                |row| row.get(0),
            )
            .optional()
            .map_err(sql)?;
        Ok(day
            .flatten()
            .and_then(|day| NaiveDate::parse_from_str(&day, "%Y-%m-%d").ok()))
    }

    pub(crate) fn begin_api(&self) -> Result<()> {
        self.conn
            .execute_batch("SAVEPOINT api_request")
            .map_err(sql)
    }

    pub(crate) fn finish_api(&self, commit: bool) -> Result<()> {
        if commit && self.conn.execute_batch("RELEASE api_request").is_ok() {
            return Ok(());
        }
        self.conn
            .execute_batch("ROLLBACK TO api_request; RELEASE api_request")
            .map_err(sql)?;
        if commit {
            return Err(crate::engine::invalid("연결을 저장하지 못했습니다"));
        }
        Ok(())
    }

    pub(crate) fn api_connections(&self) -> Result<BTreeMap<String, crate::types::ApiConnection>> {
        self.ui_setting("api_connections")?
            .as_deref()
            .map(decode)
            .transpose()
            .map(Option::unwrap_or_default)
    }

    pub(crate) fn register_activity(
        &self,
        key: &str,
        name: &str,
        unit: &str,
        today: &str,
    ) -> Result<()> {
        self.conn.execute("INSERT OR IGNORE INTO metric_catalog (key,domain,source,display_name,kind,unit,default_aggregation,dimensions,recommended_primitives) VALUES (?1,'custom','activity',?2,'counter',?3,'sum','[]','[\"MetricStatCard\",\"ProgressRing\"]')", params![key,name,unit]).map_err(sql)?;
        self.set_connected(&[key], "activity", today)
    }

    pub(crate) fn register_api(
        &self,
        key: &str,
        name: &str,
        unit: &str,
        today: &str,
    ) -> Result<()> {
        self.conn.execute("INSERT OR IGNORE INTO metric_catalog (key,domain,source,display_name,kind,unit,default_aggregation,dimensions,recommended_primitives) VALUES (?1,'custom','api',?2,'gauge',?3,'latest','[]','[\"MetricStatCard\",\"TrendAgainstBaseline\"]')", params![key,name,unit]).map_err(sql)?;
        self.set_connected(&[key], "api", today)
    }

    pub(crate) fn credentials(&self) -> Result<BTreeMap<String, String>> {
        self.ui_setting("credentials")?
            .as_deref()
            .map(decode)
            .transpose()
            .map(Option::unwrap_or_default)
    }

    pub(crate) fn set_credential(&self, input: &crate::types::SetCredentialInput) -> Result<()> {
        let scope = &input.scope;
        let value = &input.credential;
        if !scope.starts_with("https://")
            || scope.len() <= 8
            || scope.len() > 512
            || scope.contains(['@', '?', '#', '\\'])
            || scope.chars().any(char::is_whitespace)
            || (!value.is_empty()
                && (!value.starts_with("one:sealed:v1:")
                    || value.len() < 52
                    || value.len() > 16384))
        {
            return Err(crate::engine::invalid(
                "HTTPS 주소와 암호화한 인증이 필요합니다",
            ));
        }
        let transaction = self.conn.unchecked_transaction().map_err(sql)?;
        let mut saved = self.credentials()?;
        if let Some(old) = saved.get(scope) {
            let used: bool = transaction.query_row("SELECT EXISTS(SELECT 1 FROM compiler_settings WHERE api_key=?1 UNION ALL SELECT 1 FROM source_settings WHERE token=?1)", [old], |row| row.get(0)).map_err(sql)?;
            if used
                || self.api_connections()?.values().any(|entry| {
                    entry.credential_scope == *scope
                        || serde_json::from_str::<Vec<String>>(&entry.sealed_inputs)
                            .is_ok_and(|keys| keys.contains(old))
                })
            {
                return Err(crate::engine::invalid(
                    "이 키를 사용하는 연결을 먼저 해제하세요",
                ));
            }
        }
        if value.is_empty() {
            saved.remove(scope);
        } else {
            saved.insert(scope.clone(), value.clone());
        }
        self.save_ui_setting("credentials", &encode(&saved)?)?;
        transaction.commit().map_err(sql)
    }

    pub(crate) fn protect_credential(
        &self,
        input: &crate::types::ProtectCredentialInput,
    ) -> Result<()> {
        let prefix = "one:sealed:v1:";
        if input.previous.is_empty()
            || input.previous.starts_with(prefix)
            || !input.protected.starts_with(prefix)
        {
            return Err(crate::engine::invalid("잘못된 인증 이전 요청입니다"));
        }
        let changed = if input.connection == "compiler" {
            self.conn.execute(
                "UPDATE compiler_settings SET api_key=?1 WHERE id=1 AND api_key=?2",
                params![input.protected, input.previous],
            )
        } else {
            self.conn.execute(
                "UPDATE source_settings SET token=?1 WHERE source=?2 AND token=?3",
                params![input.protected, input.connection, input.previous],
            )
        }
        .map_err(sql)?;
        if changed != 1 {
            return Err(crate::engine::invalid(
                "인증 설정이 변경되었습니다. 다시 시도하세요",
            ));
        }
        self.conn
            .execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .map_err(sql)
    }

    pub(crate) fn compiler_settings(&self) -> Result<Option<CompilerSettings>> {
        self.conn
            .query_row(
                "SELECT mode, base_url, api_key, model, auto_grow, updated_at
                 FROM compiler_settings WHERE id = 1",
                [],
                compiler_settings_from_row,
            )
            .optional()
            .map_err(sql)
    }

    pub(crate) fn save_compiler_settings(&self, settings: &CompilerSettings) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO compiler_settings (
                    id, mode, base_url, api_key, model, auto_grow, updated_at
                 ) VALUES (1, ?1, ?2, ?3, ?4, ?5, ?6)",
                params![
                    settings.mode,
                    settings.base_url,
                    settings.api_key,
                    settings.model,
                    settings.auto_grow,
                    settings.updated_at,
                ],
            )
            .map_err(sql)?;
        Ok(())
    }

    pub(crate) fn source_settings(&self, source: &str) -> Result<Option<SourceSettings>> {
        self.conn
            .query_row(
                "SELECT source, real_data, account, token, repos, sync_days, auto_sync,
                        updated_at, last_sync_at, last_sync_detail, last_sync_outcome
                 FROM source_settings WHERE source = ?1",
                params![source],
                source_settings_from_row,
            )
            .optional()
            .map_err(sql)
    }

    pub(crate) fn save_source_settings(&self, settings: &SourceSettings) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO source_settings (
                    source, real_data, account, token, repos, sync_days, auto_sync,
                    updated_at, last_sync_at, last_sync_detail, last_sync_outcome
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    settings.source,
                    settings.real_data,
                    settings.account,
                    settings.token,
                    encode(&settings.repos)?,
                    settings.sync_days,
                    settings.auto_sync,
                    settings.updated_at,
                    settings.last_sync_at,
                    settings.last_sync_detail,
                    settings.last_sync_outcome,
                ],
            )
            .map_err(sql)?;
        Ok(())
    }

    pub(crate) fn delete_samples(&self, keys: &[&str], seeded: bool) -> Result<()> {
        if keys.is_empty() {
            return Ok(());
        }
        let placeholders = (1..=keys.len())
            .map(|index| format!("?{index}"))
            .collect::<Vec<_>>()
            .join(", ");
        let pattern = if seeded { "LIKE" } else { "NOT LIKE" };
        let statement = format!(
            "DELETE FROM metric_samples
             WHERE metric_key IN ({placeholders}) AND id {pattern} 'seed:%'"
        );
        self.conn
            .execute(&statement, rusqlite::params_from_iter(keys))
            .map_err(sql)?;
        Ok(())
    }

    pub(crate) fn add_compiler_run(&self, run: &CompilerRun, day: NaiveDate) -> Result<()> {
        self.conn
            .execute(
                "INSERT INTO compiler_runs (trigger_kind, outcome, detail, day, created_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![
                    run.trigger,
                    run.outcome,
                    run.detail,
                    day.to_string(),
                    run.created_at
                ],
            )
            .map_err(sql)?;
        Ok(())
    }

    pub(crate) fn last_compiler_run(&self) -> Result<Option<CompilerRun>> {
        self.conn
            .query_row(
                "SELECT trigger_kind, outcome, detail, created_at
                 FROM compiler_runs ORDER BY id DESC LIMIT 1",
                [],
                compiler_run_from_row,
            )
            .optional()
            .map_err(sql)
    }

    pub(crate) fn count_compiler_runs(&self, trigger: &str, day: NaiveDate) -> Result<u32> {
        let count: u32 = self
            .conn
            .query_row(
                "SELECT COUNT(*) FROM compiler_runs WHERE trigger_kind = ?1 AND day = ?2",
                params![trigger, day.to_string()],
                |row| row.get(0),
            )
            .map_err(sql)?;
        Ok(count)
    }

    pub(crate) fn read_feed_keys(&self) -> Result<Vec<String>> {
        self.ui_setting("read_feed_keys")?
            .as_deref()
            .map(decode)
            .transpose()
            .map(Option::unwrap_or_default)
    }

    pub(crate) fn save_read_feed_keys(&self, keys: &[String]) -> Result<()> {
        self.save_ui_setting("read_feed_keys", &encode(&keys)?)
    }

    pub(crate) fn ui_setting(&self, key: &str) -> Result<Option<String>> {
        self.conn
            .query_row(
                "SELECT value FROM ui_settings WHERE key = ?1",
                params![key],
                |row| row.get(0),
            )
            .optional()
            .map_err(sql)
    }

    pub(crate) fn save_ui_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn
            .execute(
                "INSERT OR REPLACE INTO ui_settings (key, value) VALUES (?1, ?2)",
                params![key, value],
            )
            .map_err(sql)?;
        Ok(())
    }
}

fn placeholders(count: usize) -> String {
    (1..=count)
        .map(|index| format!("?{index}"))
        .collect::<Vec<_>>()
        .join(", ")
}

fn encode<T: serde::Serialize>(value: &T) -> Result<String> {
    serde_json::to_string(value).map_err(|error| UnikitError::internal(error.to_string()))
}

fn decode<T: serde::de::DeserializeOwned>(value: &str) -> Result<T> {
    serde_json::from_str(value).map_err(|error| UnikitError::internal(error.to_string()))
}

fn sql(error: rusqlite::Error) -> UnikitError {
    UnikitError::custom("one.store_failed", error.to_string())
}

fn io_error(error: std::io::Error) -> UnikitError {
    UnikitError::custom("one.store_unavailable", error.to_string())
}

fn catalog_item_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<MetricCatalogItem> {
    let dimensions: String = row.get(7)?;
    let recommended: String = row.get(8)?;
    Ok(MetricCatalogItem {
        key: row.get(0)?,
        domain: row.get(1)?,
        source: row.get(2)?,
        display_name: row.get(3)?,
        kind: row.get(4)?,
        unit: row.get(5)?,
        default_aggregation: row.get(6)?,
        dimensions: decode_json(&dimensions)?,
        recommended_primitives: decode_json(&recommended)?,
        connected: row.get::<_, i64>(9)? != 0,
        first_synced_at: row.get(10)?,
        sample_days: row.get::<_, i64>(11)?.clamp(0, u32::MAX as i64) as u32,
        sample_count: row.get::<_, i64>(12)?.clamp(0, u32::MAX as i64) as u32,
    })
}

fn sample_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SampleRow> {
    let timestamp: String = row.get(2)?;
    let stored_day: String = row.get(3)?;
    let dimensions: String = row.get(5)?;
    let day = NaiveDate::parse_from_str(&stored_day, "%Y-%m-%d").map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            3,
            rusqlite::types::Type::Text,
            format!("unparseable sample day {stored_day}: {error}").into(),
        )
    })?;
    Ok(SampleRow {
        id: row.get(0)?,
        metric_key: row.get(1)?,
        day,
        timestamp,
        value: row.get(4)?,
        dimensions: decode_json(&dimensions)?,
        source_record_id: row.get(6)?,
    })
}

fn artifact_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<GrowthArtifact> {
    let version: i64 = row.get(1)?;
    Ok(GrowthArtifact {
        id: row.get(0)?,
        version: u32::try_from(version).unwrap_or(1),
        status: row.get(2)?,
        target: row.get(3)?,
        slot_order: row
            .get::<_, Option<i64>>(4)?
            .map(|order| order.max(0) as u32),
        title: row.get(5)?,
        rationale: row.get(6)?,
        queries: decode_json(&row.get::<_, String>(7)?)?,
        view: decode_json(&row.get::<_, String>(8)?)?,
        alerts: decode_json(&row.get::<_, String>(9)?)?,
        auto_add_policy: row.get(10)?,
        parent_artifact_id: row.get(11)?,
        created_at: row.get(12)?,
        confirmed_at: row.get(13)?,
    })
}

fn policy_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<UserPolicyRule> {
    Ok(UserPolicyRule {
        id: row.get(0)?,
        action_type: row.get(1)?,
        related_metric_keys: decode_json(&row.get::<_, String>(2)?)?,
        summary: row.get(3)?,
        parameters: decode_json(&row.get::<_, String>(4)?)?,
        created_at: row.get(5)?,
        expires_at: row.get(6)?,
    })
}

fn compiler_settings_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CompilerSettings> {
    Ok(CompilerSettings {
        mode: row.get(0)?,
        base_url: row.get(1)?,
        api_key: row.get(2)?,
        model: row.get(3)?,
        auto_grow: row.get::<_, i64>(4)? != 0,
        updated_at: row.get(5)?,
    })
}

fn source_settings_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<SourceSettings> {
    Ok(SourceSettings {
        source: row.get(0)?,
        real_data: row.get::<_, i64>(1)? != 0,
        account: row.get(2)?,
        token: row.get(3)?,
        repos: decode_json(&row.get::<_, String>(4)?)?,
        sync_days: u32::try_from(row.get::<_, i64>(5)?).unwrap_or(30),
        auto_sync: row.get::<_, i64>(6)? != 0,
        updated_at: row.get(7)?,
        last_sync_at: row.get(8)?,
        last_sync_detail: row.get(9)?,
        last_sync_outcome: row.get(10)?,
    })
}

fn compiler_run_from_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<CompilerRun> {
    Ok(CompilerRun {
        trigger: row.get(0)?,
        outcome: row.get(1)?,
        detail: row.get(2)?,
        created_at: row.get(3)?,
    })
}

fn decode_json<T: serde::de::DeserializeOwned>(value: &str) -> rusqlite::Result<T> {
    serde_json::from_str(value).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            0,
            rusqlite::types::Type::Text,
            error.to_string().into(),
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{COMMITS, SLEEP};

    fn row(
        id: &str,
        metric_key: &str,
        day: NaiveDate,
        value: f64,
        record: Option<&str>,
    ) -> SampleRow {
        SampleRow {
            id: id.to_string(),
            metric_key: metric_key.to_string(),
            timestamp: day.to_string(),
            day,
            value,
            dimensions: BTreeMap::from([("repo".to_string(), "one-core".to_string())]),
            source_record_id: record.map(str::to_string),
        }
    }

    fn sample_count(store: &Store, metric_key: &str) -> u32 {
        store
            .catalog()
            .unwrap()
            .into_iter()
            .find(|metric| metric.key == metric_key)
            .unwrap()
            .sample_count
    }

    #[test]
    fn catalog_is_seeded_once_and_survives_reopen() -> unikit_bridge::Result<()> {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("one.sqlite");
        let path = path.to_str().unwrap();
        let day = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        {
            let mut store = Store::open(path)?;
            store.insert_samples(&[row("s1", COMMITS, day, 3.0, Some("rec-1"))])?;
        }
        let reopened = Store::open(path)?;
        let catalog = reopened.catalog()?;
        assert_eq!(catalog.len(), 11);
        let commits = catalog.iter().find(|item| item.key == COMMITS).unwrap();
        assert_eq!(commits.sample_count, 1);
        assert_eq!(commits.sample_days, 1);
        assert!(!commits.connected);
        assert_eq!(reopened.path(), path);
        Ok(())
    }

    #[test]
    fn source_record_id_conflicts_replace_instead_of_duplicating() -> unikit_bridge::Result<()> {
        let mut store = Store::open(":memory:")?;
        let day = NaiveDate::from_ymd_opt(2026, 12, 2).unwrap();
        store.insert_samples(&[row("s1", COMMITS, day, 3.0, Some("rec-1"))])?;
        store.insert_samples(&[row("s1", COMMITS, day, 5.0, Some("rec-1"))])?;
        store.insert_samples(&[row("s2", COMMITS, day, 7.0, Some("rec-1"))])?;
        store.insert_samples(&[
            row("s3", SLEEP, day, 7.5, None),
            row("s4", SLEEP, day, 6.5, None),
        ])?;
        assert_eq!(sample_count(&store, COMMITS), 1);
        assert_eq!(sample_count(&store, SLEEP), 2);
        let commits = store.samples_in_range(COMMITS, day, day)?;
        assert_eq!(commits.len(), 1);
        assert_eq!(commits[0].id, "s1");
        assert_eq!(commits[0].value, 7.0);

        store.insert_samples(&[row("sleep-rec-1", SLEEP, day, 8.0, Some("rec-1"))])?;
        assert_eq!(sample_count(&store, COMMITS), 1);
        assert_eq!(sample_count(&store, SLEEP), 3);

        store.insert_samples(&[row("s5", COMMITS, day, 2.0, Some("rec-2"))])?;
        store.insert_samples(&[row("s1", COMMITS, day, 9.0, Some("rec-2"))])?;
        assert_eq!(sample_count(&store, COMMITS), 2);

        let cross_metric_err = store
            .insert_samples(&[row("s1", SLEEP, day, 8.5, Some("rec-unique"))])
            .unwrap_err();
        assert_eq!(cross_metric_err.code(), "command.invalid_args");
        let cross_metric_existing_source = store
            .insert_samples(&[row("s1", SLEEP, day, 9.5, Some("rec-1"))])
            .unwrap_err();
        assert_eq!(cross_metric_existing_source.code(), "command.invalid_args");
        let sleep_rec = store
            .samples_in_range(SLEEP, day, day)?
            .into_iter()
            .find(|sample| sample.id == "sleep-rec-1")
            .unwrap();
        assert_eq!(sleep_rec.value, 8.0);
        let commit_s1 = store
            .samples_in_range(COMMITS, day, day)?
            .into_iter()
            .find(|sample| sample.id == "s1")
            .unwrap();
        assert_eq!(commit_s1.value, 7.0);
        assert_eq!(sample_count(&store, COMMITS), 2);
        assert_eq!(sample_count(&store, SLEEP), 3);
        Ok(())
    }

    #[test]
    fn range_queries_and_first_seen_days_follow_sample_dates() -> unikit_bridge::Result<()> {
        let mut store = Store::open(":memory:")?;
        let first = NaiveDate::from_ymd_opt(2026, 11, 30).unwrap();
        let second = NaiveDate::from_ymd_opt(2026, 12, 1).unwrap();
        let third = NaiveDate::from_ymd_opt(2026, 12, 2).unwrap();
        store.insert_samples(&[
            row("a", COMMITS, first, 1.0, None),
            row("b", COMMITS, second, 2.0, None),
            row("c", COMMITS, third, 3.0, None),
        ])?;
        assert_eq!(store.samples_in_range(COMMITS, second, third)?.len(), 2);
        assert_eq!(store.sample_days(COMMITS)?, 3);
        assert_eq!(store.latest_day(COMMITS)?, Some(third));
        assert_eq!(store.latest_day(SLEEP)?, None);
        let first_seen = store.first_seen_days(COMMITS, "repo")?;
        assert_eq!(first_seen.get("one-core"), Some(&first));
        assert_eq!(store.next_slot_order()?, 0);
        Ok(())
    }
}
