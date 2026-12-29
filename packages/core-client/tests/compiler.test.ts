import { describe, expect, test } from "bun:test";
import type {
  AppSnapshot,
  CompilerPayload,
  CompilerSettings,
  CompilerState,
  OneEngineClient,
  RecordCompilerRunInput,
  SubmitCompiledOutput,
} from "../src/contract";
import {
  buildCompilerMessages,
  compilerEndpoint,
  compilerModelsEndpoint,
  growthEventKey,
  parseCompilerArtifact,
  probeCompiler,
  requestChatCompletion,
  runCompilerGrowth,
  type CompilerFetch,
} from "../src/compiler";

const commits = "github.commits.daily";

const payload: CompilerPayload = {
  connectedMetrics: [
    {
      metricKey: commits,
      displayName: "일일 커밋",
      domain: "dev",
      unit: "commits",
      defaultAggregation: "sum",
      dimensions: ["repo"],
      recommendedPrimitives: ["MetricStatCard", "PeriodComparisonBar"],
      sampleDays: 14,
      latestValue: 5,
      sevenDayAvg: 4.2,
      zScore: 0.4,
    },
  ],
  today: "2026-12-08",
  evolutionStage: 2,
  activeArtifacts: [
    {
      id: "stat-github",
      version: 1,
      status: "active",
      target: "app_pinned",
      title: "커밋 현황",
      component: "MetricStatCard",
      metricKeys: [commits],
    },
  ],
  pendingArtifacts: [],
  dismissedArtifacts: [
    {
      id: "heatmap",
      version: 1,
      status: "archived",
      target: "app_autofeed",
      title: "커밋 히트맵",
      component: "ActivityHeatmap",
      metricKeys: [commits],
    },
  ],
  policyRules: ["걸음 목표"],
  allowedPrimitives: [
    "MetricStatCard",
    "ProgressRing",
    "TrendAgainstBaseline",
    "PeriodComparisonBar",
    "ActivityHeatmap",
    "CorrelationScatter",
    "ActionAlertBanner",
  ],
  osWidgetPrimitives: ["MetricStatCard", "ProgressRing", "ActivityHeatmap"],
  rawTelemetryIncluded: false,
};

const settings: CompilerSettings = {
  mode: "local",
  baseUrl: "http://192.168.0.7:1234/v1",
  apiKey: "",
  model: "test-model",
  autoGrow: true,
  updatedAt: "2026-12-08T00:00:00Z",
};

const state: CompilerState = { settings, ready: true, issues: [], lastRun: null, autoRunsToday: 0 };

const snapshot: AppSnapshot = {
  dbPath: ":memory:",
  sources: [],
  sourceSettings: [],
  pinned: [],
  autoFeed: [],
  unreadFeedKeys: [],
  credentials: {},
  apiConnections: {},
  osWidgets: [],
  archivedCount: 0,
  policies: [],
  lastTriggers: [
    { kind: "capability", fired: true, reason: "", proposedArtifactIds: ["b", "a"] },
    { kind: "maturity", fired: false, reason: "", proposedArtifactIds: [] },
    { kind: "cross_domain", fired: true, reason: "", proposedArtifactIds: ["c", "a"] },
  ],
  budget: { dailyLimit: 3, sentToday: 0, weeklyProposalLimit: 3, proposedThisWeek: 0 },
  evolutionStage: 2,
  signalMode: "cobalt",
};

const trend = JSON.stringify({
  title: "커밋 추이",
  rationale: "14일 누적으로 베이스라인 대비 추이를 보여줍니다.",
  status: "patch_pending",
  parentArtifactId: "stat-github",
  queries: [{ id: "q1", metricKey: commits, aggregation: "latest", rangeDays: 14 }],
  view: {
    id: "root",
    component: "TrendAgainstBaseline",
    props: {},
    dataBindings: { primary: "$queries.q1", baseline: "$queries.q1.baselineValue" },
    children: [],
  },
  alerts: [],
  autoAddPolicy: "manual",
});

interface ScriptedResponse {
  status?: number;
  body?: unknown;
  text?: string;
}

const reply = (content: unknown, status = 200): ScriptedResponse => ({
  status,
  body: { choices: [{ message: { content } }] },
});

interface SentRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

