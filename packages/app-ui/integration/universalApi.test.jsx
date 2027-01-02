import React from "react";
import { afterAll, expect, test } from "bun:test";
import { create, act } from "react-test-renderer";
import { UnikitThemeProvider, Button } from "@unikit-bridge/ui";
import { TextInput } from "@unikit-bridge/ui/primitives";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { secureClient } from "@one/core-client/security";
import { webVault } from "../../core-client/src/webVault";
import { due, refreshApi } from "@one/core-client/api";
import { WidgetComposer } from "../src/surfaces/WidgetComposer";
import { CodexProvider } from "../src/surfaces/CodexConnection";
import { useCompiler } from "../src/useCompiler";
import { useEngine } from "../src/useEngine";

afterAll(disposeBunOneClient);
const server = "https://chat.example.org/v1";
const address = "https://energy.example.org/v2";
const docs = "https://docs.example.org/openapi.json";

async function withChat(fetch, run, bridge) {
  const before = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const original = globalThis.fetch;
  globalThis.fetch = fetch;
  const aes = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  const client = secureClient(
    createBunOneClient(),
    webVault(async () => aes),
    new Map(),
  );
  await client.initStore({ dbPath: ":memory:" });
  await client.updateCompilerSettings({
    baseUrl: server,
    mode: "byok",
    model: "chat/first",
    autoGrow: false,
    apiKey: "test-chat-key",
  });
  client.initStore = () => client.getSnapshot({});
  let root;
  const nav = [];
  function App() {
    const engine = useEngine(client, ":memory:");
    const compiler = useCompiler(engine);
    if (!engine.snapshot || !compiler.state) return null;
    return (
      <WidgetComposer
        engine={engine}
        compiler={compiler}
        active
        go={(...route) => nav.push(route)}
      />
    );
  }
  const button = (label) =>
    root.root
      .findAllByType(Button)
      .find((b) => b.props.accessibilityLabel === label || b.props.children === label);
  const tap = async (label) => {
    const b = button(label);
    expect(b, label).toBeDefined();
    expect(b.props.disabled, label).toBeFalsy();
    await act(async () => {
      await b.props.onPress();
    });
  };
  const input = (label) =>
    root.root.findAllByType(TextInput).find((node) => node.props.accessibilityLabel === label);
  const fill = (label, text) =>
    act(async () => {
      input(label).props.onChangeText(text);
    });
  try {
    await act(async () => {
      root = create(
        <UnikitThemeProvider>
          <CodexProvider bridge={bridge} open={async () => {}}>
            <App />
          </CodexProvider>
        </UnikitThemeProvider>,
      );
    });
    await run({ client, root, button, tap, input, fill, nav });
  } finally {
    await act(async () => root?.unmount());
    globalThis.fetch = original;
    globalThis.IS_REACT_ACT_ENVIRONMENT = before;
  }
}

test("a Korean exchange rate request proposes a real URL and does not call chat or fetch before approval", async () => {
  const calls = [];
  await withChat(
    async (url, init) => {
      calls.push([url, init.headers]);
      return Response.json({ rates: { KRW: 1345.25 } });
    },
    async ({ client, root, fill, tap }) => {
      await fill("위젯 및 설정 요청", "오늘 원달러 환율 알려줘");
      await tap("API 찾기");
      expect(calls).toHaveLength(0);
      expect(JSON.stringify(root.toJSON())).toContain("api.frankfurter.dev");
      await tap("한 번 조회해 미리보기");
      expect(calls).toEqual([
        [
          "https://api.frankfurter.dev/v1/latest?base=USD&symbols=KRW",
          { accept: "application/json" },
        ],
      ]);
      expect((await client.getSnapshot({})).pinned).toHaveLength(0);
      await tap("연결하고 추가");
      const card = (await client.getSnapshot({})).pinned[0];
      expect(card.hydratedQueries[card.artifact.queries[0].id].currentValue).toBe(1345.25);
    },
  );
});

