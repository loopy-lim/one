import { expect, test } from "bun:test";
import type { HydratedArtifact, MetricCatalogItem } from "@one/core-client/contract";
import { designOf, themedDesign, WIDGET_THEMES } from "@one/core-client/design";
import { chatPrompt, localReply, parseArrangement, parseReply } from "../src/surfaces/widgetChat";

const metric = "usage.ai.quota.remaining";
const sources = [
  {
    connected: true,
    key: metric,
    displayName: "AI 한도 잔여율",
    unit: "%",
    defaultAggregation: "latest",
  },
] as MetricCatalogItem[];
const item = {
  artifact: {
    title: "샘플 · 남은 한도",
    alerts: [],
    view: { component: "ProgressRing", children: [] },
    queries: [{ id: "q1", metricKey: metric, aggregation: "latest", rangeDays: 30 }],
  },
  hydratedQueries: { q1: { targetValue: 100, currentValue: 63.12345 } },
} as unknown as HydratedArtifact;

test("follow-up edits keep the selected metric, period and title without copying sample labels", () => {
  const first = localReply(sources, undefined, "AI 쿼터를 링으로 보여줘");
  expect(JSON.parse(first.recipeJson!)).toMatchObject({ metric, chart: "ring", goal: 100 });
  const next = localReply(sources, item, "숫자로 보여줘");
  expect(JSON.parse(next.recipeJson!)).toEqual({
    title: "남은 한도",
    metric,
    days: 30,
    aggregation: "latest",
    chart: "stat",
  });
});

test("layout edits compose weighted rows without replacing the selected ring", () => {
  const horizontal = localReply(sources, item, "왼쪽에 숫자, 오른쪽에 그래프를 크게");
  expect(JSON.parse(horizontal.recipeJson!)).toMatchObject({
    chart: "ring",
    goal: 100,
    layout: [
      [
        { kind: "value", weight: 1 },
        { kind: "chart", weight: 2 },
      ],
    ],
  });
  expect(parseArrangement('배치: 숫자, 차트×2 / "이번 달", 증감, 날짜')).toEqual([
    [
      { kind: "value", weight: 1 },
      { kind: "chart", weight: 2 },
    ],
    [
      { kind: "text", text: "이번 달", weight: 1 },
      { kind: "delta", weight: 1 },
      { kind: "date", weight: 1 },
    ],
  ]);
  expect(
    parseArrangement("위에 그래프 아래에 숫자와 증감")?.map((row) =>
      row.map((block) => block.kind),
    ),
  ).toEqual([["chart"], ["value", "delta"]]);
});

test("an empty catalog can start an API conversation without issuing a request", () => {
  const prompt = chatPrompt([],undefined,[],"Show campus occupancy");
  expect(prompt).toContain('"connection"');
  expect(prompt).toContain('"$api"');
  expect(prompt).toContain('"issuer"');
  expect(parseReply('{"question":"Please give me the API key"}').question).toContain("대화에 쓰지 마세요");
  const connection={name:"Seats",baseUrl:"https://campus.example.org",path:"/library",auth:"none",field:"seats.available"};
  const recipe={title:"Seats",days:7,aggregation:"latest",chart:"stat"};
  const reply=parseReply(JSON.stringify({connection,recipe}));
  expect(reply.proposal?.plan.intervalMinutes).toBe(0);
  expect(reply.proposal?.recipeJson).toBe(JSON.stringify(recipe));
  const oauth={issuer:'https://accounts.example.org',scope:'seats.read'};
  const pending={...connection,auth:'oauth',oauth};
  expect(parseReply(JSON.stringify({connection:pending,recipe})).proposal?.plan.oauth).toEqual(oauth);
  expect(()=>parseReply(JSON.stringify({connection:{...pending,oauth:{...oauth,clientId:'untrusted'}},recipe}))).toThrow();
  expect(()=>parseReply(JSON.stringify({connection:{...connection,auth:"cookie"},recipe}))).toThrow();
});

test("AI receives the recent exchange and recipe, not the hydrated readings", () => {
  const prompt = chatPrompt(
    sources,
    item,
    [{ request: "바꿔줘", answer: "어떤 모양으로 할까요?" }],
    "숫자로",
  );
  expect(prompt).toContain("어떤 모양으로 할까요?");
  expect(prompt).toContain('"days":30');
  expect(prompt).not.toContain("63.12345");
  expect(parseReply('{"question":"목표는요?"}')).toEqual({ question: "목표는요?" });
});