function fakeFetch(responses: ScriptedResponse[]) {
  const requests: SentRequest[] = [];
  let index = 0;
  const fetch: CompilerFetch = async (input, init) => {
    requests.push({
      url: input,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? (JSON.parse(init.body as string) as Record<string, unknown>) : {},
    });
    const scripted = responses[Math.min(index, responses.length - 1)]!;
    index += 1;
    return new Response(scripted.text ?? JSON.stringify(scripted.body ?? {}), {
      status: scripted.status ?? 200,
    });
  };
  return { fetch, requests };
}

interface FakeClientOptions {
  state?: CompilerState;
  payload?: CompilerPayload;
  submits?: Array<Pick<SubmitCompiledOutput, "accepted" | "retried" | "errors">>;
}

function fakeClient(options: FakeClientOptions = {}) {
  const calls: string[] = [];
  const records: RecordCompilerRunInput[] = [];
  let submitIndex = 0;
  const unused = async (): Promise<never> => {
    throw new Error("not used in this test");
  };
  const client: OneEngineClient = {
    initStore: unused,
    getSnapshot: unused,
    connectSource: unused,
    disconnectSource: unused,
    ingestSamples: unused,
    simulateGrowthEvent: unused,
    apiWidget: unused,
    apiReading: unused,
    widgetChat: unused,
    activityAction: unused,
    trialActivity: unused,
    confirmArtifact: unused,
    rollbackArtifact: unused,
    versionHistory: unused,
    restoreVersion: unused,
    dismissArtifact: unused,
    reorderPinned: unused,
    applyUserPolicy: unused,
    removeUserPolicy: unused,
    updateCompilerSettings: unused,
    updateSourceSettings: unused,
    recordSourceSync: unused,
    setCredential: unused,
    protectCredential: unused,
    markFeedRead: unused,
    setSignalMode: unused,
    getCompilerState: async () => options.state ?? state,
    getCompilerPayload: async () => options.payload ?? payload,
    submitCompiledArtifact: async ({ artifactJson }) => {
      calls.push(`submit:${artifactJson}`);
      const scripted = options.submits?.[submitIndex];
      submitIndex += 1;
      return {
        accepted: scripted?.accepted ?? true,
        retried: scripted?.retried ?? false,
        errors: scripted?.errors ?? [],
        snapshot,
      };
    },
    recordCompilerRun: async (input) => {
      calls.push(`record:${input.outcome}`);
      records.push(input);
      return {
        ...state,
        autoRunsToday: state.autoRunsToday + (input.trigger === "auto" ? 1 : 0),
        lastRun: { trigger: input.trigger, outcome: input.outcome, detail: input.detail, createdAt: "t" },
      };
    },
  };
  return { client, calls, records };
}

describe("compiler endpoints", () => {
  test("append /v1 only when the address is a bare host", () => {
    expect(compilerEndpoint("http://192.168.0.7:1234")).toBe(
      "http://192.168.0.7:1234/v1/chat/completions",
    );
    expect(compilerEndpoint("https://api.openai.com/v1/")).toBe(
      "https://api.openai.com/v1/chat/completions",
    );
    expect(compilerEndpoint("https://api.example.com/api/paas/v4")).toBe(
      "https://api.example.com/api/paas/v4/chat/completions",
    );
    expect(compilerModelsEndpoint("http://host:11434")).toBe("http://host:11434/v1/models");
  });
});

describe("compiler prompt", () => {
  test("names every metric, dimension and required binding", () => {
    const [system, user] = buildCompilerMessages(payload);
    expect(system.role).toBe("system");
    for (const needle of [
      commits,
      "dimensions: repo",
      "baseline -> baselineValue",
      "actions -> suggestedActions",
      "patch_pending",
      "osWidgetPrimitives",
    ])
      expect(system.content).toContain(needle);
    expect(user.content).toContain("Today is 2026-12-08");
    expect(user.content).toContain("걸음 목표");
    expect(JSON.parse(user.content.slice(user.content.indexOf("{")))).toEqual(payload);
  });
});

