use std::collections::BTreeMap;

use chrono::{Duration, NaiveDate};

use crate::domain::{
    API_COST, COFFEE, COMMITS, FOCUS, HABIT, PRS, QUOTA_LEFT, READING, SLEEP, STEPS, Source, WATER,
};
use crate::hash::noise;
use crate::types::NormalizedMetricSample;

const COMMIT_BASE: [(&str, f64); 2] = [("one-core", 9.0), ("one-ui", 5.0)];
const PR_BASE: [(&str, f64); 2] = [("one-core", 1.6), ("one-ui", 0.6)];
pub(crate) const NEW_REPO: &str = "one-a2ui";

pub(crate) fn seed_samples(
    source: Source,
    today: NaiveDate,
    seed_days: u32,
) -> Vec<NormalizedMetricSample> {
    let mut samples = Vec::new();
    for index in 0..seed_days {
        let day = today - Duration::days(i64::from(seed_days - 1 - index));
        if source == Source::Daily {
            let offset = (seed_days - 1 - index) as usize % 7;
            let water = [1.5, 2.0, 1.4, 2.2, 1.8, 2.1, 1.6][offset];
            let reading = [24.0, 45.0, 28.0, 40.0, 18.0, 35.0, 20.0][offset];
            let focus = [65.0, 90.0, 80.0, 110.0, 60.0, 95.0, 75.0][offset];
            let coffee = [1.0, 2.0, 1.0, 2.0, 3.0, 1.0, 2.0][offset];
            let habit = [1.0, 1.0, 1.0, 0.0, 1.0, 1.0, 1.0][offset];
            for (key, value) in [
                (WATER, water),
                (READING, reading),
                (FOCUS, focus),
                (COFFEE, coffee),
                (HABIT, habit),
            ] {
                let id = format!("seed:{key}:{day}");
                samples.push(NormalizedMetricSample {
                    id: id.clone(),
                    metric_key: key.into(),
                    timestamp: day.to_string(),
                    value,
                    dimensions: BTreeMap::new(),
                    source_record_id: Some(id),
                });
            }
            continue;
        }
        if source == Source::Usage {
            let offset = (seed_days - 1 - index) as usize % 7;
            let spend = [3.42, 2.15, 4.08, 1.62, 2.74, 1.45, 0.96][offset];
            let remaining = [68.0, 70.0, 72.0, 80.0, 87.0, 96.0, 98.0][offset];
            for (key, value) in [(API_COST, spend), (QUOTA_LEFT, remaining)] {
                let id = format!("seed:{key}:{day}");
                samples.push(NormalizedMetricSample {
                    id: id.clone(),
                    metric_key: key.into(),
                    timestamp: day.to_string(),
                    value,
                    dimensions: BTreeMap::new(),
                    source_record_id: Some(id),
                });
            }
            continue;
        }
        let sleep = sleep_hours(index);
        if source == Source::Github {
            for (repo, base) in COMMIT_BASE {
                let commits =
                    (base + 2.4 * (sleep - 6.9) + 1.2 * noise(&format!("commits:{repo}:{index}")))
                        .round()
                        .max(0.0);
                samples.push(sample(
                    &sample_id(COMMITS, "repo", repo, day),
                    COMMITS,
                    day,
                    commits,
                    "repo",
                    repo,
                ));
            }
            for (repo, base) in PR_BASE {
                let merged = (base + noise(&format!("prs:{repo}:{index}")))
                    .round()
                    .max(0.0);
                samples.push(sample(
                    &sample_id(PRS, "repo", repo, day),
                    PRS,
                    day,
                    merged,
                    "repo",
                    repo,
                ));
            }
        } else {
            samples.push(sample(
                &sample_id(SLEEP, "stage", "total", day),
                SLEEP,
                day,
                sleep,
                "stage",
                "total",
            ));
            let steps = 7400.0 + 2600.0 * noise(&format!("steps:{index}"));
            let walking = (steps * 0.7).round();
            samples.push(sample(
                &sample_id(STEPS, "activity", "walking", day),
                STEPS,
                day,
                walking,
                "activity",
                "walking",
            ));
            samples.push(sample(
                &sample_id(STEPS, "activity", "running", day),
                STEPS,
                day,
                (steps - walking).round(),
                "activity",
                "running",
            ));
        }
    }
    samples
}

pub(crate) fn new_repo_samples(today: NaiveDate, days: u32) -> Vec<NormalizedMetricSample> {
    (0..days)
        .map(|index| {
            let day = today - Duration::days(i64::from(days - 1 - index));
            sample(
                &sample_id(COMMITS, "repo", NEW_REPO, day),
                COMMITS,
                day,
                f64::from(days - index + 1),
                "repo",
                NEW_REPO,
            )
        })
        .collect()
}

pub(crate) const ANOMALY_SLEEP_HOURS: f64 = 3.2;
const ANOMALY_COMMIT_SPIKE: f64 = 6.0;

pub(crate) fn anomaly_samples(today: NaiveDate, seed_days: u32) -> Vec<NormalizedMetricSample> {
    let today_text = today.to_string();
    let mut samples = seed_samples(Source::Github, today, seed_days);
    samples.extend(seed_samples(Source::HealthConnect, today, seed_days));
    for sample in &mut samples {
        if sample.timestamp != today_text {
            continue;
        }
        match sample.metric_key.as_str() {
            SLEEP => sample.value = ANOMALY_SLEEP_HOURS,
            COMMITS => sample.value += ANOMALY_COMMIT_SPIKE,
            _ => {}
        }
    }
    samples
}

pub(crate) fn sleep_hours(index: u32) -> f64 {
    (100.0 * (6.9 + 0.9 * noise(&format!("sleep:{index}")))).round() / 100.0
}

pub(crate) fn sample_id(metric_key: &str, field: &str, value: &str, day: NaiveDate) -> String {
    format!("seed:{metric_key}:{field}={value}:{day}")
}

fn sample(
    id: &str,
    metric_key: &str,
    day: NaiveDate,
    value: f64,
    field: &str,
    value_dim: &str,
) -> NormalizedMetricSample {
    NormalizedMetricSample {
        id: id.to_string(),
        metric_key: metric_key.to_string(),
        timestamp: day.to_string(),
        value,
        dimensions: BTreeMap::from([(field.to_string(), value_dim.to_string())]),
        source_record_id: None,
    }
}