test("explicit API search stays local, hides query credentials and explains invalid queries", async () => {
  const calls = [];
  const directory = "https://api.apis.guru/v2";
  const spec = directory + "/specs/spotify.com/v1/openapi.json";
  await withChat(
    async (url) => {
      calls.push(url);
      if (url.endsWith("providers.json")) return Response.json({ data: ["spotify.com"] });
      if (url.endsWith("spotify.com.json"))
        return Response.json({ apis: { spotify: { swaggerUrl: spec } } });
      const field = (name) => ({ name, in: "query", required: true });
      return Response.json({
        openapi: "3.0.0",
        servers: [{ url: "https://api.spotify.com/v1" }],
        "x-weather-query": { type: "apiKey", in: "query", name: "appid" },
        components: {
          securitySchemes: {
            app: { $ref: "#/x-weather-query" },
            header: { type: "apiKey", in: "header", name: "X-API-Key" },
          },
        },
        paths: {
          "/private": {
            get: { security: [{ app: [] }, { header: [] }], parameters: [field("appid")] },
          },
          "/search": { get: { summary: "Search", parameters: [field("q"), field("type")] } },
        },
      });
    },
    async ({ root, tap, fill, input, button }) => {
      for (const request of ["Spotify API를 찾아줘", "Spotify API 주소도 직접 알아서 찾아줘"]) {
        await fill("위젯 및 설정 요청", request);
        await tap("API 찾기");
        expect(input("서비스 또는 지표 검색").props.value).toBe("Spotify");
        await tap("뒤로");
      }
      expect(calls).toHaveLength(0);
      await tap("API 찾기");
      await tap("공개 목록 검색");
      expect(JSON.stringify(root.toJSON())).not.toContain("appid");
      await tap("Search · GET https://api.spotify.com/v1/search?q={q}&type={type}");
      await fill("type", "album,track");
      await fill("q", "abc&key=value");
      expect(button("조회 주소 확인").props.disabled).toBe(true);
      expect(JSON.stringify(root.toJSON())).toContain("입력값을 확인하세요");
      await fill("q", "Miles Davis");
      await tap("조회 주소 확인");
      expect(input("API 주소").props.value).toBe(
        "https://api.spotify.com/v1/search?q=Miles%20Davis&type=album,track",
      );
      expect(calls).toHaveLength(3);
    },
  );
});

test("troubleshooting an API connection does not open the directory", async () => {
  await withChat(
    async () => {
      throw Error("unexpected request");
    },
    async ({ fill, button }) => {
      await fill("위젯 및 설정 요청", "Spotify API를 연결할 때 401이 나와. 원인이 뭐야?");
      expect(button("보내기")).toBeDefined();
      expect(button("API 찾기")).toBeUndefined();
    },
  );
});

test("model suggests only a service name; directory and reading each require a tap and never receive the chat or its key", async () => {
  const calls = [];
  const directory = "https://api.apis.guru/v2";
  const spec = directory + "/specs/solar.example/v1/openapi.json";
  const url = "https://data.solar.example/current/{site}";
  const bridge = {
    status: async () => ({ state: "ready", model: "chat" }),
    generate: async () => JSON.stringify({ findApi: "solar output" }),
  };
  await withChat(
    async (address, init) => {
      calls.push(address);
      expect(init.headers).toEqual({ accept: "application/json" });
      if (address === directory + "/providers.json")
        return Response.json({ data: ["solar.example"] });
      if (address === directory + "/solar.example.json")
        return Response.json({ apis: { solar: { swaggerUrl: spec } } });
      if (address === spec)
        return Response.json({
          openapi: "3.0.0",
          servers: [{ url: "https://data.solar.example" }],
          paths: { "/current/{site}": { get: { summary: "Power output" } } },
        });
      return Response.json({ watts: 312 });
    },
    async ({ client, button, tap, input, fill }) => {
      await fill("위젯 및 설정 요청", "우리 집 태양광 발전량을 가져와 줘");
      await tap("보내기");
      expect(input("서비스 또는 지표 검색").props.value).toBe("solar output");
      expect(calls).toHaveLength(0);
      await tap("공개 목록 검색");
      await tap(`Power output · GET ${url}`);
      await fill("site", "../wrong");
      expect(button("조회 주소 확인").props.disabled).toBe(true);
      await fill("site", "roof");
      await tap("조회 주소 확인");
      expect(input("API 주소").props.value).toBe("https://data.solar.example/current/roof");
      await tap("뒤로");
      await tap("조회 주소 확인");
      expect(calls).toEqual([
        directory + "/providers.json",
        directory + "/solar.example.json",
        spec,
      ]);
      await tap("한 번 조회");
      await tap("watts");
      await tap("위젯 미리보기");
      expect((await client.getSnapshot({})).pinned).toHaveLength(0);
      await tap("연결하고 추가");
      expect((await client.getSnapshot({})).pinned).toHaveLength(1);
      expect(calls[3]).toBe("https://data.solar.example/current/roof");
      expect(calls).toHaveLength(4);
    },
    bridge,
  );
});

