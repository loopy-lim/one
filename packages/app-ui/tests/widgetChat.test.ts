import { expect, test } from "bun:test";
import type { HydratedArtifact, MetricCatalogItem } from "@one/core-client/contract";
import { signalOf } from "@one/core-client/activity";
import { designOf, themedDesign, WIDGET_THEMES } from "@one/core-client/design";
import {
  apiDiscoveryPrompt,
  chatPrompt,
  isSimpleMetricRequest,
  localReply,
  parseArrangement,
  parseReply,
} from "../src/surfaces/widgetChat";

test("only unqualified counts use the basic preview, not comparisons or prior date filters", () => {
  expect(isSimpleMetricRequest("커밋수 정도로만 하자.")).toBe(true);
  expect(isSimpleMetricRequest("GitHub 커밋 수만 보여줘")).toBe(true);
  expect(isSimpleMetricRequest("커밋 말고 PR 수 보여줘")).toBe(false);
  expect(isSimpleMetricRequest("커밋과 PR 비교")).toBe(false);
  for (const request of ["최근 30일간 GitHub 활동", "올해 GitHub 활동 보여줘", "이번 분기 활동"]) {
    const turns = [{ request, answer: "어떤 지표?" }];
    expect(isSimpleMetricRequest("커밋수 정도로만 하자.", turns)).toBe(false);
    expect(
      isSimpleMetricRequest("커밋 수", [...turns, { request: "GitHub", answer: "어떤 값?" }]),
    ).toBe(false);
  }
});

test("metric requests preserve order, reject unsupported ranges and keep missing sources explicit", () => {
  const catalog = [
    "water.liters",
    "reading.minutes",
    "coffee.cups",
    "habit.done",
    "focus.minutes",
  ].map((name) => ({
    key: `daily.${name}`,
    source: "daily",
    connected: true,
    displayName: name,
    defaultAggregation: "sum",
  })) as MetricCatalogItem[];
  const ask = (request: string) => localReply(catalog, undefined, request);
  const group = JSON.parse(ask("최근 14일 커피, 물, 커피, 독서 한 위젯에 보여줘").recipeJson!);
  expect(group).toMatchObject({
    chart: "stats",
    days: 14,
    metric: "daily.coffee.cups",
    extraMetrics: ["daily.water.liters", "daily.reading.minutes"],
  });
  expect(ask("물, 물 같이 보여줘").question).toContain("서로 다른");
  expect(ask("물, 독서, 커피, 습관, 집중 같이 보여줘").question).toContain("4개");
  expect(ask("최근 366일 물과 독서").question).toContain("365");
  expect(
    localReply(
      catalog.map((m) => ({ ...m, connected: false })),
      undefined,
      "물, 독서",
    ).connectSource,
  ).toBe("daily");
  const pair = ask("최근 30일 물과 독서를 두 개의 위젯으로 만들어줘");
  expect([pair.recipeJson!, ...pair.additional!].map((json) => JSON.parse(json))).toMatchObject([
    { metric: "daily.water.liters", days: 30 },
    { metric: "daily.reading.minutes", days: 30 },
  ]);
  expect(isSimpleMetricRequest("물과 독서를 각각 만들어줘")).toBe(true);
  expect(isSimpleMetricRequest("물과 독서 비교")).toBe(false);
  expect(isSimpleMetricRequest("물 2L, 독서 30분 목표")).toBe(false);
  expect(ask("메모, 메모, 메모, 메모, 타이머").question).toContain("4개");
  const mixed = ask("물, 메모 따로 만들어줘");
  expect(JSON.parse(mixed.recipeJson!).metric).toBe("daily.water.liters");
  expect(JSON.parse(mixed.additional![0]!).activity.kind).toBe("text");
  const split = ask("물 마시기와 독서 위젯을 두 개로 나눠줘");
  expect(JSON.parse(split.additional![0]!).metric).toBe("daily.reading.minutes");
  const goals = ask("물 1.5L, 독서 45분 각각 만들어줘");
  expect([goals.recipeJson!, ...goals.additional!].map((json) => JSON.parse(json).goal)).toEqual([
    1.5, 45,
  ]);
  for (const request of [
    "물, 모르는 값 따로 만들어줘",
    "물 / 모르는 값 따로 만들어줘",
    "물 메모 각각 만들어줘",
  ]) {
    expect(isSimpleMetricRequest(request)).toBe(true);
    expect(ask(request).question).toContain("나눠 적어");
    expect(ask(request).recipeJson).toBeUndefined();
  }
});

