import { expect, test } from "bun:test";
import type { MetricCatalogItem } from "@one/core-client/contract";
import { matchesSetting, setupDestination } from "../src/surfaces/setup";
import { localReply } from "../src/surfaces/widgetChat";

test("spoken setup requests open existing pages without producing an action", () => {
  for (const [request, page] of [
    ["깃 허브 로그인하고 싶어요.", "github"],
    ["GitHub login", "github"],
    ["깃헙을 연결하고 싶어", "github"],
    ["AI 설정해 줘", "ai"],
    ["ChatGPT 로그인", "codex"],
    ["코덱스 연결해줘", "codex"],
    ["구독 한도", "subscriptions"],
    ["구독 한도 위젯 만들어줘", "subscriptions"],
    ["오픈라우터 구독 한도 설정", "usage"],
    ["코덱스 5시간 한도 보여줘", "subscriptions"],
    ["코덱스 구독 한도 API로 연결해줘", "subscriptions"],
    ["Claude API 키 설정", "security"],
    ["AI 구독 한도를 링으로 보여줘", "subscriptions"],
    ["Claude 주간 사용량", "subscriptions"],
    ["제미나이 얼마나 남았어?", "subscriptions"],
    ["무료 베타 설정", "ai"],
    ["에이아이 연결해 줘", "ai"],
    ["오픈라우터 사용량 연결", "usage"],
    ["헬스 커넥트 권한 설정", "health_connect"],
    ["다크 모드로 바꿔 줘!", "appearance"],
    ["API 키 설정", "security"],
    ["개인정보 설정 열어줘", "advanced"],
  ] as const) {
    expect(setupDestination(request)).toEqual({ page });
    expect(matchesSetting(request, { id: page, name: "", hint: "" })).toBe(true);
  }
  expect(setupDestination("로그인하고 싶어요")).toEqual({});
});

test("widget requests and unknown services stay in the composer", () => {
  for (const request of [
    "최근 7일 커밋 요약",
    "물 마시기 목표 2리터로 만들어 줘",
    "GitHub 연결해서 커밋을 보여줘",
    "다크 모드로 위젯 꾸며 줘",
    "물 마시기 링을 다크 모드로 보여줘",
    "다크 모드로 커밋 추이 보여줘",
    "라이트 모드로 AI 한도를 숫자로 보여줘",
    "독서 시간을 다크 모드로 보여줘",
    "Gmail 연결해 줘",
    "매일 독서 30분 링",
    "AI 한도를 링으로 보여 줘",
    "Gemini API 사용량 그래프",
    "OpenRouter 구독 한도 그래프",
    "오픈라우터 API 키 한도 보여줘",
    "https://example.org/quota 로 Claude 한도 위젯 만들어줘",
    "제목을 깃허브 로그인으로 바꿔줘",
  ])
    expect(setupDestination(request)).toBeUndefined();
});

test("settings filter supports service names, partial text, login aliases and clearing", () => {
  const github = { id: "github", name: "GitHub", hint: "커밋과 병합된 PR" };
  for (const query of ["", "git", "깃허브", "로그인", "계정", "PR"]) {
    expect(matchesSetting(query, github)).toBe(true);
  }
  expect(matchesSetting("화면 설정", github)).toBe(false);
  expect(matchesSetting("없는항목", github)).toBe(false);
});

test("spoken daily goals use today's amount, even with seven days on screen", () => {
  const sources = [
    { key: "daily.water.liters", source: "daily", displayName: "물 마시기", connected: true },
    { key: "daily.reading.minutes", source: "daily", displayName: "독서", connected: true },
  ] as MetricCatalogItem[];
  for (const [text, goal] of [
    ["물 하루 2리터 마실래", 2],
    ["물 1500ml", 1.5],
    ["독서 1시간", 60],
  ] as const) {
    const recipe = JSON.parse(localReply(sources, undefined, text).recipeJson!);
    expect(recipe).toMatchObject({ chart: "ring", goal, aggregation: "latest", days: 7 });
    expect(recipe.canvas).toBeUndefined();
  }
  expect(JSON.parse(localReply(sources, undefined, "선물 목록").recipeJson!)).toMatchObject({
    metric: "$new",
    activity: { kind: "list", name: "선물" },
  });
});

test("a spoken widget request keeps its metric and goal after the service is connected", () => {
  for (const [text, key, source, goal] of [
    ["내 깃허브 활동 보여줘", "github.commits.daily", "github"],
    ["깃허브 병합 PR 보여줘", "github.prs.merged", "github"],
    ["매일 만 보 걷고 싶어", "health.steps.daily", "health_connect", 10000],
    ["하루 6,500걸음", "health.steps.daily", "health_connect", 6500],
    ["매일 8천 걸음 목표 8000", "health.steps.daily", "health_connect", 8000],
  ] as const) {
    const catalog = [
      { key, source, displayName: key, defaultAggregation: "sum", connected: false },
    ] as MetricCatalogItem[];
    expect(setupDestination(text)).toBeUndefined();
    expect(localReply(catalog, undefined, text).connectSource).toBe(source);
    catalog[0]!.connected = true;
    const recipe = JSON.parse(localReply(catalog, undefined, text).recipeJson!);
    expect(recipe.metric).toBe(key);
    if (goal) expect(recipe).toMatchObject({ chart: "ring", goal, aggregation: "latest" });
  }
});

test("a missing metric offers its own connection, not a page inferred from model output", () => {
  const sources = [
    { key: "github.commits.daily", source: "github", connected: false },
  ] as MetricCatalogItem[];
  expect(localReply(sources, undefined, "최근 7일 커밋 요약").connectSource).toBe("github");
  expect(localReply(sources, undefined, "미지원 지표").connectSource).toBeUndefined();
});