test("a document and an authenticated JSON reading require separate approvals, persist only on save and refresh the chosen aggregate", async () => {
  const requests = [];
  let values = [0, 40, 20];
  await withChat(
    async (url, init) => {
      requests.push([url, init.method, init.headers]);
      if (url === docs)
        return Response.json({
          openapi: "3.1.0",
          servers: [{ url: address }],
          paths: {
            "/daily": { get: {} },
            "/delete": { post: {} },
            "/private/{id}": { get: {} },
            "/bad": { servers: [{ url: "https://127.0.0.1" }], get: {} },
          },
        });
      if (url !== address + "/daily" || init.headers["x-api-key"] !== "test-energy-key")
        throw Error("unexpected");
      return Response.json({
        private: "not-a-reading",
        hours: values.map((watts) => ({ watts })),
        today: { kwh: 12.3 },
      });
    },
    async ({ client, button, tap, fill, input, nav, root }) => {
      await fill("위젯 및 설정 요청", `전력 사용량을 보여줘 ${docs}`);
      await tap("API 연결 열기");
      expect(input("API 주소").props.value).toBe(docs);
      expect(requests).toHaveLength(0);
      await tap("Bearer");
      await fill("읽기 전용 API 키", "test-docs-key");
      await tap("한 번 조회");
      expect(requests[0]).toEqual([
        docs,
        "GET",
        { accept: "application/json", authorization: "Bearer test-docs-key" },
      ]);
      expect(button("GET /delete")).toBeUndefined();
      expect(button("GET /bad")).toBeUndefined();
      expect(button("GET /private/{id}")).toBeUndefined();
      await tap("GET /daily");
      expect(input("API 주소").props.value).toBe(address + "/daily");
      await tap("Bearer");
      await fill("읽기 전용 API 키", "discard-this");
      await tap("뒤로");
      await tap("GET /daily");
      expect(input("읽기 전용 API 키")).toBeUndefined();
      await tap("x-api-key");
      expect(input("읽기 전용 API 키").props.value).toBe("");
      await fill("읽기 전용 API 키", "test-energy-key");
      expect(requests).toHaveLength(1);
      await tap("한 번 조회");
      expect(JSON.stringify(root.toJSON())).not.toContain("not-a-reading");
      expect(button("today.kwh")).toBeDefined();
      await tap("hours.*.watts");
      await tap("평균");
      await fill("위젯 이름", "평균 전력");
      await fill("단위", "W");
      await tap("2시간");
      await tap("위젯 미리보기");
      const preview = await client.getSnapshot({});
      expect(preview.apiConnections).toEqual({});
      expect(preview.pinned).toHaveLength(0);
      expect(preview.credentials).toEqual({});
      await tap("연결하고 추가");
      expect(requests).toHaveLength(2);
      expect(requests[1][2].authorization).toBeUndefined();
      expect(nav[0][0]).toBe("pinned");
      const saved = await client.getSnapshot({});
      const item = saved.pinned[0];
      const query = item.artifact.queries[0];
      expect(item.hydratedQueries[query.id].currentValue).toBe(20);
      expect(JSON.stringify(saved)).not.toMatch(
        /not-a-reading|test-energy-key|test-docs-key|test-chat-key/,
      );
      const record = saved.apiConnections[query.metricKey];
      expect(due(record, new Date(Date.now() + 7210000))).toBe(true);
      values = [0, 50];
      const updated = await refreshApi(client, saved, query.metricKey);
      expect(updated.pinned[0].hydratedQueries[query.id].currentValue).toBe(25);
      values = [];
      await expect(refreshApi(client, updated, query.metricKey)).rejects.toThrow();
      expect((await client.getSnapshot({})).apiConnections).toEqual(updated.apiConnections);
    },
  );
});