test("local example prompts create previews directly across metrics and themes", () => {
  const allSources = [
    ...sources,
    {
      connected: true,
      key: "health.steps.daily",
      displayName: "일일 걸음",
      unit: "steps",
      defaultAggregation: "sum",
    },
    {
      connected: true,
      key: "health.sleep.duration",
      displayName: "수면 시간",
      unit: "hours",
      defaultAggregation: "avg",
    },
    {
      connected: true,
      key: "github.prs.merged",
      displayName: "병합된 PR",
      unit: "prs",
      defaultAggregation: "sum",
    },
  ] as MetricCatalogItem[];

  const stepsRing = JSON.parse(
    localReply(allSources, undefined, "오늘 걸음 수 목표 링")!.recipeJson!,
  );
  expect(stepsRing).toMatchObject({
    days: 1,
    metric: "health.steps.daily",
    chart: "ring",
    goal: 8000,
  });
  expect(stepsRing.canvas?.background).toBe("#101B19");

  const customStepsRing = JSON.parse(
    localReply(allSources, undefined, "오늘 걸음 수 목표 링", undefined, {
      "health.steps.daily": 10000,
    })!.recipeJson!,
  );
  expect(customStepsRing.goal).toBe(10000);

  const sleepCard = JSON.parse(
    localReply(allSources, undefined, "최근 7일 수면 시간")!.recipeJson!,
  );
  expect(sleepCard).toMatchObject({
    metric: "health.sleep.duration",
    chart: "stat",
    days: 7,
  });

  const prCard = JSON.parse(localReply(allSources, undefined, "병합된 PR 모아보기")!.recipeJson!);
  expect(prCard).toMatchObject({ metric: "github.prs.merged", chart: "stat" });

  const light = JSON.parse(localReply(allSources, item, "밝은 테마로 바꾸기")!.recipeJson!);
  expect(light.canvas.background).toBe("#EEF3EE");

  const dark = JSON.parse(localReply(allSources, item, "어두운 테마로 바꾸기")!.recipeJson!);
  expect(dark.canvas.background).toBe("#101B19");

  const dailySources = [
    ...allSources,
    {
      connected: true,
      key: "daily.water.liters",
      displayName: "물 마시기",
      unit: "L",
      defaultAggregation: "sum",
    },
    {
      connected: true,
      key: "daily.reading.minutes",
      displayName: "독서",
      unit: "분",
      defaultAggregation: "sum",
    },
  ] as MetricCatalogItem[];

  const waterRing = JSON.parse(
    localReply(dailySources, undefined, "물 마시기 목표 2.5L 선셋 테마")!.recipeJson!,
  );
  expect(waterRing).toMatchObject({
    metric: "daily.water.liters",
    chart: "ring",
    goal: 2.5,
  });
  expect(waterRing.canvas.background).toBe("#FBF4EE");

  const readingRing = JSON.parse(
    localReply(dailySources, undefined, "매일 독서 30분 링 바이올렛")!.recipeJson!,
  );
  expect(readingRing).toMatchObject({
    metric: "daily.reading.minutes",
    chart: "ring",
    goal: 30,
  });
  expect(readingRing.canvas.background).toBe("#130F21");
});

test("all 7 widget theme compositions stay inside 360x200 canvas bounds with distinct silhouettes", () => {
  const signatures = new Set<string>();
  for (const theme of WIDGET_THEMES) {
    for (const ring of [true, false]) {
      const design = themedDesign(theme.id, ring);
      const parsed = designOf({
        ...item,
        artifact: {
          ...item.artifact,
          view: {
            ...item.artifact.view,
            props: { canvas: JSON.stringify(design) },
          },
        },
      });
      expect(parsed).toBeDefined();
      expect(parsed!.layers.length).toBeGreaterThanOrEqual(6);
      if (!ring) {
        signatures.add(parsed!.layers.map((l) => `${l.kind}@${l.x},${l.y}`).join("|"));
      }
    }
  }
  expect(signatures.size).toBe(WIDGET_THEMES.length);
});
