use std::collections::{BTreeMap, btree_map::Entry};

use chrono::{Duration, NaiveDate};
use unikit_bridge::Result;

use crate::domain::{
    ALERT_COOLDOWN_HOURS, ANOMALY_BASELINE_DAYS, API_COST, AUTO_ADD_APPEND_SERIES, AUTO_ADD_MANUAL,
    AUTO_ADD_PROPOSE_PATCH, COMMITS, CROSS_DOMAIN_MIN_ABS_R, CROSS_DOMAIN_MIN_DAYS, HABIT,
    MATURITY_MIN_DAYS, Primitive, QUOTA_LEFT, READING, READING_GOAL, SLEEP, STEPS, STEPS_GOAL,
    Source, Status, SurfaceTarget, TriggerKind, WATER, WATER_GOAL,
};
use crate::engine::{BudgetGate, Engine, ProposalOutcome};
use crate::hash::stable_id;
use crate::runtime;
use crate::stats::Aggregation;
use crate::stats::{pearson, z_score};
use crate::templates;
use crate::types::{
    A2UINode, AlertConditionSpec, DimensionFilter, GrowthArtifact, MetricCatalogItem,
    MetricQuerySpec, TriggerEvaluation,
};

pub(crate) fn run_all(engine: &mut Engine) -> Result<Vec<TriggerEvaluation>> {
    Ok(vec![
        capability(engine)?,
        maturity(engine)?,
        cross_domain(engine)?,
        anomaly_decay(engine)?,
    ])
}

struct Draft {
    id: String,
    trigger: TriggerKind,
    gate: BudgetGate,
    status: Status,
    target: SurfaceTarget,
    version: u32,
    slot_order: Option<u32>,
    parent_artifact_id: Option<String>,
    title: String,
    rationale: String,
    queries: Vec<MetricQuerySpec>,
    view: A2UINode,
    alerts: Vec<AlertConditionSpec>,
    auto_add_policy: &'static str,
}

struct DraftBody {
    title: String,
    rationale: String,
    queries: Vec<MetricQuerySpec>,
    view: A2UINode,
    auto_add_policy: &'static str,
}

impl Draft {
    fn proposal(id: String, trigger: TriggerKind, gate: BudgetGate, body: DraftBody) -> Self {
        Self {
            id,
            trigger,
            gate,
            status: Status::Proposed,
            target: SurfaceTarget::AppAutofeed,
            version: 1,
            slot_order: None,
            parent_artifact_id: None,
            title: body.title,
            rationale: body.rationale,
            queries: body.queries,
            view: body.view,
            alerts: Vec::new(),
            auto_add_policy: body.auto_add_policy,
        }
    }

    fn into_artifact(self, today: NaiveDate) -> GrowthArtifact {
        GrowthArtifact {
            id: self.id,
            version: self.version,
            status: self.status.as_str().to_string(),
            target: self.target.as_str().to_string(),
            slot_order: self.slot_order,
            title: self.title,
            rationale: self.rationale,
            queries: self.queries,
            view: self.view,
            alerts: self.alerts,
            auto_add_policy: self.auto_add_policy.to_string(),
            parent_artifact_id: self.parent_artifact_id,
            created_at: today.to_string(),
            confirmed_at: None,
        }
    }
}

fn query(id: &str, metric_key: &str, aggregation: Aggregation, range_days: u32) -> MetricQuerySpec {
    MetricQuerySpec {
        id: id.to_string(),
        metric_key: metric_key.to_string(),
        aggregation: aggregation.as_str().to_string(),
        range_days,
        group_by: None,
        dimension_filter: None,
    }
}

fn grouped(mut spec: MetricQuerySpec, field: &str) -> MetricQuerySpec {
    spec.group_by = Some(field.to_string());
    spec.dimension_filter = Some(DimensionFilter {
        field: field.to_string(),
        mode: "all".to_string(),
        limit: None,
        values: Vec::new(),
    });
    spec
}

