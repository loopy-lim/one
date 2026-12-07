import type { GrowthArtifact } from "@one/core-client/contract";

export function compileExample(allowed: boolean, now: Date): GrowthArtifact {
  return {
    id: `lab-${now.getTime()}`,
    version: 1,
    status: "proposed",
    target: allowed ? "app_autofeed" : "os_widget",
    title: "최근 7일 커밋",
    rationale: "GitHub의 일별 커밋을 최근 7일 기준으로 확인합니다.",
    queries: [
      { id: "q_custom", metricKey: "github.commits.daily", aggregation: "sum", rangeDays: 7 },
    ],
    view: {
      id: "summary",
      component: allowed ? "MetricStatCard" : "CorrelationScatter",
      props: {},
      dataBindings: { primary: "$queries.q_custom" },
      children: [],
    },
    alerts: [],
    autoAddPolicy: "propose_widget",
    createdAt: now.toISOString(),
  };
}