describe("compiler response parsing", () => {
  test("accepts fenced, chatty, chunked and wrapped output", () => {
    expect(JSON.parse(parseCompilerArtifact(`\`\`\`json\n${trend}\n\`\`\``))).toEqual(
      JSON.parse(trend),
    );
    expect(JSON.parse(parseCompilerArtifact(`Here it is:\n${trend}\nHope it helps.`))).toEqual(
      JSON.parse(trend),
    );
    expect(JSON.parse(parseCompilerArtifact([{ type: "text", text: trend }]))).toEqual(
      JSON.parse(trend),
    );
    expect(
      JSON.parse(parseCompilerArtifact(JSON.stringify({ artifact: JSON.parse(trend) }))),
    ).toEqual(JSON.parse(trend));
  });
  test("rejects output without a JSON object", () => {
    for (const content of ["", "no json here", "[1,2]", "{not json", '"string"'])
      expect(() => parseCompilerArtifact(content)).toThrow();
  });
});

describe("compiler request", () => {
  test("sends the API key only when one is stored and asks for JSON output", async () => {
    const local = fakeFetch([reply(trend)]);
    const content = await requestChatCompletion(settings, buildCompilerMessages(payload), {
      fetch: local.fetch,
    });
    expect(content).toBe(trend);
    expect(local.requests[0]?.url).toBe("http://192.168.0.7:1234/v1/chat/completions");
    expect(local.requests[0]?.headers.authorization).toBeUndefined();
    expect(local.requests[0]?.body).toMatchObject({
      model: "test-model",
      response_format: { type: "json_object" },
    });

    const byok = fakeFetch([reply(trend)]);
    await requestChatCompletion(
      { ...settings, mode: "byok", baseUrl: "https://example.test/v1", apiKey: "sk-test" },
      buildCompilerMessages(payload),
      { fetch: byok.fetch },
    );
    expect(byok.requests[0]?.headers.authorization).toBe("Bearer sk-test");
  });
  test("retries without response_format when the server rejects it", async () => {
    const server = fakeFetch([
      { status: 400, body: { error: { message: "unknown field response_format" } } },
      reply(trend),
    ]);
    const content = await requestChatCompletion(settings, [], { fetch: server.fetch });
    expect(content).toBe(trend);
    expect(server.requests).toHaveLength(2);
    expect(server.requests[1]?.body).not.toHaveProperty("response_format");
  });
  test("surfaces HTTP errors, timeouts and aborts", async () => {
    const broken = fakeFetch([{ status: 500, text: "server exploded" }]);
    await expect(requestChatCompletion(settings, [], { fetch: broken.fetch })).rejects.toThrow(
      "HTTP 500",
    );
    const hanging: CompilerFetch = (_input, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      });
    await expect(
      requestChatCompletion(settings, [], { fetch: hanging, timeoutMs: 20 }),
    ).rejects.toThrow("시간을 초과");
    const controller = new AbortController();
    controller.abort();
    await expect(
      requestChatCompletion(settings, [], { fetch: hanging, signal: controller.signal }),
    ).rejects.toThrow("취소");
    const refused = fakeFetch([]);
    await expect(
      requestChatCompletion(settings, [], {
        fetch: async () => {
          throw new TypeError("connection refused");
        },
      }),
    ).rejects.toThrow("connection refused");
    expect(refused.requests).toHaveLength(0);
    await expect(
      requestChatCompletion(settings, [], {
        fetch: async () => {
          throw new Error("Network request failed");
        },
      }),
    ).rejects.toThrow("네트워크 오류 (Network request failed) · 주소와 포트");
    await expect(
      probeCompiler(settings, {
        fetch: async () => {
          throw new TypeError("Failed to fetch");
        },
      }),
    ).rejects.toThrow("서버에 연결하지 못했습니다: 네트워크 오류 (Failed to fetch)");
  });
});