fn evaluation(kind: TriggerKind, proposed: Vec<String>, reasons: Vec<String>) -> TriggerEvaluation {
    TriggerEvaluation {
        kind: kind.as_str().to_string(),
        fired: !proposed.is_empty(),
        reason: if reasons.is_empty() {
            "변화 없음".to_string()
        } else {
            reasons.join(" · ")
        },
        proposed_artifact_ids: proposed,
    }
}

fn starters(source: Source) -> Vec<Draft> {
    if source == Source::Daily {
        return vec![
            Draft::proposal(
                stable_id("ring", &[WATER]),
                TriggerKind::Capability,
                BudgetGate::Exempt,
                DraftBody {
                    title: "오늘 물 마시기".into(),
                    rationale: "하루 2L 목표 대비 오늘 마신 물의 양을 보여줍니다.".into(),
                    queries: vec![query("q1", WATER, Aggregation::Latest, 7)],
                    view: templates::progress_ring("물 마시기", "L", WATER_GOAL),
                    auto_add_policy: AUTO_ADD_MANUAL,
                },
            ),
            Draft::proposal(
                stable_id("ring", &[READING]),
                TriggerKind::Capability,
                BudgetGate::Exempt,
                DraftBody {
                    title: "오늘 독서".into(),
                    rationale: "하루 30분 독서 목표와 최근 7일 기록입니다.".into(),
                    queries: vec![query("q1", READING, Aggregation::Latest, 7)],
                    view: templates::progress_ring("독서", "분", READING_GOAL),
                    auto_add_policy: AUTO_ADD_MANUAL,
                },
            ),
            Draft::proposal(
                stable_id("heatmap", &[HABIT]),
                TriggerKind::Capability,
                BudgetGate::Exempt,
                DraftBody {
                    title: "습관 달력".into(),
                    rationale: "최근 30일 습관 체크 기록을 달력으로 보여줍니다.".into(),
                    queries: vec![query("q1", HABIT, Aggregation::Sum, 30)],
                    view: templates::heatmap("습관 달력", "회"),
                    auto_add_policy: AUTO_ADD_MANUAL,
                },
            ),
        ];
    }
    if source == Source::Usage {
        return vec![
            Draft::proposal(
                stable_id("stat", &[API_COST]),
                TriggerKind::Capability,
                BudgetGate::Exempt,
                DraftBody {
                    title: "일일 API 비용".into(),
                    rationale: "최근 7일간 API 비용과 마지막 기록일의 비용을 표시합니다.".into(),
                    queries: vec![query("q1", API_COST, Aggregation::Latest, 7)],
                    view: templates::stat_card("일일 API 비용", "USD"),
                    auto_add_policy: AUTO_ADD_MANUAL,
                },
            ),
            Draft::proposal(
                stable_id("ring", &[QUOTA_LEFT]),
                TriggerKind::Capability,
                BudgetGate::Exempt,
                DraftBody {
                    title: "AI 잔여 한도".into(),
                    rationale: "마지막으로 확인한 AI 사용 한도 중 남은 비율입니다.".into(),
                    queries: vec![query("q1", QUOTA_LEFT, Aggregation::Latest, 7)],
                    view: templates::progress_ring("AI 잔여 한도", "%", 100.0),
                    auto_add_policy: AUTO_ADD_MANUAL,
                },
            ),
        ];
    }
    if source == Source::Github {
        let card = Draft::proposal(
            stable_id("stat", &[COMMITS]),
            TriggerKind::Capability,
            BudgetGate::Exempt,
            DraftBody {
                title: "커밋 현황".to_string(),
                rationale: "GitHub 연결 · 오늘 커밋과 최근 7일 추이를 한눈에".to_string(),
                queries: vec![query("q1", COMMITS, Aggregation::Latest, 7)],
                view: templates::stat_card("커밋 현황", "commits"),
                auto_add_policy: AUTO_ADD_PROPOSE_PATCH,
            },
        );
        let bar = Draft::proposal(
            stable_id("bar", &[COMMITS, "repo"]),
            TriggerKind::Capability,
            BudgetGate::Exempt,
            DraftBody {
                title: "레포지토리별 커밋".to_string(),
                rationale:
                    "레포별 최근 7일 커밋 비교 · 새 레포가 생기면 막대가 자동으로 추가됩니다"
                        .to_string(),
                queries: vec![grouped(query("q1", COMMITS, Aggregation::Sum, 7), "repo")],
                view: templates::period_bar("레포지토리별 커밋", "commits"),
                auto_add_policy: AUTO_ADD_APPEND_SERIES,
            },
        );
        let heatmap = Draft::proposal(
            stable_id("heatmap", &[COMMITS]),
            TriggerKind::Capability,
            BudgetGate::Exempt,
            DraftBody {
                title: "커밋 히트맵".to_string(),
                rationale: "최근 30일 커밋 밀도".to_string(),
                queries: vec![query("q1", COMMITS, Aggregation::Sum, 30)],
                view: templates::heatmap("커밋 히트맵", "commits"),
                auto_add_policy: AUTO_ADD_MANUAL,
            },
        );
        return vec![card, bar, heatmap];
    }
    let card = Draft::proposal(
        stable_id("stat", &[SLEEP]),
        TriggerKind::Capability,
        BudgetGate::Exempt,
        DraftBody {
            title: "수면 시간".to_string(),
            rationale: "Health Connect 연결 · 최근 수면 시간과 7일 평균".to_string(),
            queries: vec![query("q1", SLEEP, Aggregation::Latest, 7)],
            view: templates::stat_card("수면 시간", "hours"),
            auto_add_policy: AUTO_ADD_PROPOSE_PATCH,
        },
    );
    let ring = Draft::proposal(
        stable_id("ring", &[STEPS]),
        TriggerKind::Capability,
        BudgetGate::Exempt,
        DraftBody {
            title: "일일 걸음 목표".to_string(),
            rationale: "하루 8,000보 목표 진행률".to_string(),
            queries: vec![query("q1", STEPS, Aggregation::Latest, 7)],
            view: templates::progress_ring("일일 걸음", "steps", STEPS_GOAL),
            auto_add_policy: AUTO_ADD_MANUAL,
        },
    );
    vec![card, ring]
}