test("creation examples work without AI or connected sources", () => {
  for (const [input, op] of [
    ["장보기 할 일 목록", "append"],
    ["기타 연습 타이머", "start"],
    ["줄넘기 목표 100회, +10회 버튼", "add"],
  ] as const) {
    const recipe = JSON.parse(localReply([], undefined, input).recipeJson!);
    expect(recipe.metric).toBe("$new");
    expect(recipe.activity.actions[0].op).toBe(op);
  }
});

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

test("conditions are declarative, retained on restyle and removed on request", () => {
  const result = localReply(sources, item, "30% 미만이면 빨간색으로 표시하고 알림");
  const rule = JSON.parse(result.recipeJson!).condition;
  expect(rule).toEqual({ op: "lt", value: 30, color: "#DC2626", notify: true });
  const configured = {
    ...item,
    artifact: {
      ...item.artifact,
      view: { ...item.artifact.view, props: { condition: JSON.stringify(rule) } },
    },
    activityStateJson: "비공개 항목",
  };
  expect(signalOf(configured)?.matched).toBe(false);
  expect(
    signalOf({
      ...configured,
      hydratedQueries: { q1: { ...item.hydratedQueries.q1!, currentValue: 29 } },
    })?.matched,
  ).toBe(true);
  expect(JSON.parse(localReply(sources, configured, "다크 테마").recipeJson!).condition).toEqual(
    rule,
  );
  expect(
    JSON.parse(localReply(sources, configured, "조건 해제").recipeJson!).condition,
  ).toBeUndefined();
  expect(chatPrompt(sources, configured, [], "숫자로 보여줘")).not.toContain("비공개 항목");
  expect(
    JSON.parse(
      localReply([], undefined, "포장 목표 40개, +2개 버튼, 10개 이상이면 초록색으로 표시하고 알림")
        .recipeJson!,
    ),
  ).toMatchObject({ condition: { op: "gte", value: 10, notify: true }, chart: "ring", goal: 40 });
  expect(
    JSON.parse(localReply([], undefined, "주문 7일 평균 +5건 버튼").recipeJson!),
  ).toMatchObject({ aggregation: "avg", days: 7, activity: { name: "주문", unit: "건" } });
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

test("unknown measurements compose labels, actions, goals and layouts without a catalog", () => {
  const recipe = JSON.parse(
    localReply([], undefined, '유약 배합 목표 100g, "한 스푼" +12.5g, "덜기" -3g 버튼과 초기화')
      .recipeJson!,
  );
  expect(recipe).toMatchObject({
    metric: "$new",
    goal: 100,
    title: "유약 배합",
    chart: "ring",
    activity: {
      name: "유약 배합",
      unit: "g",
      actions: [
        { label: "한 스푼", op: "add", value: 12.5 },
        { label: "덜기", op: "add", value: -3 },
        { label: "초기화", op: "set", value: 0 },
        { label: "직접 입력", op: "input" },
      ],
    },
  });
  const draft = {
    artifact: {
      queries: [{ id: "q1", metricKey: "activity-preview", aggregation: "latest", rangeDays: 7 }],
      title: recipe.title,
      alerts: [],
      view: {
        children: [],
        component: "ProgressRing",
        props: { activity: JSON.stringify(recipe.activity) },
      },
    },
    hydratedQueries: { q1: { targetValue: 100 } },
  } as unknown as HydratedArtifact;
  const edit = (text: string) => JSON.parse(localReply([], draft, text).recipeJson!);
  const layout = edit("왼쪽에 링 오른쪽에 숫자 아래에 날짜");
  expect(layout.activity).toEqual(recipe.activity);
  expect(layout.layout).toHaveLength(2);
  expect(edit("최근 14일 합계")).toMatchObject({
    aggregation: "sum",
    days: 14,
    activity: recipe.activity,
  });
  expect(edit('"한 방울" +0.1g 버튼도 추가해').activity.actions).toContainEqual({
    label: "한 방울",
    op: "add",
    value: 0.1,
  });
  expect(edit("목표를 80으로 바꿔줘")).toMatchObject({ goal: 80, activity: recipe.activity });
  expect(edit("한 스푼 버튼만 +15g으로 바꿔줘").activity.actions).toEqual([
    { label: "한 스푼", op: "add", value: 15 },
    ...recipe.activity.actions.slice(1),
  ]);
  const numbered = JSON.parse(
    localReply([], undefined, '도예 작업 목표 100g, "스푼 2" +10g 버튼').recipeJson!,
  );
  expect(numbered.activity.actions).toEqual([
    { label: "스푼 2", op: "add", value: 10 },
    { label: "직접 입력", op: "input" },
  ]);
  expect(localReply([], draft, "3분 버튼을 추가해").recipeJson).toBeUndefined();
});

test("local chat distinguishes typed events, follow-up answers and external data", () => {
  const request = "뜨개질 위젯 만들어줘";
  const answer = localReply([], undefined, request).question!;
  const follow = localReply([], undefined, "버튼 하나에 4단씩", { request, answer });
  expect(JSON.parse(follow.recipeJson!).activity).toMatchObject({ name: "뜨개질", unit: "단" });
  const timed = localReply([], undefined, "최근 3시간 필름 2장씩 기록");
  expect(JSON.parse(timed.recipeJson!).activity).toMatchObject({
    name: "필름",
    unit: "장",
    hours: 3,
  });
  expect(
    JSON.parse(localReply([], undefined, "버튼을 누를 때마다 반죽 15g 추가").recipeJson!).activity
      .name,
  ).toBe("반죽");
  for (const request of [
    "최근 5시간 AI 사용량",
    "실시간 데이터를 가져와 기록",
    "버튼을 누르면 사이트 열어줘",
    "주문 3개와 4만원 버튼",
  ]) {
    expect(localReply([], undefined, request).recipeJson).toBeUndefined();
  }
});

test("an empty catalog can start an API conversation without issuing a request", () => {
  const prompt = chatPrompt([], undefined, [], "Show campus occupancy");
  expect(prompt).toContain('"connection"');
  expect(prompt).toContain('"$api"');
  expect(prompt).toContain('"findApi"');
  const apiPrompt = apiDiscoveryPrompt([], "환율 알려줘");
  expect(apiPrompt).toContain("새 API 연결을 찾으세요");
  expect(apiPrompt).toContain('"connection"');
  expect(parseReply('{"findApi":"spotify profile"}')).toEqual({findApi:"spotify profile"});
  expect(() => parseReply('{"findApi":"https://other.example/key"}')).toThrow();
  expect(() => parseReply('{"findApi":"Solar","connection":{}}')).toThrow();
  expect(prompt).toContain('"issuer"');
  expect(parseReply('{"question":"Please give me the API key"}').question).toContain(
    "대화에 쓰지 마세요",
  );
  const connection = {
    name: "Seats",
    baseUrl: "https://campus.example.org",
    path: "/library",
    auth: "none",
    field: "seats.available",
  };
  const recipe = { title: "Seats", days: 7, aggregation: "latest", chart: "stat" };
  const reply = parseReply(JSON.stringify({ connection, recipe }));
  expect(reply.proposal?.plan.intervalMinutes).toBe(0);
  expect(reply.proposal?.recipeJson).toBe(JSON.stringify(recipe));
  const oauth = { issuer: "https://accounts.example.org", scope: "seats.read" };
  const pending = { ...connection, auth: "oauth", oauth };
  expect(parseReply(JSON.stringify({ connection: pending, recipe })).proposal?.plan.oauth).toEqual(
    oauth,
  );
  expect(() =>
    parseReply(
      JSON.stringify({
        connection: { ...pending, oauth: { ...oauth, clientId: "untrusted" } },
        recipe,
      }),
    ),
  ).toThrow();
  expect(() =>
    parseReply(JSON.stringify({ connection: { ...connection, auth: "cookie" }, recipe })),
  ).toThrow();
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

test("a free-form background request does not silently collapse the current layout", () => {
  const result = localReply(
    sources,
    item,
    "배경은 연분홍으로, 숫자를 오른쪽 위에 두고 아래에 물방울을 그려 줘",
  );
  expect(result.recipeJson).toBeUndefined();
  expect(result.question).toContain("AI를 연결");
  expect(localReply(sources, item, '배치: "배경", 날짜 / 차트, 숫자').recipeJson).toBeDefined();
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