test("a saved cloud model can be found, persisted and used alongside Codex without sharing draft or credentials during discovery", async () => {
  const requests = [];
  let fail = true;
  const received = Array.from({ length: 5 }, () => Promise.withResolvers());
  const codexRequests = [];
  const sent = (index) =>
    act(async () => {
      await received[index].promise;
    });
  const bridge = {
    status: async () => ({ state: "ready", model: "device" }),
    models: async () => ["device", "other"],
    generate: async (prompt) => {
      codexRequests.push(prompt);
      return JSON.stringify({ question: "언제인가요?" });
    },
  };
  await withChat(
    async (url, init) => {
      received[requests.length]?.resolve();
      requests.push([url, init]);
      if (url === server + "/models") {
        if (fail) return new Response("private-error", { status: 403 });
        return Response.json({
          data: [
            { id: "chat/first" },
            ...Array.from({ length: 20 }, (_, i) => ({ id: `chat/model-${i}` })),
            { id: "x\ny" },
            { id: "chat/first" },
          ],
        });
      }
      return Response.json({
        choices: [{ message: { content: JSON.stringify({ question: "어느 지역인가요?" }) } }],
      });
    },
    async ({ client, root, tap, input, fill, button }) => {
      const before = (await client.getCompilerState({})).settings;
      await fill("위젯 및 설정 요청", "내일의 일출 시각을 알려줘");
      await tap("모델 변경: device");
      expect(requests).toHaveLength(0);
      await tap("클라우드 AI 사용");
      await sent(0);
      expect(requests[0][1].headers.authorization).toBe("Bearer test-chat-key");
      expect(requests[0][1].body).toBeUndefined();
      expect(JSON.stringify(root.toJSON())).not.toContain("private-error");
      fail = false;
      await tap("다시 불러오기");
      await sent(1);
      expect(button("chat/first · 선택됨").props.disabled).toBe(true);
      await fill("모델 검색", "model-19");
      await tap("chat/model-19");
      expect(input("위젯 및 설정 요청").props.value).toBe("내일의 일출 시각을 알려줘");
      const saved = (await client.getCompilerState({})).settings;
      expect(saved).toEqual({ ...before, model: "chat/model-19", updatedAt: saved.updatedAt });
      await tap("보내기");
      await sent(2);
      expect(requests[2][0]).toBe(server + "/chat/completions");
      expect(JSON.parse(requests[2][1].body).model).toBe("chat/model-19");
      await tap("모델 변경: chat/model-19");
      await sent(3);
      await tap("chat/first");
      await fill("위젯 및 설정 요청", "서울로 부탁해");
      await tap("보내기");
      await sent(4);
      const followup = JSON.parse(requests[4][1].body);
      expect(followup.model).toBe("chat/first");
      expect(followup.messages[0].content).toContain("어느 지역인가요?");
      expect(followup.messages[0].content).toContain("내일의 일출 시각을 알려줘");
      await tap("모델 변경: chat/first");
      await tap("Codex 사용");
      await tap("닫기");
      expect(button("모델 변경: device")).toBeDefined();
      await fill("위젯 및 설정 요청", "내일의 달 모양을 알려줘");
      await tap("보내기");
      expect(codexRequests[0]).not.toContain("서울로 부탁해");
    },
    bridge,
  );
});