fn capability(engine: &mut Engine) -> Result<TriggerEvaluation> {
    let catalog = engine.store.catalog()?;
    let is_connected = |source: Source| {
        catalog
            .iter()
            .any(|metric| metric.connected && source.metric_keys().contains(&metric.key.as_str()))
    };
    let source_label = |source: Source| {
        catalog
            .iter()
            .find(|metric| source.metric_keys().contains(&metric.key.as_str()))
            .and_then(|metric| Source::parse(&metric.source))
            .map_or(source.label(), |connected| connected.label())
    };
    let mut proposed = Vec::new();
    let mut reasons = Vec::new();
    for source in [
        Source::Daily,
        Source::Github,
        Source::HealthConnect,
        Source::Usage,
    ] {
        let label = source_label(source);
        if !is_connected(source) {
            reasons.push(format!("{label} 미연결"));
            continue;
        }
        let mut created = Vec::new();
        for draft in starters(source) {
            let id = draft.id.clone();
            let outcome = engine.propose(
                draft.gate.clone(),
                draft.trigger,
                draft.into_artifact(engine.today()),
            )?;
            if outcome == ProposalOutcome::Proposed {
                created.push(id);
            }
        }
        if created.is_empty() {
            reasons.push(format!("{label} 시작 위젯 이미 제안됨"));
        } else {
            reasons.push(format!("{label} 연결 → 시작 위젯 {}개 제안", created.len()));
            proposed.extend(created);
        }
    }
    Ok(evaluation(TriggerKind::Capability, proposed, reasons))
}

