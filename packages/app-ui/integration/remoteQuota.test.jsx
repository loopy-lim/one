import React from "react";
import { afterAll, expect, setSystemTime, test } from "bun:test";
import { create, act } from "react-test-renderer";
import { UnikitThemeProvider, Button } from "@unikit-bridge/ui";
import { TextInput } from "@unikit-bridge/ui/primitives";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { secureClient } from "@one/core-client/security";
import { webVault } from "../../core-client/src/webVault";
import { previewQuota, refreshApi, parsePlan, due, collectApi } from "@one/core-client/api";
import { quotaSnapshot, quotaResponse } from "../../../scripts/claude-quota";
import { SubscriptionQuota } from "../src/surfaces/SubscriptionQuota";
import { WidgetComposer } from "../src/surfaces/WidgetComposer";
import { useEngine } from "../src/useEngine";

afterAll(disposeBunOneClient);
const binding = "b".repeat(43);
const key = "oneq_" + "k".repeat(43);
const origin = "https://quota.example.org";
const relayUrl = origin + "/v1/claude/quota";
const resetTime = new Date(Date.now() + 1000000).toISOString();
const now = Math.floor(Date.now() / 1000);
const modelA = { modelId: "gemini-flash", tokenType: "REQUESTS", remainingFraction: 0, resetTime };
const modelB = { modelId: "gemini-pro", remainingFraction: 0.7, resetTime };
const capture = {
  account: "secret-account",
  cwd: "/private",
  rate_limits: {
    five_hour: { used_percentage: 40, resets_at: now + 5400, private: "secret" },
    seven_day: { used_percentage: 100, resets_at: now + 45000 },
    spend_limit: { used_usd: 100 },
  },
};

async function setup() {
  const raw = createBunOneClient();
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  const client = secureClient(
    raw,
    webVault(async () => aes),
    new Map(),
  );
  await client.initStore({ dbPath: ":memory:" });
  return client;
}

const input = ({ title, planJson, credential, value }) => ({
  planJson,
  credential,
  value,
  apply: true,
  recipeJson: JSON.stringify({
    title,
    metric: "$api",
    aggregation: "latest",
    chart: "ring",
    days: 7,
    goal: 100,
  }),
});

test("Gemini binds the account, uses only two fixed JSON reads and follows a model across reordered responses", async () => {
  const client = await setup();
  const grants = [];
  client.googleAccess = async (prompt) => {
    grants.push(prompt);
    return { binding, access: "temporary-google-token" };
  };
  const calls = [];
  let buckets = [modelA, modelB];
  const fetch = async (url, init) => {
    calls.push([
      url,
      JSON.parse(init.body),
      init.method,
      init.redirect,
      new Headers(init.headers).get("content-type"),
      new Headers(init.headers).get("authorization"),
    ]);
    return Response.json(
      url.endsWith(":loadCodeAssist") ? { cloudaicompanionProject: "project-test" } : { buckets },
    );
  };
  const rows = await previewQuota(client, { auth: "google" }, { fetch });
  expect(rows.map((r) => r.value)).toEqual([0, 70]);
  expect(rows[0].label).toBe("flash · 요청");
  expect(calls).toEqual([
    [
      "https://cloudcode-pa.googleapis.com/v1internal:loadCodeAssist",
      {
        metadata: {
          ideType: "IDE_UNSPECIFIED",
          platform: "PLATFORM_UNSPECIFIED",
          pluginType: "GEMINI",
        },
      },
      "POST",
      "error",
      "application/json",
      "Bearer temporary-google-token",
    ],
    [
      "https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota",
      { project: "project-test" },
      "POST",
      "error",
      "application/json",
      "Bearer temporary-google-token",
    ],
  ]);
  const plan = JSON.parse(rows[1].planJson);
  expect(() => parsePlan(plan)).toThrow();
  expect(JSON.stringify(rows)).not.toContain("temporary-google-token");
  const save = input(rows[1]);
  for (const changes of [
    { baseUrl: "https://evil.example.org" },
    { path: "/other" },
    { field: "../bad" },
    { binding: "" },
    { auth: "bearer" },
    { method: "POST" },
  ]) {
    const planJson = JSON.stringify({ ...plan, ...changes });
    await expect(client.apiWidget({ ...save, planJson })).rejects.toThrow();
    expect(() => due({ planJson })).toThrow();
  }
  const item = await client.apiWidget(save);
  const metric = item.artifact.queries[0].metricKey;
  const snapshot = await client.getSnapshot({});
  expect(snapshot.credentials).toEqual({});
  expect(JSON.stringify(snapshot)).not.toContain("temporary-google-token");
  buckets = [{ ...modelB, remainingFraction: 0.24 }, modelA];
  const changed = await refreshApi(client, snapshot, metric, { fetch });
  expect(changed.pinned[0].hydratedQueries[item.artifact.queries[0].id].currentValue).toBe(24);
  expect(grants).toEqual([true, false]);
  const first = await client.apiWidget(input(rows[0]));
  const both = await client.getSnapshot({});
  const batch = new Map();
  const readings = await Promise.all(
    [metric, first.artifact.queries[0].metricKey].map((id) =>
      collectApi(client, both, id, { fetch }, batch),
    ),
  );
  expect(readings.map((r) => r.value)).toEqual([24, 0]);
  expect(grants).toEqual([true, false, false]);
  for (buckets of [
    [modelA],
    [modelB, modelB],
    [{ ...modelB, remainingFraction: 1.1 }],
    [{ ...modelB, remainingFraction: null }],
    [{ ...modelB, resetTime: "2020-01-01T00:00:00Z" }],
  ])
    await expect(refreshApi(client, changed, metric, { fetch })).rejects.toThrow();
  const before = calls.length;
  client.googleAccess = async () => ({ binding: "x".repeat(43), access: "other" });
  await expect(refreshApi(client, changed, metric, { fetch })).rejects.toThrow("계정");
  expect(calls).toHaveLength(before);
  expect((await client.getSnapshot({})).apiConnections).toEqual(both.apiConnections);
});

