import React from "react";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { act, create } from "react-test-renderer";
import { Button, UnikitThemeProvider } from "@unikit-bridge/ui";
import { TextInput } from "@unikit-bridge/ui/primitives";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { codexPlan, due, parsePlan, refreshApi } from "@one/core-client/api";
import { homeCard, refreshHomeWidget } from "@one/core-client/homeWidget";
import { useEngine } from "../src/useEngine";
import { CodexProvider } from "../src/surfaces/CodexConnection";
import { ApiConnections } from "../src/surfaces/ApiPermission";
import { GrowthLab } from "../src/surfaces/GrowthLab";
import { WidgetComposer } from "../src/surfaces/WidgetComposer";
import { parseReply } from "../src/surfaces/widgetChat";

const binding = "11dda252-2222-4391-aaaa-000000000000";
afterAll(disposeBunOneClient);

test("subscription requests use the logged-in API only after consent, and persist the selected window", async () => {
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const client = createBunOneClient();
  const dir = mkdtempSync(join(tmpdir(), "one-quota-"));
  const calls = [];
  let response = {
    binding,
    windows: [
      { seconds: 18000, used: 39, resetAt: 1999999999 },
      { seconds: 604800, used: 100 },
    ],
  };
  client.codexQuota = async (expected) => {
    calls.push(expected);
    return response;
  };
  const compiler = { running: "idle", state: { ready: false, settings: {} } };
  const bridge = {
    status: async () => ({ state: "ready", model: "test" }),
    generate: () => {
      throw Error("unexpected model call");
    },
  };
  let root;
  let savedId;
  function Screens() {
    const engine = useEngine(client, join(dir, "one.sqlite"));
    const [page, show] = React.useState();
    const go = (tab, id) => {
      if (tab === "pinned") savedId = id;
      else show(id);
    };
    if (!engine.snapshot) return null;
    return page ? (
      <GrowthLab
        page={page}
        engine={engine}
        snapshot={engine.snapshot}
        go={go}
        compiler={compiler}
      />
    ) : (
      <WidgetComposer active engine={engine} compiler={compiler} go={go} />
    );
  }
  async function tap(label) {
    const button = root.root
      .findAllByType(Button)
      .find(({ props }) => props.accessibilityLabel === label || props.children === label);
    expect(button).toBeDefined();
    expect(button.props.disabled).toBeFalsy();
    await act(async () => {
      await button.props.onPress();
    });
  }
  try {
    await act(async () => {
      root = create(
        <UnikitThemeProvider>
          <CodexProvider bridge={bridge} open={async () => {}}>
            <Screens />
          </CodexProvider>
        </UnikitThemeProvider>,
      );
    });
    await act(async () => root.root.findByType(TextInput).props.onChangeText("구독 한도"));
    await tap("설정 열기");
    expect(calls).toEqual([]);
    await tap("한도 조회");
    expect(calls).toEqual([""]);
    const screen = JSON.stringify(root.toJSON());
    expect(screen).toContain("61");
    expect(screen).toContain("초기화 시각 미제공");
    expect(screen).not.toContain(binding);
    expect((await client.getSnapshot({})).apiConnections).toEqual({});
    await tap("Codex 주간 보드에 추가");
    const snapshot = await client.getSnapshot({});
    expect(snapshot.pinned).toHaveLength(1);
    const item = snapshot.pinned[0];
    expect(item.artifact.id).toBe(savedId);
    const key = item.artifact.queries[0].metricKey;
    const record = snapshot.apiConnections[key];
    expect(JSON.parse(record.planJson)).toEqual(codexPlan(binding, 604800));
    expect(record.credentialScope).toBe("");
    expect(snapshot.credentials).toEqual({});
    expect(due(record, new Date(Date.parse(record.lastSync) + 7199999))).toBe(false);
    expect(due(record, new Date(Date.parse(record.lastSync) + 7200000))).toBe(true);
    expect(item.hydratedQueries[item.artifact.queries[0].id].currentValue).toBe(0);
    await tap("Codex 주간 보드에서 보기");
    response = { binding, windows: [{ seconds: 604800, used: 12 }] };
    const updated = await refreshApi(client, snapshot, key);
    expect(calls.at(-1)).toBe(binding);
    expect(updated.pinned[0].hydratedQueries[item.artifact.queries[0].id].currentValue).toBe(88);
    const home = updated.osWidgets.find(
      (widget) => widget.artifact.id === savedId || widget.artifact.parentArtifactId === savedId,
    );
    expect(homeCard(home)).toMatchObject({ kind: "ProgressRing", value: 88, unit: "%" });
    response = { binding, windows: [{ seconds: 604800, used: 0 }] };
    const published = [];
    const id = home.artifact.id;
    await refreshHomeWidget(
      client,
      { selected: async () => [id], publish: async (_, card) => published.push(card) },
      {},
      id,
    );
    expect(calls).toEqual(["", binding, binding]);
    expect(published).toHaveLength(1);
    expect(JSON.parse(published[0])).toMatchObject({ kind: "ProgressRing", value: 100, unit: "%" });
    const last = await client.getSnapshot({});
    for (response of [
      { binding, windows: [{ seconds: 18000, used: 1 }] },
      { binding, windows: [{ seconds: 604800, used: -1 }] },
      { binding: "other-account", windows: [{ seconds: 604800, used: 50 }] },
    ])
      await expect(refreshApi(client, last, key)).rejects.toThrow();
    expect((await client.getSnapshot({})).apiConnections).toEqual(last.apiConnections);
    const disconnected = await client.apiReading({
      metricKey: key,
      lastSync: last.apiConnections[key].lastSync,
      disconnect: true,
      value: 0,
    });
    await expect(refreshApi(client, disconnected, key)).rejects.toThrow("해제");
    await tap("Codex 5시간 보드에 추가");
    const fiveHour = await client.getSnapshot({});
    const active = fiveHour.pinned.find(({ artifact }) => artifact.id === savedId);
    const query = active.artifact.queries[0];
    expect(query.metricKey).not.toBe(key);
    expect(active.hydratedQueries[query.id].currentValue).toBe(61);
  } finally {
    await act(async () => root?.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
    await client.initStore({ dbPath: ":memory:" });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a renamed quota still refreshes and a broken sibling can be disconnected independently", async () => {
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const client = createBunOneClient();
  const dir = mkdtempSync(join(tmpdir(), "one-quota-"));
  let root;
  try {
    await client.initStore({ dbPath: join(dir, "one.sqlite") });
    const add = async (seconds, title) => {
      const saved = await client.apiWidget({
        planJson: JSON.stringify({ ...codexPlan(binding, seconds), name: title }),
        recipeJson: JSON.stringify({
          title,
          metric: "$api",
          aggregation: "latest",
          days: 7,
          chart: "ring",
          goal: 100,
        }),
        credential: "",
        value: 50,
        apply: true,
      });
      return saved.artifact.queries[0].metricKey;
    };
    const weekly = await add(604800, "주간 기록");
    const hourly = await add(18000, "Codex 5시간 잔여율");
    const snapshot = await client.getSnapshot({});
    const now = new Date(Date.now() + 7200000);
    expect(due(snapshot.apiConnections[hourly], now)).toBe(true);
    snapshot.apiConnections[weekly].planJson = "{broken";
    const ids = snapshot.osWidgets.map(({ artifact }) => artifact.id);
    const stale = new Map();
    const published = [];
    const homeClient = {
      ...client,
      getSnapshot: async () => snapshot,
      codexQuota: async () => ({ binding, windows: [{ seconds: 18000, used: 8 }] }),
    };
    await expect(
      refreshHomeWidget(
        homeClient,
        {
          selected: async () => ids,
          publish: async (_, card) => published.push(JSON.parse(card).value),
          setStale: async (id, value) => stale.set(id, value),
        },
        { now },
      ),
    ).rejects.toThrow();
    expect(published).toEqual([92]);
    expect([...stale.values()].sort()).toEqual([false, true]);
    const engine = { client, snapshot, busy: false, mutate: (operation) => operation() };
    await act(async () => {
      root = create(
        <UnikitThemeProvider>
          <ApiConnections engine={engine} />
        </UnikitThemeProvider>,
      );
    });
    expect(JSON.stringify(root.toJSON())).toContain("Codex 5시간 잔여율");
    expect(JSON.stringify(root.toJSON())).toContain("연결 정보를 읽지 못했어요");
    const buttons = (label) =>
      root.root.findAllByType(Button).filter((b) => b.props.children === label);
    expect(buttons("지금 갱신")).toHaveLength(1);
    const index = Object.keys(snapshot.apiConnections).indexOf(weekly);
    await act(async () => buttons("연결 해제")[index].props.onPress());
    await act(async () => {
      await buttons("연결 해제 확인")[0].props.onPress();
    });
    expect(Object.keys((await client.getSnapshot({})).apiConnections)).toEqual([hourly]);
  } finally {
    await act(async () => root?.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
    await client.initStore({ dbPath: ":memory:" });
    rmSync(dir, { recursive: true, force: true });
  }
});

test("model responses cannot select native Codex authorization or redirect a stored login", async () => {
  const client = createBunOneClient();
  await client.initStore({ dbPath: ":memory:" });
  const plan = codexPlan(binding, 18000);
  const recipe = {
    title: plan.name,
    metric: "$api",
    days: 7,
    aggregation: "latest",
    chart: "ring",
    goal: 100,
  };
  expect(() => parsePlan(plan)).toThrow();
  expect(() => parseReply(JSON.stringify({ connection: plan, recipe }))).toThrow();
  for (const change of [
    { baseUrl: "https://example.org" },
    { path: "/other" },
    { binding: "" },
    { field: "email" },
    { scale: 1 },
    { headers: { "api-version": "v1" } },
  ]) {
    const planJson = JSON.stringify({ ...plan, ...change });
    expect(() => due({ planJson, credentialScope: "", lastSync: "" })).toThrow();
    await expect(
      client.apiWidget({
        planJson,
        recipeJson: JSON.stringify(recipe),
        credential: "",
        value: 83,
        apply: true,
      }),
    ).rejects.toThrow();
  }
  expect((await client.getSnapshot({})).apiConnections).toEqual({});
});