fn maturity(engine: &mut Engine) -> Result<TriggerEvaluation> {
    let mut proposed = Vec::new();
    let mut reasons = Vec::new();
    for parent in engine.store.artifacts()? {
        if parent.status != Status::Active.as_str()
            || parent.view.component != Primitive::MetricStatCard.as_str()
        {
            continue;
        }
        let Some(metric_key) = parent.queries.first().map(|spec| spec.metric_key.clone()) else {
            continue;
        };
        let metric = engine.catalog_item(&metric_key)?;
        let days = engine.store.sample_days(&metric_key)?;
        if days < MATURITY_MIN_DAYS {
            reasons.push(format!(
                "{} {}일 누적 ({}일 미만)",
                metric.display_name, days, MATURITY_MIN_DAYS
            ));
            continue;
        }
        let draft = patch_draft(&parent, &metric, days);
        let id = draft.id.clone();
        let outcome = engine.propose(
            draft.gate.clone(),
            draft.trigger,
            draft.into_artifact(engine.today()),
        )?;
        match outcome {
            ProposalOutcome::Proposed => {
                reasons.push(format!(
                    "{} {}일 누적 → TrendAgainstBaseline 업그레이드 제안",
                    metric.display_name, days
                ));
                proposed.push(id);
            }
            ProposalOutcome::Duplicate => {
                reasons.push(format!("{} 업그레이드 이미 제안됨", metric.display_name))
            }
            ProposalOutcome::Blocked(reason) => {
                reasons.push(format!("{}: {reason}", metric.display_name))
            }
        }
    }
    if reasons.is_empty() {
        reasons.push("활성 MetricStatCard 없음".to_string());
    }
    Ok(evaluation(TriggerKind::Maturity, proposed, reasons))
}

fn patch_draft(parent: &GrowthArtifact, metric: &MetricCatalogItem, days: u32) -> Draft {
    let title = format!("{} 추이 (베이스라인 대비)", metric.display_name);
    let mut draft = Draft::proposal(
        stable_id(
            "patch",
            &[&parent.id, Primitive::TrendAgainstBaseline.as_str()],
        ),
        TriggerKind::Maturity,
        BudgetGate::WeeklyLimited,
        DraftBody {
            title: title.clone(),
            rationale: format!(
                "{} 데이터 {}일 누적 · 이동 평균 베이스라인 대비 추이로 업그레이드",
                metric.display_name, days
            ),
            queries: vec![query("q1", &metric.key, Aggregation::Latest, 14)],
            view: templates::trend(&title, &metric.unit),
            auto_add_policy: AUTO_ADD_PROPOSE_PATCH,
        },
    );
    draft.status = Status::PatchPending;
    draft.target = SurfaceTarget::parse(&parent.target).unwrap_or(SurfaceTarget::AppPinned);
    draft.version = parent.version + 1;
    draft.parent_artifact_id = Some(parent.id.clone());
    draft
}

