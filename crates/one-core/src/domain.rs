use crate::types::MetricCatalogItem;

pub const COMMITS: &str = "github.commits.daily";
pub const PRS: &str = "github.prs.merged";
pub const SLEEP: &str = "health.sleep.duration";
pub const STEPS: &str = "health.steps.daily";
pub const API_COST: &str = "usage.api.cost.daily";
pub const QUOTA_LEFT: &str = "usage.ai.quota.remaining";
pub const WATER: &str = "daily.water.liters";
pub const READING: &str = "daily.reading.minutes";
pub const FOCUS: &str = "daily.focus.minutes";
pub const COFFEE: &str = "daily.coffee.cups";
pub const HABIT: &str = "daily.habit.done";

pub(crate) const DAILY_ALERT_LIMIT: u32 = 3;
pub(crate) const WEEKLY_PROPOSAL_LIMIT: u32 = 3;
pub(crate) const DEFAULT_ANOMALY_THRESHOLD: f64 = 2.0;
pub(crate) const ALERT_COOLDOWN_HOURS: u32 = 24;
pub(crate) const ANOMALY_BASELINE_DAYS: u32 = 14;
pub(crate) const CROSS_DOMAIN_MIN_DAYS: u32 = 14;
pub(crate) const CROSS_DOMAIN_MIN_ABS_R: f64 = 0.45;
pub(crate) const MATURITY_MIN_DAYS: u32 = 7;
pub(crate) const STEPS_GOAL: f64 = 8000.0;
pub(crate) const WATER_GOAL: f64 = 2.0;
pub(crate) const READING_GOAL: f64 = 30.0;
pub(crate) const NEW_GROUP_WINDOW_DAYS: i64 = 3;

pub(crate) const COMPILER_MODES: [&str; 3] = ["managed", "local", "byok"];
pub(crate) const COMPILER_RUN_TRIGGERS: [&str; 2] = ["auto", "manual"];
pub(crate) const COMPILER_RUN_OUTCOMES: [&str; 3] = ["accepted", "rejected", "failed"];
pub(crate) const SIGNAL_MODES: [&str; 6] = [
    "cobalt",
    "emerald",
    "coral",
    "violet",
    "amber",
    "monochrome",
];
pub(crate) const DEFAULT_SIGNAL_MODE: &str = "cobalt";

pub(crate) const AUTO_ADD_APPEND_SERIES: &str = "append_series";
pub(crate) const AUTO_ADD_PROPOSE_PATCH: &str = "propose_patch";
pub(crate) const AUTO_ADD_MANUAL: &str = "manual";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Status {
    Proposed,
    Active,
    PatchPending,
    Archived,
}

impl Status {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "proposed" => Some(Self::Proposed),
            "active" => Some(Self::Active),
            "patch_pending" => Some(Self::PatchPending),
            "archived" => Some(Self::Archived),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Proposed => "proposed",
            Self::Active => "active",
            Self::PatchPending => "patch_pending",
            Self::Archived => "archived",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum SurfaceTarget {
    AppPinned,
    AppAutofeed,
    OsWidget,
}

impl SurfaceTarget {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "app_pinned" => Some(Self::AppPinned),
            "app_autofeed" => Some(Self::AppAutofeed),
            "os_widget" => Some(Self::OsWidget),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::AppPinned => "app_pinned",
            Self::AppAutofeed => "app_autofeed",
            Self::OsWidget => "os_widget",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TriggerKind {
    Capability,
    Maturity,
    CrossDomain,
    AnomalyDecay,
    Compiled,
}

impl TriggerKind {
    pub(crate) const ALL: [Self; 4] = [
        Self::Capability,
        Self::Maturity,
        Self::CrossDomain,
        Self::AnomalyDecay,
    ];

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Capability => "capability",
            Self::Maturity => "maturity",
            Self::CrossDomain => "cross_domain",
            Self::AnomalyDecay => "anomaly_decay",
            Self::Compiled => "compiled",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub(crate) enum Primitive {
    MetricStatCard,
    ProgressRing,
    TrendAgainstBaseline,
    PeriodComparisonBar,
    ActivityHeatmap,
    CorrelationScatter,
    ActionAlertBanner,
}

pub(crate) const OS_WIDGET_PRIMITIVES: [Primitive; 3] = [
    Primitive::MetricStatCard,
    Primitive::ProgressRing,
    Primitive::ActivityHeatmap,
];

impl Primitive {
    pub(crate) const ALL: [Self; 7] = [
        Self::MetricStatCard,
        Self::ProgressRing,
        Self::TrendAgainstBaseline,
        Self::PeriodComparisonBar,
        Self::ActivityHeatmap,
        Self::CorrelationScatter,
        Self::ActionAlertBanner,
    ];

