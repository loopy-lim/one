import React from "react";
import { afterAll, expect, test } from "bun:test";
import { act, create } from "react-test-renderer";
import { UnikitThemeProvider } from "@unikit-bridge/ui";
import { TextInput } from "@unikit-bridge/ui/primitives";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { CodexProvider } from "../src/surfaces/CodexConnection";
import { WidgetComposer } from "../src/surfaces/WidgetComposer";
import { homeCard, publishHomeWidget } from "@one/core-client/homeWidget";
import {
  isSimpleMetricRequest,
  localReply,
  parseReply,
  previewMetric,
  recipeOf,
} from "../src/surfaces/widgetChat";

afterAll(disposeBunOneClient);

test("a GitHub count follow-up previews the connected metric without another model call", async () => {
  const before = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const client = createBunOneClient();
  let root;
  try {
    await client.initStore({ dbPath: ":memory:" });
    const snapshot = await client.connectSource({ source: "github", seedDays: 7 });
    const prompts = [];
    const bridge = {
      status: async () => ({ state: "ready", model: "gpt-6-luna" }),
      generate: async (prompt) => {
        prompts.push(prompt);
        return JSON.stringify({ question: "커밋 수 또는 직접 기록하는 방향성·메모?" });
      },
    };
    const previews = [];
    const engine = {
      snapshot,
      busy: false,
      client: {
        widgetChat: async (input) => {
          const item = await client.widgetChat(input);
          previews.push({ input, item });
          return item;
        },
      },
    };
    await act(async () => {
      root = create(
        <UnikitThemeProvider>
          <CodexProvider bridge={bridge} open={async () => {}}>
            <WidgetComposer
              active
              isDesktop={false}
              engine={engine}
              compiler={{ running: "idle" }}
            />
          </CodexProvider>
        </UnikitThemeProvider>,
      );
    });
    const send = async (text) => {
      await act(async () => root.root.findByType(TextInput).props.onChangeText(text));
      const input = root.root.findByType(TextInput).props;
      expect(input.returnKeyType).toBe("send");
      expect(input.submitBehavior).toBe("submit");
      await act(async () => {
        input.onSubmitEditing({ nativeEvent: { text } });
        input.onSubmitEditing({ nativeEvent: { text } });
      });
    };
    await send("이번에 커밋이나 아니면 방향성 이런 것들을 잘 표시해주면 좋을꺼 같아.");
    expect(JSON.stringify(root.toJSON())).toContain("방향성·메모?");
    await send("커밋수 정도로만 하자.");
    expect(prompts).toHaveLength(1);
    expect(previews).toHaveLength(1);
    expect(previews[0].input.apply).toBe(false);
    expect(previews[0].item.artifact.queries[0]).toMatchObject({
      metricKey: "github.commits.daily",
      aggregation: "sum",
      rangeDays: 7,
    });
    expect(JSON.stringify(root.toJSON())).toContain("보드에 추가");
  } finally {
    await act(async () => root?.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = before;
  }
});

test("a metric group keeps its own readings, bindings and period on the board and home screen", async () => {
  const client = createBunOneClient();
  await client.initStore({ dbPath: ":memory:" });
  const { sources } = await client.connectSource({ source: "github", seedDays: 7 });
  const input = "커밋 수와 병합된 PR을 같이 보여줘";
  expect(isSimpleMetricRequest(input)).toBe(true);
  expect(isSimpleMetricRequest(input, [{ request: "올해", answer: "어떤 지표?" }])).toBe(false);
  const recipe = JSON.parse(localReply(sources, undefined, input).recipeJson);
  expect(recipe).toMatchObject({
    chart: "stats",
    metric: "github.commits.daily",
    extraMetrics: ["github.prs.merged"],
  });
  const create = (data, apply = false) =>
    client.widgetChat({ recipeJson: JSON.stringify(data), parentId: null, apply });
  const preview = await create(recipe);
  expect(recipeOf(preview)).toMatchObject(recipe);
  expect(preview.artifact.queries.map((q) => q.rangeDays)).toEqual([7, 7]);
  for (const extraMetrics of [
    [],
    [recipe.metric],
    ["unknown"],
    ["health.steps.daily"],
    Array(4).fill(recipe.extraMetrics[0]),
  ])
    await expect(create({ ...recipe, extraMetrics })).rejects.toThrow();
  await expect(create({ ...recipe, chart: "stat" })).rejects.toThrow();
  await client.connectSource({ source: "health_connect", seedDays: 7 });
  const four = {
    ...recipe,
    extraMetrics: [...recipe.extraMetrics, "health.sleep.duration", "health.steps.daily"],
  };
  const saved = await create(four, true);
  expect(saved.artifact.queries.map((q) => q.aggregation)).toEqual(["sum", "sum", "avg", "sum"]);
  const snapshot = await client.getSnapshot({});
  const widget = snapshot.osWidgets.find(
    (item) =>
      item.artifact.parentArtifactId === saved.artifact.id ||
      item.artifact.id === saved.artifact.id,
  );
  const card = homeCard(widget);
  expect(card.period).toBe("최근 7일");
  expect(card.metrics.map((cell) => cell.unit)).toEqual(["커밋", "PR", "시간", "걸음"]);
  expect(card.metrics.map((cell) => cell.amount)).toEqual(
    saved.artifact.queries.map((q) =>
      saved.hydratedQueries[q.id].currentValue.toLocaleString("ko-KR", {
        maximumFractionDigits: 2,
      }),
    ),
  );
  expect(card.quick).toBeUndefined();
  expect(
    homeCard({ ...widget, hydratedQueries: { q1: widget.hydratedQueries.q1 } }),
  ).toBeUndefined();
  const updates = [];
  const home = {
    selected: async () => [widget.artifact.id],
    publish: async (_, json) => updates.push(json),
  };
  await publishHomeWidget(home, snapshot);
  const edited = await client.widgetChat({
    parentId: saved.artifact.id,
    recipeJson: JSON.stringify({ ...recipeOf(saved), days: 1 }),
    apply: true,
  });
  expect(edited.artifact.queries.map((q) => q.rangeDays)).toEqual([1, 1, 1, 1]);
  await publishHomeWidget(home, await client.getSnapshot({}));
  await publishHomeWidget(home, await client.disconnectSource({ source: "health_connect" }));
  expect(JSON.parse(updates[0]).metrics).toEqual(card.metrics);
  expect(JSON.parse(updates[1]).period).toBe("오늘");
  expect(updates[2]).toBe("");
});

test("invalid AI artwork can fall back to the same validated query, not another metric", async () => {
  const client = createBunOneClient();
  await client.initStore({ dbPath: ":memory:" });
  const snapshot = await client.connectSource({ source: "github", seedDays: 7 });
  const recipe = {
    title: "최근 커밋",
    metric: "github.commits.daily",
    aggregation: "sum",
    chart: "stat",
    days: 3,
    canvas: {
      background: "#101010",
      layers: [{ kind: "value", x: 20, y: 0, w: 350, h: 40, color: "#FFFFFF" }],
    },
  };
  const preview = (recipeJson) => client.widgetChat({ parentId: null, apply: false, recipeJson });
  const wrapped = parseReply(JSON.stringify({ recipe })).recipeJson;
  await expect(preview(wrapped)).rejects.toThrow("디자인 요소");
  const result = await previewMetric(JSON.parse(wrapped), preview);
  expect(result.basic).toBe(true);
  expect(result.item.artifact.queries[0]).toMatchObject({
    metricKey: recipe.metric,
    aggregation: recipe.aggregation,
    rangeDays: recipe.days,
  });
  expect(result.item.artifact.view.props.canvas).toBeUndefined();
  await expect(previewMetric({ ...recipe, metric: "unknown" }, preview)).rejects.toThrow(
    "연결되지 않은 지표",
  );
  expect((await client.getSnapshot({})).pinned).toEqual(snapshot.pinned);
});