fn cross_domain(engine: &mut Engine) -> Result<TriggerEvaluation> {
    let catalog = engine.store.catalog()?;
    let connected: Vec<&MetricCatalogItem> =
        catalog.iter().filter(|metric| metric.connected).collect();
    let mut pairs = Vec::new();
    for (index, first) in connected.iter().enumerate() {
        for second in connected.iter().skip(index + 1) {
            if first.domain != second.domain {
                pairs.push(ordered_pair(first, second));
            }
        }
    }
    pairs.sort_by(|a, b| {
        (a.0.key.as_str(), a.1.key.as_str()).cmp(&(b.0.key.as_str(), b.1.key.as_str()))
    });
    let mut proposed = Vec::new();
    let mut reasons = Vec::new();
    let mut series = BTreeMap::new();
    for (x, y) in pairs {
        let pair_label = format!("{}×{}", x.display_name, y.display_name);
        if x.sample_days < CROSS_DOMAIN_MIN_DAYS || y.sample_days < CROSS_DOMAIN_MIN_DAYS {
            reasons.push(format!(
                "{pair_label} 데이터 부족 ({}일 미만)",
                CROSS_DOMAIN_MIN_DAYS
            ));
            continue;
        }
        let today = engine.today();
        let start = today - Duration::days(i64::from(CROSS_DOMAIN_MIN_DAYS - 1));
        for metric in [x, y] {
            if let Entry::Vacant(entry) = series.entry((today, metric.key.as_str())) {
                let points = runtime::daily_points(engine, metric, None, start, today)?;
                entry.insert(points.into_iter().collect::<BTreeMap<_, _>>());
            }
        }
        let xs = &series[&(today, x.key.as_str())];
        let ys = &series[&(today, y.key.as_str())];
        let mut aligned_x = Vec::new();
        let mut aligned_y = Vec::new();
        for (day, &x_val) in xs {
            if let Some(&y_val) = ys.get(day) {
                aligned_x.push(x_val);
                aligned_y.push(y_val);
            }
        }
        if aligned_x.len() < CROSS_DOMAIN_MIN_DAYS as usize {
            reasons.push(format!(
                "{pair_label} 동시 기록 부족 ({}/{}일)",
                aligned_x.len(),
                CROSS_DOMAIN_MIN_DAYS
            ));
            continue;
        }
        let Some(r) = pearson(&aligned_x, &aligned_y) else {
            reasons.push(format!("{pair_label} 분산 없음"));
            continue;
        };
        if r.abs() < CROSS_DOMAIN_MIN_ABS_R {
            reasons.push(format!("{pair_label} 상관 약함 (r={:.2})", r));
            continue;
        }
        if engine.is_rejected(&[x.key.clone(), y.key.clone()])? {
            reasons.push(format!("{pair_label} 거절 패턴으로 차단"));
            continue;
        }
        let draft = scatter_draft(x, y, r);
        let id = draft.id.clone();
        let outcome = engine.propose(
            draft.gate.clone(),
            draft.trigger,
            draft.into_artifact(today),
        )?;
        match outcome {
            ProposalOutcome::Proposed => {
                reasons.push(format!("{pair_label} r={:.2} → CorrelationScatter 제안", r));
                proposed.push(id);
            }
            ProposalOutcome::Duplicate => reasons.push(format!("{pair_label} 이미 제안됨")),
            ProposalOutcome::Blocked(reason) => reasons.push(format!("{pair_label}: {reason}")),
        }
    }
    if reasons.is_empty() {
        reasons.push("연결된 도메인 1개 · 교차 도메인 쌍 없음".to_string());
    }
    Ok(evaluation(TriggerKind::CrossDomain, proposed, reasons))
}

fn ordered_pair<'a>(
    first: &'a MetricCatalogItem,
    second: &'a MetricCatalogItem,
) -> (&'a MetricCatalogItem, &'a MetricCatalogItem) {
    let first_is_health = first.domain == "health";
    let second_is_health = second.domain == "health";
    match (first_is_health, second_is_health) {
        (true, false) => (first, second),
        (false, true) => (second, first),
        _ if first.key <= second.key => (first, second),
        _ => (second, first),
    }
}

fn scatter_draft(x: &MetricCatalogItem, y: &MetricCatalogItem, r: f64) -> Draft {
    let title = if x.key == SLEEP && y.key == COMMITS {
        "수면 시간 대비 커밋 생산성".to_string()
    } else {
        format!("{} 대비 {}", x.display_name, y.display_name)
    };
    Draft::proposal(
        stable_id("scatter", &[&x.key, &y.key]),
        TriggerKind::CrossDomain,
        BudgetGate::WeeklyLimited,
        DraftBody {
            title: title.clone(),
            rationale: format!(
                "최근 {}일 Pearson r={:.2} · 두 도메인의 동행 관계",
                CROSS_DOMAIN_MIN_DAYS, r
            ),
            queries: vec![
                query("q1", &x.key, Aggregation::Latest, CROSS_DOMAIN_MIN_DAYS),
                query("q2", &y.key, Aggregation::Latest, CROSS_DOMAIN_MIN_DAYS),
            ],
            view: templates::scatter(&title, &x.display_name, &y.display_name),
            auto_add_policy: AUTO_ADD_MANUAL,
        },
    )
}