test("Claude statusLine exports only live windows; One reads the relay with an encrypted path-bound key", async () => {
  const client = await setup();
  let data = quotaSnapshot(capture, now);
  expect(data).toEqual({
    captured_at: now,
    rate_limits: {
      five_hour: { used_percentage: 40, resets_at: now + 5400 },
      seven_day: { used_percentage: 100, resets_at: now + 45000 },
    },
  });
  const calls = [];
  const fetch = async (url, init) => {
    calls.push([url, init.method]);
    return quotaResponse(new Request(url, init), key, () => JSON.stringify(data), now);
  };
  const query = { auth: "relay", baseUrl: origin, key };
  for (const changes of [
    { key: "claude-secret" },
    { baseUrl: "http://example.org" },
    { baseUrl: "https://user@example.org" },
    { baseUrl: origin + "?key=test" },
    { baseUrl: "https://localhost" },
    { baseUrl: "https://192.168.1.1" },
  ])
    await expect(previewQuota(client, { ...query, ...changes }, { fetch })).rejects.toThrow();
  expect(calls).toEqual([]);
  expect(quotaResponse(new Request(relayUrl), key, () => "", now).status).toBe(401);
  const rows = await previewQuota(client, query, { fetch });
  expect(rows.map((r) => r.value)).toEqual([60, 0]);
  expect(calls).toEqual([[relayUrl, "GET"]]);
  expect(JSON.stringify(rows)).not.toContain(key);
  expect(() => parsePlan(JSON.parse(rows[0].planJson))).toThrow();
  const save = input(rows[0]);
  await expect(client.apiWidget({ ...save, credential: key })).rejects.toThrow();
  const item = await client.apiWidget(save);
  const metric = item.artifact.queries[0].metricKey;
  const snapshot = await client.getSnapshot({});
  expect(JSON.stringify(snapshot)).not.toContain(key);
  expect(snapshot.apiConnections[metric].sealedInputs).toContain("one:sealed:");
  const altered = structuredClone(snapshot);
  altered.apiConnections[metric].planJson = save.planJson.replace(
    origin,
    "https://other.example.org",
  );
  await expect(refreshApi(client, altered, metric, { fetch })).rejects.toThrow();
  expect(calls).toHaveLength(1);
  data.rate_limits.five_hour.used_percentage = 88;
  const changed = await refreshApi(client, snapshot, metric, { fetch });
  expect(changed.pinned[0].hydratedQueries[item.artifact.queries[0].id].currentValue).toBe(12);
  data.captured_at = now - 7201;
  await expect(refreshApi(client, changed, metric, { fetch })).rejects.toThrow();
  expect((await client.getSnapshot({})).apiConnections).toEqual(changed.apiConnections);
});

