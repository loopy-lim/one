import type { AppSnapshot, OneEngineClient } from "./contract";
import { DAILY_METRICS } from "./daily";

export interface Starter {
  key: string;
  title: string;
  subtitle: string;
  source: "daily" | "github" | "usage" | "health_connect";
  chart: "ring" | "stat" | "calendar";
  goal?: number;
}

export const starterOptions: Starter[] = [
  ...DAILY_METRICS.map(({ key, title, subtitle, chart, defaultGoal }): Starter => ({
    key,
    title,
    subtitle,
    chart,
    source: "daily",
    goal: chart === "ring" ? defaultGoal : undefined,
  })),
  {
    key: "github.commits.daily",
    title: "GitHub 커밋",
    subtitle: "최근 7일의 커밋 수",
    source: "github",
    chart: "stat",
  },
  {
    key: "github.prs.merged",
    title: "병합된 PR",
    subtitle: "최근 7일의 병합 기록",
    source: "github",
    chart: "stat",
  },
  {
    key: "health.steps.daily",
    title: "오늘 걸음 수",
    subtitle: "하루 8,000걸음 목표",
    source: "health_connect",
    chart: "ring",
    goal: 8000,
  },
  {
    key: "health.sleep.duration",
    title: "수면 시간",
    subtitle: "최근 수면 시간과 7일 추이",
    source: "health_connect",
    chart: "stat",
  },
  {
    key: "usage.api.cost.daily",
    title: "API 비용",
    subtitle: "하루 사용 금액과 7일 추이",
    source: "usage",
    chart: "stat",
  },
  {
    key: "usage.ai.quota.remaining",
    title: "AI 잔여 한도",
    subtitle: "남은 한도 비율",
    source: "usage",
    chart: "ring",
    goal: 100,
  },
];

const components = { ring: "ProgressRing", stat: "MetricStatCard", calendar: "ActivityHeatmap" };

export function starterRecipe({ key, title, chart, goal }: Starter) {
  const calendar = chart === "calendar";
  return {
    title,
    metric: key,
    chart,
    goal,
    days: calendar ? 30 : 7,
    aggregation: calendar ? "sum" : "latest",
  };
}

export async function addStarter(
  client: OneEngineClient,
  snapshot: AppSnapshot,
  option: Starter,
  onConnected: (snapshot: AppSnapshot) => void,
) {
  const { key, source, chart, goal } = option;
  if (!snapshot.sources.some((s) => s.key === key && s.connected)) {
    if (source !== "daily") throw new Error("먼저 서비스를 연결해 주세요.");
    snapshot = await client.connectSource({ source, seedDays: 0 });
    onConnected(snapshot);
  }
  const recipe = starterRecipe(option);
  const { days, aggregation } = recipe;
  const proposal = snapshot.autoFeed.find(
    ({ artifact }) =>
      artifact.status === "proposed" &&
      artifact.queries.length === 1 &&
      artifact.queries[0]?.metricKey === key &&
      artifact.view.component === components[chart] &&
      artifact.queries[0].rangeDays === days &&
      artifact.queries[0].aggregation === aggregation &&
      !artifact.queries[0].groupBy &&
      !artifact.queries[0].dimensionFilter &&
      !artifact.view.props.canvas &&
      !artifact.view.props.layout &&
      !artifact.view.children.length &&
      (goal == null || Number(artifact.view.props.targetValue) === goal),
  );
  if (proposal) {
    const id = proposal.artifact.id;
    return { id, next: await client.confirmArtifact({ artifactId: id }) };
  }
  const saved = await client.widgetChat({
    parentId: null,
    apply: true,
    recipeJson: JSON.stringify(recipe),
  });
  return { id: saved.artifact.id, next: await client.getSnapshot({}) };
}