fn anomaly_decay(engine: &mut Engine) -> Result<TriggerEvaluation> {
    let mut proposed = Vec::new();
    let mut reasons = Vec::new();
    for metric in engine.store.catalog()? {
        if !metric.connected {
            continue;
        }
        let Some(latest_day) = engine.store.latest_day(&metric.key)? else {
            continue;
        };
        let latest = runtime::daily_points(engine, &metric, None, latest_day, latest_day)?;
        let Some(latest_value) = latest.last().map(|point| point.1) else {
            continue;
        };
        let baseline = runtime::daily_points(
            engine,
            &metric,
            None,
            latest_day - Duration::days(i64::from(ANOMALY_BASELINE_DAYS)),
            latest_day - Duration::days(1),
        )?;
        let Some(z) = z_score(latest_value, &values(&baseline)) else {
            reasons.push(format!(
                "{}: 최근 {}일 기준선 부족",
                metric.display_name, ANOMALY_BASELINE_DAYS
            ));
            continue;
        };
        let threshold = engine.anomaly_threshold(&metric.key)?;
        if z.abs() < threshold {
            reasons.push(format!("{} 정상 (|z|={:.1})", metric.display_name, z.abs()));
            continue;
        }
        if is_exception_labeled(engine, &metric.key, latest_day)? {
            reasons.push(format!("{}: 예외로 라벨됨", metric.display_name));
            continue;
        }
        if engine.is_rejected(std::slice::from_ref(&metric.key))? {
            reasons.push(format!("{}: 거절 패턴으로 차단", metric.display_name));
            continue;
        }
        let draft = alert_draft(&metric, latest_day, latest_value, z, threshold);
        let id = draft.id.clone();
        let outcome = engine.propose(
            draft.gate.clone(),
            draft.trigger,
            draft.into_artifact(engine.today()),
        )?;
        match outcome {
            ProposalOutcome::Proposed => {
                reasons.push(format!(
                    "{} z={:.1} → ActionAlertBanner 제안",
                    metric.display_name, z
                ));
                proposed.push(id);
            }
            ProposalOutcome::Duplicate => {
                reasons.push(format!("{} 오늘 이미 알림됨", metric.display_name))
            }
            ProposalOutcome::Blocked(reason) => {
                reasons.push(format!("{}: {reason}", metric.display_name))
            }
        }
    }
    if reasons.is_empty() {
        reasons.push("데이터가 있는 연결 메트릭 없음".to_string());
    }
    Ok(evaluation(TriggerKind::AnomalyDecay, proposed, reasons))
}

fn is_exception_labeled(engine: &Engine, metric_key: &str, latest_day: NaiveDate) -> Result<bool> {
    let Some(policy) =
        engine.latest_policy(crate::domain::PolicyAction::ExceptionLabel, metric_key)?
    else {
        return Ok(false);
    };
    let labeled_on = NaiveDate::parse_from_str(&policy.created_at, "%Y-%m-%d")
        .map_err(|error| unikit_bridge::UnikitError::internal(error.to_string()))?;
    Ok(latest_day <= labeled_on)
}

fn alert_draft(
    metric: &MetricCatalogItem,
    latest_day: NaiveDate,
    value: f64,
    z: f64,
    threshold: f64,
) -> Draft {
    let direction = if z < 0.0 { "급감" } else { "급증" };
    let title = format!("{} {direction} 감지", metric.display_name);
    let mut draft = Draft::proposal(
        stable_id("alert", &[&metric.key, &latest_day.to_string()]),
        TriggerKind::AnomalyDecay,
        BudgetGate::DailyAlert {
            metric_key: metric.key.clone(),
            z_score: z,
            value,
            cooldown_hours: ALERT_COOLDOWN_HOURS,
        },
        DraftBody {
            title: title.clone(),
            rationale: format!(
                "최근 값 {}{}이(가) 직전 {}일 기준선에서 |z|={:.1} 벗어남 (임계값 {:.1})",
                value, metric.unit, ANOMALY_BASELINE_DAYS, z, threshold
            ),
            queries: vec![query(
                "q1",
                &metric.key,
                Aggregation::Latest,
                ANOMALY_BASELINE_DAYS,
            )],
            view: templates::alert_banner(&title, &metric.unit),
            auto_add_policy: AUTO_ADD_MANUAL,
        },
    );
    draft.alerts = vec![AlertConditionSpec {
        id: "z-threshold".to_string(),
        query_id: "q1".to_string(),
        operator: "abs_z_gte".to_string(),
        threshold,
        cooldown_hours: ALERT_COOLDOWN_HOURS,
        enabled: true,
    }];
    draft
}

fn values(points: &[(NaiveDate, f64)]) -> Vec<f64> {
    points.iter().map(|point| point.1).collect()
}
