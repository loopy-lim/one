import type { HydratedArtifact, HydratedQueryResult } from "./contract";
import { dailyMetricByKey } from "./daily";
import { WIDGET_THEMES, type Design, type Layer } from "./design";
import { measurement } from "./metricDisplay";

export function dailyGoal(item: HydratedArtifact, query: HydratedQueryResult) {
  const { view, queries } = item.artifact;
  const target = query.targetValue;
  if (
    view.component !== "ProgressRing" ||
    view.props.canvas ||
    view.props.layout ||
    view.children.length ||
    queries.length !== 1 ||
    queries[0]?.aggregation !== "latest" ||
    dailyMetricByKey(query.metricKey)?.chart !== "ring" ||
    !target ||
    target <= 0
  )
    return;

  const value = query.currentValue;
  const phase = value >= target ? "complete" : value > 0 ? "progress" : "start";
  const goal = measurement(target, query.unit);
  const recorded = new Map(query.timeSeries.map((point) => [point.date, point.value]));
  const week = query.dailyCounts.slice(-7).map(({ date }) => {
    const amount = recorded.get(date);
    return { date, amount, fraction: Math.min(1, (amount ?? 0) / target) };
  });
  const recordedDays = week.filter((day) => day.amount !== undefined).length;
  const completedDays = week.filter((day) => day.fraction === 1).length;
  return {
    phase,
    fraction: Math.min(1, value / target),
    percent: Math.min(phase === "complete" ? 100 : 99, Math.round((100 * value) / target)),
    date: week.at(-1)?.date,
    headline: phase === "start" ? goal : measurement(value, query.unit),
    caption:
      phase === "start" ? "오늘 목표" : phase === "complete" ? "오늘 목표 달성" : `목표 ${goal}`,
    detail:
      phase === "start"
        ? `현재 ${measurement(value, query.unit)}`
        : phase === "complete"
          ? `목표 ${goal}`
          : `${measurement(target - value, query.unit)} 남음`,
    history: week.length === 7 && recordedDays >= 3 ? { week, completedDays } : undefined,
  } as const;
}

export type DailyGoal = NonNullable<ReturnType<typeof dailyGoal>>;

export function homeGoalDesign(state: DailyGoal): Design {
  const theme = WIDGET_THEMES.find((theme) => theme.id === "midnight")!;
  const { ink, accent, muted, divider, bar } = theme;
  const { history, phase } = state;
  const y = history ? 10 : 38;
  const layers: Layer[] = [
    {
      kind: "text",
      text: [state.date?.slice(5).replace("-", "/"), state.caption.replace("오늘 ", "")]
        .filter(Boolean)
        .join(" · "),
      x: 20,
      y,
      w: 190,
      h: 25,
      color: accent,
      bold: true,
    },
    { kind: "text", text: state.headline, x: 18, y: y + 27, w: 190, h: 60, color: ink, bold: true },
    { kind: "text", text: state.detail, x: 20, y: y + 90, w: 195, h: 24, color: ink },
    { kind: "ring", x: 222, y, w: 116, h: 116, color: accent },
    {
      kind: "text",
      text: phase === "complete" ? "완료" : `${state.percent}%`,
      x: 257,
      y: y + 44,
      w: 68,
      h: 28,
      color: ink,
      bold: true,
    },
  ];
  if (history) {
    layers.push({
      kind: "text",
      text: `최근 7일 · ${history.completedDays}일 달성`,
      x: 20,
      y: 148,
      w: 155,
      h: 24,
      color: muted,
    });
    history.week.forEach(({ fraction }, index) => {
      const x = 188 + index * 22;
      layers.push({ kind: "rect", x, y: 137, w: 15, h: 44, radius: 5, color: divider });
      if (fraction > 0) {
        const h = Math.max(2, fraction * 44);
        layers.push({
          kind: "rect",
          x,
          y: 181 - h,
          w: 15,
          h,
          radius: 5,
          color: fraction === 1 ? accent : bar,
        });
      }
    });
  }
  return { background: theme.background, layers };
}
