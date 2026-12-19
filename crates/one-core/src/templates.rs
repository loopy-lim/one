use std::collections::BTreeMap;

use crate::domain::{Primitive, format_value};
use crate::types::{A2UIChildNode, A2UINode};

fn props(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    pairs
        .iter()
        .map(|(key, value)| ((*key).to_string(), (*value).to_string()))
        .collect()
}

fn bindings(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
    props(pairs)
}

fn node(
    id: &str,
    component: Primitive,
    props: BTreeMap<String, String>,
    data_bindings: BTreeMap<String, String>,
    children: Vec<A2UIChildNode>,
) -> A2UINode {
    A2UINode {
        id: id.to_string(),
        component: component.as_str().to_string(),
        props,
        data_bindings,
        children,
    }
}

fn child(
    id: &str,
    component: &str,
    props: BTreeMap<String, String>,
    data_bindings: BTreeMap<String, String>,
) -> A2UIChildNode {
    A2UIChildNode {
        id: id.to_string(),
        component: component.to_string(),
        props,
        data_bindings,
    }
}

pub(crate) fn stat_card(title: &str, unit: &str) -> A2UINode {
    node(
        "stat-card",
        Primitive::MetricStatCard,
        props(&[("title", title), ("unit", unit)]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("trend", "$queries.q1.deltaPct"),
            ("series", "$queries.q1.timeSeries"),
        ]),
        vec![],
    )
}

pub(crate) fn progress_ring(label: &str, unit: &str, target: f64) -> A2UINode {
    let target_text = format_value(target);
    node(
        "progress-ring",
        Primitive::ProgressRing,
        props(&[
            ("label", label),
            ("unit", unit),
            ("targetValue", &target_text),
        ]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("target", "$queries.q1.targetValue"),
            ("series", "$queries.q1.timeSeries"),
        ]),
        vec![],
    )
}

pub(crate) fn trend(title: &str, unit: &str) -> A2UINode {
    node(
        "trend",
        Primitive::TrendAgainstBaseline,
        props(&[("title", title), ("unit", unit)]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("series", "$queries.q1.timeSeries"),
            ("baseline", "$queries.q1.baselineValue"),
            ("zScore", "$queries.q1.zScore"),
        ]),
        vec![],
    )
}

pub(crate) fn period_bar(title: &str, unit: &str) -> A2UINode {
    node(
        "period-bar",
        Primitive::PeriodComparisonBar,
        props(&[("title", title), ("unit", unit)]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("series", "$queries.q1.groupedSeries"),
            ("knownDimensions", "$queries.q1.knownDimensions"),
        ]),
        vec![],
    )
}

pub(crate) fn heatmap(title: &str, unit: &str) -> A2UINode {
    node(
        "heatmap",
        Primitive::ActivityHeatmap,
        props(&[("title", title), ("unit", unit)]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("dailyCounts", "$queries.q1.dailyCounts"),
        ]),
        vec![],
    )
}

pub(crate) fn scatter(title: &str, x_label: &str, y_label: &str) -> A2UINode {
    node(
        "scatter",
        Primitive::CorrelationScatter,
        props(&[("title", title), ("xLabel", x_label), ("yLabel", y_label)]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("secondary", "$queries.q2"),
            ("points", "$queries.q1.pairedSeries"),
            ("pearsonR", "$queries.q1.pearsonR"),
        ]),
        vec![],
    )
}

pub(crate) fn alert_banner(title: &str, unit: &str) -> A2UINode {
    node(
        "alert",
        Primitive::ActionAlertBanner,
        props(&[("title", title), ("unit", unit)]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("zScore", "$queries.q1.zScore"),
            ("currentValue", "$queries.q1.currentValue"),
        ]),
        vec![],
    )
}

pub(crate) fn monthly_report(title: &str) -> A2UINode {
    node(
        "report",
        Primitive::TrendAgainstBaseline,
        props(&[("title", title)]),
        bindings(&[
            ("primary", "$queries.q1"),
            ("series", "$queries.q1.timeSeries"),
            ("baseline", "$queries.q1.baselineValue"),
        ]),
        vec![
            child(
                "by-repo",
                "PeriodComparisonBar",
                props(&[("title", "저장소별 커밋")]),
                bindings(&[
                    ("primary", "$queries.q1"),
                    ("series", "$queries.q1.groupedSeries"),
                ]),
            ),
            child(
                "sleep",
                "MetricStatCard",
                props(&[("title", "일평균 수면")]),
                bindings(&[("primary", "$queries.q2")]),
            ),
            child(
                "steps",
                "MetricStatCard",
                props(&[("title", "일평균 걸음")]),
                bindings(&[("primary", "$queries.q3")]),
            ),
        ],
    )
}