    pub(crate) fn parse(value: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|primitive| primitive.as_str() == value)
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::MetricStatCard => "MetricStatCard",
            Self::ProgressRing => "ProgressRing",
            Self::TrendAgainstBaseline => "TrendAgainstBaseline",
            Self::PeriodComparisonBar => "PeriodComparisonBar",
            Self::ActivityHeatmap => "ActivityHeatmap",
            Self::CorrelationScatter => "CorrelationScatter",
            Self::ActionAlertBanner => "ActionAlertBanner",
        }
    }

    pub(crate) fn is_os_widget(self) -> bool {
        OS_WIDGET_PRIMITIVES.contains(&self)
    }

    pub(crate) fn required_bindings(self) -> &'static [&'static str] {
        match self {
            Self::MetricStatCard
            | Self::ProgressRing
            | Self::PeriodComparisonBar
            | Self::ActivityHeatmap => &["primary"],
            Self::TrendAgainstBaseline => &["primary", "baseline"],
            Self::CorrelationScatter => &["primary", "secondary"],
            Self::ActionAlertBanner => &["primary", "actions"],
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PolicyAction {
    ExceptionLabel,
    ThresholdOverride,
    RejectPattern,
    GoalTarget,
}

impl PolicyAction {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "exception_label" => Some(Self::ExceptionLabel),
            "threshold_override" => Some(Self::ThresholdOverride),
            "reject_pattern" => Some(Self::RejectPattern),
            "goal_target" => Some(Self::GoalTarget),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::ExceptionLabel => "exception_label",
            Self::ThresholdOverride => "threshold_override",
            Self::RejectPattern => "reject_pattern",
            Self::GoalTarget => "goal_target",
        }
    }

    pub(crate) fn parameter_key(self) -> &'static str {
        match self {
            Self::ExceptionLabel => "reason",
            Self::ThresholdOverride => "threshold",
            Self::RejectPattern => "pair",
            Self::GoalTarget => "targetValue",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Source {
    Github,
    HealthConnect,
    HealthKit,
    Usage,
    Daily,
}

impl Source {
    pub(crate) fn parse(value: &str) -> Option<Self> {
        match value {
            "github" => Some(Self::Github),
            "health_connect" => Some(Self::HealthConnect),
            "healthkit" => Some(Self::HealthKit),
            "usage" => Some(Self::Usage),
            "daily" => Some(Self::Daily),
            _ => None,
        }
    }

    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Github => "github",
            Self::HealthConnect => "health_connect",
            Self::HealthKit => "healthkit",
            Self::Usage => "usage",
            Self::Daily => "daily",
        }
    }

    pub(crate) fn label(self) -> &'static str {
        match self {
            Self::Github => "GitHub",
            Self::HealthConnect => "Health Connect",
            Self::HealthKit => "HealthKit",
            Self::Usage => "API 사용량",
            Self::Daily => "일상 기록",
        }
    }

    pub(crate) fn metric_keys(self) -> &'static [&'static str] {
        match self {
            Self::Github => &[COMMITS, PRS],
            Self::HealthConnect | Self::HealthKit => &[SLEEP, STEPS],
            Self::Usage => &[API_COST, QUOTA_LEFT],
            Self::Daily => &[WATER, READING, FOCUS, COFFEE, HABIT],
        }
    }
}

struct SeedMetric {
    key: &'static str,
    domain: &'static str,
    source: &'static str,
    display_name: &'static str,
    kind: &'static str,
    unit: &'static str,
    default_aggregation: &'static str,
    dimensions: &'static [&'static str],
    recommended_primitives: &'static [&'static str],
}

