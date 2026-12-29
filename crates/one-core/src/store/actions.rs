use super::{Store, decode, encode, sql};
use crate::engine::invalid;
use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};
use unikit_bridge::Result;

#[derive(Serialize, Deserialize, Clone)]
pub(crate) struct Entry {
    pub id: String,
    pub text: String,
    pub done: bool,
}

#[derive(Default, Serialize, Deserialize)]
pub(crate) struct Inverse {
    pub sample: Option<(String, Option<f64>)>,
    pub entry: Option<(String, Option<Entry>)>,
}

impl Store {
    pub(crate) fn new_activity_key(&self) -> Result<String> {
        self.conn
            .query_row(
                "SELECT 'activity-' || lower(hex(randomblob(16)))",
                [],
                |row| row.get(0),
            )
            .map_err(sql)
    }

    pub(crate) fn entries(&self, key: &str) -> Result<Vec<Entry>> {
        self.conn
            .prepare(
                "SELECT id, text, done FROM activity_items WHERE metric_key=?1 ORDER BY id DESC",
            )
            .map_err(sql)?
            .query_map([key], |row| {
                Ok(Entry {
                    id: row.get::<_, i64>(0)?.to_string(),
                    text: row.get(1)?,
                    done: row.get(2)?,
                })
            })
            .map_err(sql)?
            .collect::<rusqlite::Result<_>>()
            .map_err(sql)
    }

    pub(crate) fn add_entry(&self, key: &str, text: &str) -> Result<String> {
        self.conn
            .execute(
                "INSERT INTO activity_items(metric_key,text) VALUES (?1,?2)",
                params![key, text],
            )
            .map_err(sql)?;
        Ok(self.conn.last_insert_rowid().to_string())
    }

    pub(crate) fn write_entry(&self, key: &str, id: &str, entry: Option<&Entry>) -> Result<()> {
        if let Some(entry) = entry {
            self.conn.execute("INSERT INTO activity_items(id,metric_key,text,done) VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET text=excluded.text,done=excluded.done WHERE metric_key=excluded.metric_key",params![id,key,entry.text,entry.done]).map_err(sql)?;
        } else {
            self.conn
                .execute(
                    "DELETE FROM activity_items WHERE metric_key=?1 AND id=?2",
                    params![key, id],
                )
                .map_err(sql)?;
        }
        Ok(())
    }

    pub(crate) fn log_action(
        &self,
        key: &str,
        at: &str,
        label: &str,
        value: f64,
        inverse: &Inverse,
    ) -> Result<()> {
        self.conn.execute("INSERT INTO activity_events(metric_key,at,label,value,inverse) VALUES(?1,?2,?3,?4,?5)",params![key,at,label,value,encode(inverse)?]).map_err(sql)?;
        Ok(())
    }

    pub(crate) fn recent_actions(&self, key: &str) -> Result<Vec<serde_json::Value>> {
        self.conn.prepare("SELECT id,at,label,value FROM activity_events WHERE metric_key=?1 AND undone=0 ORDER BY id DESC LIMIT 30").map_err(sql)?
            .query_map([key], |row| Ok(serde_json::json!({"id":row.get::<_,i64>(0)?.to_string(), "at":row.get::<_,String>(1)?, "label":row.get::<_,String>(2)?, "value":row.get::<_,f64>(3)?}))).map_err(sql)?
            .collect::<rusqlite::Result<_>>().map_err(sql)
    }

    pub(crate) fn undo_action(&self, key: &str, expected: Option<&str>) -> Result<()> {
        let (id,raw): (i64,String) = self.conn.query_row("SELECT id,inverse FROM activity_events WHERE metric_key=?1 AND undone=0 ORDER BY id DESC LIMIT 1",[key],|row| Ok((row.get(0)?,row.get(1)?))).optional().map_err(sql)?.ok_or_else(||invalid("취소할 기록이 없습니다."))?;
        if expected.is_some_and(|v| v != id.to_string()) {
            return Err(invalid("새 기록이 있습니다. 확인한 뒤 다시 취소하세요."));
        }
        let inverse: Inverse = decode(&raw)?;
        if let Some((sample, before)) = inverse.sample {
            if let Some(value) = before {
                self.conn
                    .execute(
                        "UPDATE metric_samples SET value=?1 WHERE id=?2 AND metric_key=?3",
                        params![value, sample, key],
                    )
                    .map_err(sql)?;
            } else {
                self.conn
                    .execute(
                        "DELETE FROM metric_samples WHERE id=?1 AND metric_key=?2",
                        params![sample, key],
                    )
                    .map_err(sql)?;
            }
        }
        if let Some((entry, before)) = inverse.entry {
            self.write_entry(key, &entry, before.as_ref())?;
        }
        self.conn
            .execute(
                "UPDATE activity_events SET undone=1,inverse='{}' WHERE id=?1",
                [id],
            )
            .map_err(sql)?;
        Ok(())
    }
}