describe("compiler growth loop", () => {
  test("submits the compiled artifact and records an accepted run", async () => {
    const server = fakeFetch([reply(trend)]);
    const fake = fakeClient();
    const result = await runCompilerGrowth(fake.client, "manual", { fetch: server.fetch });
    expect(result.outcome).toBe("accepted");
    if (result.outcome !== "accepted") throw new Error("unreachable");
    expect(result.detail).toBe("커밋 추이");
    expect(result.state.lastRun?.outcome).toBe("accepted");
    expect(result.state.autoRunsToday).toBe(0);
    expect(fake.calls).toEqual([`submit:${trend}`, "record:accepted"]);
  });
  test("repairs a rejected artifact once before giving up", async () => {
    const server = fakeFetch([reply(trend), reply(trend)]);
    const rejected = { accepted: false, retried: false, errors: ["needs a parent"] };
    const repaired = fakeClient({ submits: [rejected, { accepted: true, retried: false, errors: [] }] });
    const result = await runCompilerGrowth(repaired.client, "auto", { fetch: server.fetch });
    expect(result.outcome).toBe("accepted");
    expect(result.state.autoRunsToday).toBe(1);
    expect(server.requests).toHaveLength(2);
    const repair = (server.requests[1]?.body.messages as Array<{ role: string; content: string }>);
    expect(repair.at(-1)?.content).toContain("needs a parent");
    expect(repair.at(-2)).toMatchObject({ role: "assistant", content: trend });

    const hopeless = fakeClient({ submits: [rejected, rejected] });
    const last = await runCompilerGrowth(hopeless.client, "auto", { fetch: server.fetch });
    expect(last.outcome).toBe("rejected");
    expect(hopeless.calls.filter((call) => call.startsWith("submit:"))).toHaveLength(2);
    expect(hopeless.records.map((run) => run.outcome)).toEqual(["rejected"]);
    if (last.outcome === "rejected") expect(last.errors).toEqual(["needs a parent"]);
  });
  test("records a failed run when the model server cannot be reached", async () => {
    const offline = fakeClient();
    const result = await runCompilerGrowth(offline.client, "auto", {
      fetch: async () => {
        throw new TypeError("connection refused");
      },
    });
    expect(result.outcome).toBe("failed");
    expect(result.detail).toContain("connection refused");
    expect(offline.records.map((run) => [run.trigger, run.outcome])).toEqual([["auto", "failed"]]);

    const unreadable = fakeClient();
    const nonsense = await runCompilerGrowth(unreadable.client, "manual", {
      fetch: fakeFetch([reply("I cannot help with that.")]).fetch,
    });
    expect(nonsense.outcome).toBe("failed");
    expect(nonsense.detail).toContain("JSON");
  });
  test("stops before any request when settings are incomplete or nothing is connected", async () => {
    const server = fakeFetch([reply(trend)]);
    const unready = fakeClient({
      state: { ...state, ready: false, issues: ["주소를 입력하세요"] },
    });
    const first = await runCompilerGrowth(unready.client, "auto", { fetch: server.fetch });
    expect(first.outcome).toBe("failed");
    expect(first.detail).toBe("컴파일러 설정이 완료되지 않았습니다: 주소를 입력하세요");
    const empty = fakeClient({ payload: { ...payload, connectedMetrics: [] } });
    const second = await runCompilerGrowth(empty.client, "auto", { fetch: server.fetch });
    expect(second.outcome).toBe("failed");
    expect(second.detail).toContain("연결된 지표가 없");
    expect(server.requests).toHaveLength(0);
    expect(unready.records).toEqual([]);
    expect(empty.records).toEqual([]);
  });
});

describe("growth event key", () => {
  test("tracks the proposals of fired triggers only", () => {
    expect(growthEventKey(snapshot)).toBe("a,b,c");
    expect(
      growthEventKey({ ...snapshot, lastTriggers: snapshot.lastTriggers.slice(1) }),
    ).toBe("a,c");
    expect(growthEventKey({ ...snapshot, lastTriggers: [] })).toBe("");
    expect(
      growthEventKey({
        ...snapshot,
        lastTriggers: snapshot.lastTriggers.map((trigger) => ({ ...trigger, fired: false })),
      }),
    ).toBe("");
  });
});

describe("connection probe", () => {
  test("counts the models the server lists", async () => {
    const server = fakeFetch([{ body: { data: [{ id: "a" }, { id: "b" }] } }]);
    expect(await probeCompiler(settings, { fetch: server.fetch })).toBe(
      "서버가 응답했습니다 · 모델 2개",
    );
    expect(server.requests[0]?.url).toBe("http://192.168.0.7:1234/v1/models");
    expect(server.requests[0]?.body).toEqual({});
    const plain = fakeFetch([{ text: "ok" }]);
    expect(await probeCompiler(settings, { fetch: plain.fetch })).toBe("서버가 응답했습니다");
    const unauthorized = fakeFetch([{ status: 401, text: "bad key" }]);
    await expect(probeCompiler(settings, { fetch: unauthorized.fetch })).rejects.toThrow(
      "HTTP 401",
    );
  });
});