const SEED_METRICS: [SeedMetric; 11] = [
    SeedMetric {
        key: WATER,
        domain: "daily",
        source: "daily",
        display_name: "물 마시기",
        kind: "counter",
        unit: "L",
        default_aggregation: "sum",
        dimensions: &[],
        recommended_primitives: &["ProgressRing", "MetricStatCard", "ActivityHeatmap"],
    },
    SeedMetric {
        key: READING,
        domain: "daily",
        source: "daily",
        display_name: "독서",
        kind: "duration",
        unit: "분",
        default_aggregation: "sum",
        dimensions: &[],
        recommended_primitives: &["ProgressRing", "ActivityHeatmap", "MetricStatCard"],
    },
    SeedMetric {
        key: FOCUS,
        domain: "daily",
        source: "daily",
        display_name: "집중 시간",
        kind: "duration",
        unit: "분",
        default_aggregation: "sum",
        dimensions: &[],
        recommended_primitives: &["MetricStatCard", "ProgressRing", "TrendAgainstBaseline"],
    },
    SeedMetric {
        key: COFFEE,
        domain: "daily",
        source: "daily",
        display_name: "커피",
        kind: "counter",
        unit: "잔",
        default_aggregation: "sum",
        dimensions: &[],
        recommended_primitives: &["MetricStatCard", "ActivityHeatmap"],
    },
    SeedMetric {
        key: HABIT,
        domain: "daily",
        source: "daily",
        display_name: "오늘의 습관",
        kind: "counter",
        unit: "회",
        default_aggregation: "sum",
        dimensions: &[],
        recommended_primitives: &["ActivityHeatmap", "ProgressRing", "MetricStatCard"],
    },
    SeedMetric {
        key: API_COST,
        domain: "finance",
        source: "usage",
        display_name: "일일 API 비용",
        kind: "gauge",
        unit: "USD",
        default_aggregation: "latest",
        dimensions: &[],
        recommended_primitives: &["MetricStatCard", "TrendAgainstBaseline"],
    },
    SeedMetric {
        key: QUOTA_LEFT,
        domain: "finance",
        source: "usage",
        display_name: "AI 한도 잔여율",
        kind: "gauge",
        unit: "%",
        default_aggregation: "latest",
        dimensions: &[],
        recommended_primitives: &["ProgressRing", "MetricStatCard"],
    },
    SeedMetric {
        key: COMMITS,
        domain: "dev",
        source: "github",
        display_name: "일일 커밋",
        kind: "counter",
        unit: "commits",
        default_aggregation: "sum",
        dimensions: &["repo"],
        recommended_primitives: &[
            "MetricStatCard",
            "PeriodComparisonBar",
            "ActivityHeatmap",
            "TrendAgainstBaseline",
        ],
    },
    SeedMetric {
        key: PRS,
        domain: "dev",
        source: "github",
        display_name: "병합된 PR",
        kind: "counter",
        unit: "prs",
        default_aggregation: "sum",
        dimensions: &["repo"],
        recommended_primitives: &["MetricStatCard", "PeriodComparisonBar"],
    },
    SeedMetric {
        key: SLEEP,
        domain: "health",
        source: "health_connect",
        display_name: "수면 시간",
        kind: "duration",
        unit: "hours",
        default_aggregation: "avg",
        dimensions: &["stage"],
        recommended_primitives: &["MetricStatCard", "ProgressRing", "TrendAgainstBaseline"],
    },
    SeedMetric {
        key: STEPS,
        domain: "health",
        source: "health_connect",
        display_name: "일일 걸음",
        kind: "counter",
        unit: "steps",
        default_aggregation: "sum",
        dimensions: &["activity"],
        recommended_primitives: &["ProgressRing", "ActivityHeatmap", "TrendAgainstBaseline"],
    },
];

pub(crate) fn catalog_seed() -> Vec<MetricCatalogItem> {
    SEED_METRICS
        .iter()
        .map(|seed| MetricCatalogItem {
            key: seed.key.to_string(),
            domain: seed.domain.to_string(),
            source: seed.source.to_string(),
            display_name: seed.display_name.to_string(),
            kind: seed.kind.to_string(),
            unit: seed.unit.to_string(),
            default_aggregation: seed.default_aggregation.to_string(),
            dimensions: strings(seed.dimensions),
            recommended_primitives: strings(seed.recommended_primitives),
            connected: false,
            first_synced_at: None,
            sample_days: 0,
            sample_count: 0,
        })
        .collect()
}

fn strings(values: &[&str]) -> Vec<String> {
    values.iter().map(|value| (*value).to_string()).collect()
}

pub(crate) fn unit_label(unit: &str) -> &str {
    match unit {
        "commits" => "커밋",
        "prs" => "PR",
        "hours" => "시간",
        "steps" => "걸음",
        other => other,
    }
}

pub(crate) fn format_value(value: f64) -> String {
    format!("{value:.2}")
        .trim_end_matches('0')
        .trim_end_matches('.')
        .to_owned()
}
