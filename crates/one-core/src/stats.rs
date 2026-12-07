use chrono::{Datelike, NaiveDate};

pub(crate) type DailyPoints = Vec<(NaiveDate, f64)>;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Aggregation {
    Sum,
    Avg,
    Latest,
    Max,
    Min,
}

impl Aggregation {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "sum" => Some(Self::Sum),
            "avg" => Some(Self::Avg),
            "latest" => Some(Self::Latest),
            "max" => Some(Self::Max),
            "min" => Some(Self::Min),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Sum => "sum",
            Self::Avg => "avg",
            Self::Latest => "latest",
            Self::Max => "max",
            Self::Min => "min",
        }
    }
}

pub(crate) fn aggregate(values: &[f64], aggregation: Aggregation) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    match aggregation {
        Aggregation::Sum => values.iter().sum(),
        Aggregation::Avg => mean(values).unwrap_or(0.0),
        Aggregation::Latest => values.last().copied().unwrap_or(0.0),
        Aggregation::Max => values.iter().copied().fold(f64::MIN, f64::max),
        Aggregation::Min => values.iter().copied().fold(f64::MAX, f64::min),
    }
}

pub(crate) fn mean(values: &[f64]) -> Option<f64> {
    if values.is_empty() {
        return None;
    }
    Some(values.iter().sum::<f64>() / values.len() as f64)
}

pub(crate) fn population_std(values: &[f64]) -> Option<f64> {
    let average = mean(values)?;
    let variance = values
        .iter()
        .map(|value| (value - average).powi(2))
        .sum::<f64>()
        / values.len() as f64;
    Some(variance.sqrt())
}

pub(crate) fn z_score(latest: f64, baseline: &[f64]) -> Option<f64> {
    if baseline.len() < 3 {
        return None;
    }
    let standard_deviation = population_std(baseline)?;
    if standard_deviation <= f64::EPSILON {
        return None;
    }
    Some((latest - mean(baseline)?) / standard_deviation)
}

pub(crate) fn pearson(xs: &[f64], ys: &[f64]) -> Option<f64> {
    if xs.len() < 3 || xs.len() != ys.len() {
        return None;
    }
    let (mean_x, mean_y) = (mean(xs)?, mean(ys)?);
    let mut covariance = 0.0;
    let mut variance_x = 0.0;
    let mut variance_y = 0.0;
    for index in 0..xs.len() {
        let dx = xs[index] - mean_x;
        let dy = ys[index] - mean_y;
        covariance += dx * dy;
        variance_x += dx * dx;
        variance_y += dy * dy;
    }
    let denominator = (variance_x * variance_y).sqrt();
    if denominator <= f64::EPSILON {
        return None;
    }
    Some(covariance / denominator)
}

pub(crate) fn percent_change(current: f64, previous: f64) -> f64 {
    if previous.abs() <= f64::EPSILON {
        return 0.0;
    }
    (current - previous) / previous.abs() * 100.0
}

pub(crate) fn round2(value: f64) -> f64 {
    let rounded = (value * 100.0).round() / 100.0;
    if rounded == 0.0 { 0.0 } else { rounded }
}

pub(crate) fn heatmap_level(count: f64, max: f64) -> u32 {
    if count <= 0.0 || max <= 0.0 {
        return 0;
    }
    match count / max {
        ratio if ratio <= 0.25 => 1,
        ratio if ratio <= 0.5 => 2,
        ratio if ratio <= 0.75 => 3,
        _ => 4,
    }
}

pub(crate) fn day_label(date: NaiveDate) -> String {
    format!("{:02}-{:02}", date.month(), date.day())
}

pub(crate) fn parse_day(timestamp: &str) -> Option<NaiveDate> {
    NaiveDate::parse_from_str(timestamp.get(..10)?, "%Y-%m-%d").ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn close(actual: f64, expected: f64) -> bool {
        (actual - expected).abs() < 1e-9
    }

    #[test]
    fn pearson_matches_hand_computed_correlation() {
        let perfect = pearson(&[1.0, 2.0, 3.0, 4.0], &[2.0, 4.0, 6.0, 8.0]).unwrap();
        let inverse = pearson(&[1.0, 2.0, 3.0, 4.0], &[8.0, 6.0, 4.0, 2.0]).unwrap();
        let mixed = pearson(&[1.0, 2.0, 3.0, 4.0], &[1.0, 3.0, 2.0, 4.0]).unwrap();
        assert!(close(perfect, 1.0));
        assert!(close(inverse, -1.0));
        assert!(close(mixed, 0.8));
        assert!(pearson(&[1.0, 1.0, 1.0], &[1.0, 2.0, 3.0]).is_none());
        assert!(pearson(&[1.0, 2.0], &[1.0, 2.0]).is_none());
    }

    #[test]
    fn z_score_needs_spread_in_baseline() {
        let baseline = [6.0, 7.0, 8.0, 7.0];
        let z = z_score(3.0, &baseline).unwrap();
        assert!(close(z, -4.0 / 0.5f64.sqrt()));
        assert!(z_score(9.0, &[7.0, 7.0, 7.0]).is_none());
        assert!(z_score(9.0, &[7.0, 8.0]).is_none());
    }

    #[test]
    fn aggregation_handles_empty_and_latest_semantics() {
        assert_eq!(aggregate(&[], Aggregation::Sum), 0.0);
        assert_eq!(aggregate(&[2.0, 4.0, 6.0], Aggregation::Latest), 6.0);
        assert_eq!(aggregate(&[2.0, 4.0, 6.0], Aggregation::Avg), 4.0);
        assert_eq!(aggregate(&[2.0, 4.0, 6.0], Aggregation::Min), 2.0);
        assert_eq!(aggregate(&[], Aggregation::Max), 0.0);
    }

    #[test]
    fn helpers_cover_edges() {
        assert_eq!(percent_change(12.0, 0.0), 0.0);
        assert!(close(percent_change(12.0, 10.0), 20.0));
        assert_eq!(round2(-0.001), 0.0);
        assert_eq!(round2(1.236), 1.24);
        assert_eq!(heatmap_level(0.0, 10.0), 0);
        assert_eq!(heatmap_level(10.0, 10.0), 4);
        assert_eq!(heatmap_level(2.0, 10.0), 1);
        assert_eq!(
            parse_day("2026-12-06T23:30:00Z"),
            NaiveDate::from_ymd_opt(2026, 12, 6)
        );
        assert!(parse_day("yesterday").is_none());
    }
}