test("composer opens the requested service and does not authorize or fetch before a tap", async () => {
  const before = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const original = globalThis.fetch;
  const client = await setup();
  const requests = [];
  client.googleAccess = async (prompt) => {
    requests.push(prompt);
    return { binding, access: "test" };
  };
  let relayKey = key;
  const data = quotaSnapshot(capture, now);
  globalThis.fetch = async (url, init) => {
    requests.push(url);
    if (url === relayUrl)
      return quotaResponse(new Request(url, init), relayKey, () => JSON.stringify(data), now);
    return Response.json(
      url.endsWith(":loadCodeAssist")
        ? { cloudaicompanionProject: "project-test" }
        : { buckets: [modelB] },
    );
  };
  let root;
  function App() {
    const engine = useEngine(client, ":memory:");
    const [service, choose] = React.useState();
    const go = (tab, id, request) => {
      if (tab === "lab" && id === "subscriptions") choose(request);
    };
    if (!engine.snapshot) return null;
    return service ? (
      <SubscriptionQuota engine={engine} go={go} request={service} />
    ) : (
      <WidgetComposer engine={engine} compiler={{ running: "idle" }} active go={go} />
    );
  }
  const tap = async (label) => {
    const button = root.root
      .findAllByType(Button)
      .find((b) => b.props.accessibilityLabel === label || b.props.children === label);
    expect(button?.props.disabled).toBeFalsy();
    await act(async () => {
      await button.props.onPress();
    });
  };
  const fill = async (label, text) =>
    act(async () =>
      root.root
        .findAllByType(TextInput)
        .find((i) => i.props.accessibilityLabel === label)
        .props.onChangeText(text),
    );
  try {
    await act(async () => {
      root = create(
        <UnikitThemeProvider>
          <App />
        </UnikitThemeProvider>,
      );
    });
    await fill("위젯 및 설정 요청", "제미나이 한도 보여줘");
    await tap("설정 열기");
    expect(requests).toEqual([]);
    await tap("Google 승인 후 조회");
    expect(requests).toHaveLength(3);
    expect((await client.getSnapshot({})).pinned).toHaveLength(0);
    await tap("Gemini pro 보드에 추가");
    await tap("Claude");
    await fill("한도 공유 서버 주소", origin);
    await fill("One 한도 공유 키", key);
    expect(requests).toHaveLength(3);
    await tap("한도 조회");
    expect(requests.at(-1)).toBe(relayUrl);
    setSystemTime(new Date((now + 7201) * 1000));
    await tap("Claude 주간 보드에 추가");
    expect(JSON.stringify(root.toJSON())).toContain("수집 후 2시간");
    expect((await client.getSnapshot({})).pinned).toHaveLength(1);
    setSystemTime();
    await tap("Claude 주간 보드에 추가");
    const saved = await client.getSnapshot({});
    expect(saved.pinned).toHaveLength(2);
    const item = saved.pinned.find(({ artifact }) => artifact.title === "Claude 주간 잔여 한도");
    const query = item.artifact.queries[0];
    const metric = query.metricKey;
    const old = saved.apiConnections[metric];
    relayKey = "oneq_" + "r".repeat(43);
    data.rate_limits.seven_day.used_percentage = 15;
    await expect(refreshApi(client, saved, metric)).rejects.toThrow();
    await tap("연결 정보 다시 입력");
    await fill("One 한도 공유 키", relayKey);
    await tap("한도 조회");
    expect((await client.getSnapshot({})).apiConnections[metric]).toEqual(old);
    setSystemTime(new Date((now + 7201) * 1000));
    await tap("Claude 주간 공유 키 교체");
    expect((await client.getSnapshot({})).apiConnections[metric]).toEqual(old);
    setSystemTime();
    await tap("Claude 주간 공유 키 교체");
    const updated = await client.getSnapshot({});
    expect(updated.pinned).toHaveLength(2);
    expect(updated.apiConnections[metric].sealedInputs).not.toBe(old.sealedInputs);
    expect(JSON.stringify(updated)).not.toContain(relayKey);
    const sameCard = updated.pinned.find(({ artifact }) => artifact.id === item.artifact.id);
    expect(sameCard.hydratedQueries[query.id].currentValue).toBe(85);
    await expect(
      client.apiReading({
        metricKey: metric,
        lastSync: updated.apiConnections[metric].lastSync,
        value: 0,
        disconnect: false,
        previousInputs: old.sealedInputs,
        sealedInputs: old.sealedInputs,
      }),
    ).rejects.toThrow();
    data.rate_limits.seven_day.used_percentage = 24;
    const fresh = await refreshApi(client, updated, metric);
    expect(
      fresh.pinned.find(({ artifact }) => artifact.id === item.artifact.id).hydratedQueries[
        query.id
      ].currentValue,
    ).toBe(76);
  } finally {
    setSystemTime();
    await act(async () => root?.unmount());
    globalThis.fetch = original;
    globalThis.IS_REACT_ACT_ENVIRONMENT = before;
  }
});
