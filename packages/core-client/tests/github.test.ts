import { describe, expect, test } from "bun:test";
import {
  GITHUB_COMMITS,
  GITHUB_PRS,
  collectGithubSamples,
  getGithubLogin,
  listGithubRepos,
  localDay,
  parseRepoList,
  startGithubDeviceLogin,
  windowDays,
} from "../src/github";
import type { AppSnapshot, OneEngineClient, SourceSettings } from "../src/contract";
import { recentlySyncedPublicGithub } from "../src/connections";
import {
  healthSamples,
  syncGithub,
  syncHealthConnect,
  syncHealthKit,
  type HealthConnectConnector,
} from "../src/sources";

const now = new Date("2026-12-08T10:00:00");
const utcDay = (iso: string) => iso.slice(0, 10);
const emptySnapshot: AppSnapshot = {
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
  lastTriggers: [],
  budget: { dailyLimit: 3, sentToday: 0, weeklyProposalLimit: 3, proposedThisWeek: 0 },
  evolutionStage: 0,
  signalMode: "cobalt",
};

type Reply = { status?: number; body: unknown; headers?: Record<string, string> };
type Route = Reply | ((url: URL) => Reply);

function router(routes: Record<string, Route>) {
  const calls: string[] = [];
  const headers: Record<string, string>[] = [];
  const fetch = async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    calls.push(url.pathname + url.search);
    headers.push(init?.headers as Record<string, string>);
    const route = routes[url.pathname];
    if (!route) return new Response("not mocked", { status: 500 });
    const result = typeof route === "function" ? route(url) : route;
    return new Response(JSON.stringify(result.body), {
      status: result.status ?? 200,
      headers: { "content-type": "application/json", ...result.headers },
    });
  };
  return { fetch, calls, headers };
}

const commit = (date: string) => ({ sha: date, commit: { author: { date } } });
const pull = (merged: string | null, updated: string) => ({ merged_at: merged, updated_at: updated });

function githubSettings(repos: string[]): SourceSettings {
  return {
    source: "github",
    realData: true,
    account: "loopy-lim",
    token: "",
    repos,
    syncDays: 3,
    autoSync: true,
    updatedAt: "",
    lastSyncAt: null,
    lastSyncDetail: null,
  };
}

describe("github helpers", () => {
  test("parses repo lists from commas, whitespace and urls", () => {
    expect(
      parseRepoList(" one, One-ui\nleftcar https://github.com/loopy-lim/unikit-bridge ,scriptca/"),
    ).toEqual(["one", "One-ui", "leftcar", "unikit-bridge", "scriptca"]);
  });

  test("builds an inclusive day window ending today", () => {
    expect(localDay(now)).toBe("2026-12-08");
    expect(windowDays("2026-12-08", 3)).toEqual(["2026-12-06", "2026-12-07", "2026-12-08"]);
    expect(windowDays("2026-01-03", 2)).toEqual(["2026-01-02", "2026-01-03"]);
  });
});

describe("github sample collection", () => {
  test("aggregates paginated commits and merged pull requests per local day", async () => {
    const api = router({
      "/repos/loopy-lim/one/commits": (url) =>
        url.searchParams.get("page") === "2"
          ? { body: [commit("2026-12-08T02:00:00Z"), commit("2026-12-05T02:00:00Z")] }
          : {
              body: [commit("2026-12-06T23:30:00Z"), commit("2026-12-08T01:00:00Z")],
              headers: {
                link: '<https://api.github.com/repos/loopy-lim/one/commits?page=2>; rel="next"',
              },
            },
      "/repos/loopy-lim/one/pulls": {
        body: [
          pull("2026-12-07T10:00:00Z", "2026-12-08T10:00:00Z"),
          pull(null, "2026-12-08T09:00:00Z"),
          pull("2026-12-04T10:00:00Z", "2026-12-05T10:00:00Z"),
          pull("2026-12-06T10:00:00Z", "2026-12-05T10:00:00Z"),
        ],
      },
      "/repos/loopy-lim/quiet/commits": { body: [] },
      "/repos/loopy-lim/quiet/pulls": { body: [] },
    });

    const result = await collectGithubSamples(
      { owner: "loopy-lim", repos: ["one", "quiet"], days: 3 },
      { fetch: api.fetch, now, dayOf: utcDay },
    );

    expect(result.owner).toBe("loopy-lim");
    expect(result.repos).toEqual(["one"]);
    expect(result.days).toBe(3);
    expect(result.requests).toBe(5);
    expect(api.calls[0]).toBe(
      `/repos/loopy-lim/one/commits?since=${new Date("2026-12-06T00:00:00").toISOString()}&per_page=100`,
    );
    const value = (metric: string, day: string) =>
      result.samples.find((sample) => sample.metricKey === metric && sample.timestamp === day)
        ?.value;
    expect(value(GITHUB_COMMITS, "2026-12-06")).toBe(1);
    expect(value(GITHUB_COMMITS, "2026-12-07")).toBe(0);
    expect(value(GITHUB_COMMITS, "2026-12-08")).toBe(2);
    expect(value(GITHUB_PRS, "2026-12-07")).toBe(1);
    expect(value(GITHUB_PRS, "2026-12-06")).toBe(0);
    expect(result.samples).toHaveLength(6);
    expect(result.samples.every((sample) => sample.dimensions.repo === "one")).toBe(true);
    expect(result.samples[0]).toMatchObject({
      id: "github:commits:loopy-lim/one:2026-12-06",
      sourceRecordId: "github:commits:loopy-lim/one:2026-12-06",
    });
  });

  test("lists the owner's active repositories and uses the canonical login", async () => {
    const api = router({
      "/users/Loopy-Lim/repos": {
        body: [
          { name: "tauri", owner: { login: "loopy-lim" }, fork: true, archived: false },
          { name: "leftcar", owner: { login: "loopy-lim" }, fork: false, archived: false },
          { name: "blog", owner: { login: "loopy-lim" }, fork: false, archived: true },
          { name: "one", owner: { login: "loopy-lim" }, fork: false, archived: false },
        ],
      },
      "/repos/loopy-lim/leftcar/commits": { body: [] },
      "/repos/loopy-lim/leftcar/pulls": { body: [] },
      "/repos/loopy-lim/one/commits": { body: [commit("2026-12-08T02:00:00Z")] },
      "/repos/loopy-lim/one/pulls": { body: [] },
    });
    const result = await collectGithubSamples(
      { owner: "Loopy-Lim", repos: [], days: 2, token: "ghp_x" },
      { fetch: api.fetch, now, dayOf: utcDay },
    );
    expect(api.calls[0]).toBe("/users/Loopy-Lim/repos?per_page=100&sort=pushed&direction=desc");
    expect(result.owner).toBe("loopy-lim");
    expect(result.repos).toEqual(["one"]);
    expect(api.headers.every((headers) => headers.authorization === "Bearer ghp_x")).toBe(true);
  });

  test("distinguishes login, saved credentials and anonymous GitHub 401 responses", async () => {
    const denied = { status: 401, body: { message: "do-not-show" } };
    const api = router({ "/user": denied, "/users/test/repos": denied });
    await expect(getGithubLogin("gho_demo", api)).rejects.toThrow("방금 발급한");
    await expect(listGithubRepos("test", api, "ghp_demo")).rejects.toThrow("저장소 목록");
    await expect(listGithubRepos("test", api)).rejects.toThrow("공개 저장소");
    expect(api.headers[2]?.authorization).toBeUndefined();
  });

  test("only an authenticated interactive sync checks a rejected credential once", async () => {
    const denied = { status: 401, body: { message: "do-not-display" } };
    for (const [status, hint] of [[200, "계정 인증은 정상"], [401, "다시 로그인"], [503, "확인하지 못"]] as const) {
      const api = router({
        "/users/test/repos": denied,
        "/user": { status, body: status === 200 ? { login: "test" } : denied.body },
      });
      const request = listGithubRepos("test", { ...api, verifyOnUnauthorized: true }, "ghp_demo");
      await expect(request).rejects.toThrow(hint);
      expect(api.calls.map((url) => url.split("?")[0])).toEqual(["/users/test/repos", "/user"]);
      expect(api.headers.map((h) => h.authorization)).toEqual(["Bearer ghp_demo", "Bearer ghp_demo"]);
    }
    const api = router({ "/users/test/repos": denied, "/user": denied });
    const interactive = { ...api, verifyOnUnauthorized: true };
    await expect(listGithubRepos("test", interactive)).rejects.toThrow("공개 저장소");
    await expect(getGithubLogin("gho_demo", interactive)).rejects.toThrow("방금 발급한");
    expect(api.calls).toHaveLength(2);
  });

  test("sends a pasted GitHub authorization header once, never a device approval code", async () => {
    const api = router({ "/users/test/repos": { body: [] } });
    for (const token of ["ghp_demo", "Bearer ghp_demo", "Authorization: token ghp_demo"]) {
      await listGithubRepos("test", api, token);
      expect(api.headers.at(-1)?.authorization).toBe("Bearer ghp_demo");
    }
    await expect(listGithubRepos("test", api, "ABCD-EFGH")).rejects.toThrow("승인 코드");
    expect(api.calls).toHaveLength(3);
  });

  test("skips empty repositories, not arbitrary conflicts", async () => {
    const plan = { owner: "example", repos: ["new", "active"], days: 3 };
    const api = router({
      "/repos/example/new/commits": { status: 409, body: { message: "Git Repository is empty." } },
      "/repos/example/active/commits": { body: [commit("2026-12-08T02:00:00Z")] },
      "/repos/example/active/pulls": { body: [] },
    });
    const result = await collectGithubSamples(plan, { ...api, now, dayOf: utcDay });
    expect(result.repos).toEqual(["active"]);
    expect(api.calls).toHaveLength(3);
    const conflict = router({ "/repos/example/new/commits": { status: 409, body: {} } });
    await expect(collectGithubSamples(plan, conflict)).rejects.toThrow("409");
  });

  test("honors secondary rate limits before suggesting repository permission changes", async () => {
    const api = router({
      "/users/example/repos": { status: 403, headers: { "retry-after": "60" }, body: {} },
    });
    await expect(listGithubRepos("example", api)).rejects.toThrow(/요청 한도.*\d+:\d{2} 이후/);
  });

  test("explains missing repositories and exhausted request limits", async () => {
    const missing = router({
      "/repos/loopy-lim/gone/commits": { status: 404, body: { message: "Not Found" } },
    });
    await expect(
      collectGithubSamples({ owner: "loopy-lim", repos: ["gone"], days: 3 }, { fetch: missing.fetch }),
    ).rejects.toThrow("GitHub loopy-lim/gone: 저장소나 계정을 찾을 수 없습니다");

    const limited = router({
      "/repos/loopy-lim/one/commits": {
        status: 403,
        headers: { "x-ratelimit-remaining": "0" },
        body: { message: "API rate limit exceeded" },
      },
    });
    await expect(
      collectGithubSamples({ owner: "loopy-lim", repos: ["one"], days: 3 }, { fetch: limited.fetch }),
    ).rejects.toThrow("요청 한도");
  });
});

function fakeClient(snapshot: Partial<AppSnapshot> = {}) {
  const calls: string[] = [];
  const ingested: unknown[] = [];
  let current: AppSnapshot = { ...emptySnapshot, ...snapshot };
  const update = (next: AppSnapshot) => {
    current = next;
    return next;
  };
  const client: OneEngineClient = {
    ...({} as OneEngineClient),
    getSnapshot: async () => current,
    connectSource: async ({ source, seedDays }) => {
      calls.push(`connect:${source}:${seedDays}`);
      return current;
    },
    ingestSamples: async ({ samples, runTriggers }) => {
      calls.push(`ingest:${samples.length}:${runTriggers}`);
      ingested.push(samples);
      return current;
    },
    updateSourceSettings: async (input) => {
      calls.push(`settings:${input.source}:${input.realData}`);
      return update({
        ...current,
        sourceSettings: [
          { ...(current.sourceSettings[0] ?? githubSettings([])), ...input, updatedAt: "now" },
          ...current.sourceSettings.slice(1),
        ],
      });
    },
    recordSourceSync: async ({ source, outcome, detail }) => {
      calls.push(`record:${source}:${outcome}:${detail}`);
      return update({
        ...current,
        sourceSettings: current.sourceSettings.map((item) =>
          item.source === source ? { ...item, lastSyncAt: "now", lastSyncDetail: detail, lastSyncOutcome: outcome } : item,
        ),
      });
    },
  };
  return { client, calls, ingested };
}

describe("source sync", () => {
  test("only recent successful anonymous syncs suppress another app launch refresh", () => {
    const at = now.getTime();
    const saved = {
      ...githubSettings([]),
      lastSyncAt: now.toISOString(),
      lastSyncOutcome: "accepted",
    };
    expect(recentlySyncedPublicGithub(saved, at + 899_999)).toBe(true);
    expect(recentlySyncedPublicGithub(saved, at + 900_000)).toBe(false);
    expect(recentlySyncedPublicGithub(saved, at - 1)).toBe(false);
    expect(recentlySyncedPublicGithub({ ...saved, token: "ghp_fixture" }, at)).toBe(false);
    expect(recentlySyncedPublicGithub({ ...saved, lastSyncOutcome: "failed" }, at)).toBe(false);
    expect(recentlySyncedPublicGithub({ ...saved, source: "health_connect" }, at)).toBe(false);
  });

  test("a rejected token retries only automatic public discovery, without reusing credentials", async () => {
    for (const verifyOnUnauthorized of [false, true]) {
      const settings = { ...githubSettings([]), token: "ghp_fixture" };
      const fake = fakeClient({ sourceSettings: [settings] });
      const paths: string[] = [];
      const result = await syncGithub(fake.client, settings, {
        now,
        dayOf: utcDay,
        verifyOnUnauthorized,
        fetch: async (input, init) => {
          const path = new URL(input).pathname;
          const authenticated = new Headers(init?.headers).has("authorization");
          paths.push(`${authenticated ? "auth" : "public"}:${path}`);
          if (authenticated) return Response.json({}, { status: 401 });
          if (path.endsWith("/repos"))
            return Response.json([
              { name: "one", owner: { login: "loopy-lim" } },
              { name: "private", owner: { login: "loopy-lim" }, private: true },
            ]);
          return Response.json(path.endsWith("/commits") ? [commit("2026-12-08T02:00:00Z")] : []);
        },
      });
      expect(paths).toEqual([
        "auth:/users/loopy-lim/repos",
        ...(verifyOnUnauthorized ? ["auth:/user"] : []),
        "public:/users/loopy-lim/repos",
        "public:/repos/loopy-lim/one/commits",
        "public:/repos/loopy-lim/one/pulls",
      ]);
      expect(result.outcome).toBe("accepted");
      expect(result.detail).toContain("공개 저장소만");
      expect(result.detail).toContain("커밋 1건");
      const saved = result.snapshot!.sourceSettings[0]!;
      expect(saved).toMatchObject({ token: settings.token, lastSyncOutcome: "accepted" });
      expect(
        recentlySyncedPublicGithub({ ...saved, lastSyncAt: now.toISOString() }, now.getTime()),
      ).toBe(true);
    }
  });

  test("anonymous fallback is bounded and never used for named repos or rate limits", async () => {
    for (const [repos, status, attempts] of [
      [[], 401, 2],
      [["private"], 401, 1],
      [[], 403, 1],
      [[], 429, 1],
    ] as const) {
      const settings = { ...githubSettings([...repos]), token: "ghp_fixture" };
      const fake = fakeClient({ sourceSettings: [settings] });
      const calls: boolean[] = [];
      const result = await syncGithub(fake.client, settings, {
        fetch: async (_, init) => {
          calls.push(new Headers(init?.headers).has("authorization"));
          return Response.json({ message: settings.token }, { status });
        },
      });
      expect(calls).toEqual(attempts === 1 ? [true] : [true, false]);
      expect(result.outcome).toBe("failed");
      expect(result.detail).not.toContain(settings.token);
      expect(fake.ingested).toEqual([]);
    }
  });

  test("a quiet repository is an accepted sync, not a missing repository", async () => {
    const api = router({
      "/repos/loopy-lim/quiet/commits": { body: [] },
      "/repos/loopy-lim/quiet/pulls": { body: [] },
    });
    const settings = githubSettings(["quiet"]);
    const fake = fakeClient({ sourceSettings: [settings] });
    const result = await syncGithub(fake.client, settings, {
      fetch: api.fetch,
      now,
      dayOf: utcDay,
    });
    expect(result.outcome).toBe("accepted");
    expect(result.detail).toBe("최근 3일 동안 커밋·병합 활동이 없어요.");
  });

  test("github sync connects without seeds, ingests and records the outcome", async () => {
    const api = router({
      "/repos/loopy-lim/one/commits": { body: [commit("2026-12-08T02:00:00Z")] },
      "/repos/loopy-lim/one/pulls": { body: [] },
    });
    const fake = fakeClient({ sourceSettings: [githubSettings(["one"])] });
    const result = await syncGithub(fake.client, githubSettings(["one"]), {
      fetch: api.fetch,
      now,
      dayOf: utcDay,
    });
    expect(result.outcome).toBe("accepted");
    expect(result.detail).toBe("3일 · 커밋 1건 · 병합 PR 0건");
    expect(fake.calls).toEqual([
      "connect:github:0",
      "ingest:6:true",
      "record:github:accepted:3일 · 커밋 1건 · 병합 PR 0건",
    ]);
    expect(result.snapshot?.sourceSettings[0].lastSyncDetail).toBe(result.detail);
  });

  test("github sync failures are recorded on the source", async () => {
    const api = router({ "/repos/loopy-lim/one/commits": { status: 404, body: {} } });
    const fake = fakeClient({ sourceSettings: [githubSettings(["one"])] });
    const result = await syncGithub(fake.client, githubSettings(["one"]), { fetch: api.fetch });
    expect(result.outcome).toBe("failed");
    expect(result.detail).toContain("찾을 수 없습니다");
    expect(fake.calls).toEqual(["record:github:failed:" + result.detail]);
    expect(result.snapshot?.sourceSettings[0].lastSyncAt).toBe("now");

    const blank = fakeClient();
    const missing = await syncGithub(blank.client, { ...githubSettings([]), account: " " });
    expect(missing.outcome).toBe("failed");
    expect(missing.detail).toContain("사용자명");
    expect(blank.calls).toEqual(["record:github:failed:" + missing.detail]);
  });

  test("health connect samples carry one total series per metric and day", () => {
    const samples = healthSamples([
      { day: "2026-12-07", steps: 8120, sleepHours: 7.4 },
      { day: "2026-12-08", steps: 0, sleepHours: null },
    ]);
    expect(samples).toEqual([
      {
        id: "health_connect:steps:2026-12-07",
        metricKey: "health.steps.daily",
        timestamp: "2026-12-07",
        value: 8120,
        dimensions: { activity: "total" },
        sourceRecordId: "health_connect:steps:2026-12-07",
      },
      {
        id: "health_connect:sleep:2026-12-07",
        metricKey: "health.sleep.duration",
        timestamp: "2026-12-07",
        value: 7.4,
        dimensions: { stage: "total" },
        sourceRecordId: "health_connect:sleep:2026-12-07",
      },
    ]);
  });

  test("health connect sync asks for access once, switches the source to real data and records", async () => {
    const events: string[] = [];
    const connector: HealthConnectConnector = {
      status: async () => "available",
      hasAccess: async () => false,
      requestAccess: async () => {
        events.push("request");
        return true;
      },
      readDaily: async (today, days) => {
        events.push(`read:${today}:${days}`);
        return [{ day: today, steps: 9000, sleepHours: 6.5 }];
      },
    };
    const fake = fakeClient({ sourceSettings: [{ ...githubSettings([]), source: "health_connect", realData: false }] });
    const result = await syncHealthConnect(fake.client, connector, 30, { now });
    expect(events).toEqual(["request", "read:2026-12-08:30"]);
    expect(fake.calls).toEqual([
      "settings:health_connect:true",
      "connect:health_connect:0",
      "ingest:2:true",
      "record:health_connect:accepted:30일 · 걸음 1일 · 수면 1일",
    ]);
    expect(result.outcome).toBe("accepted");
  });

  test("healthkit samples and sync use the healthkit source prefix and settings", async () => {
    expect(
      healthSamples([{ day: "2026-12-08", steps: 5000, sleepHours: 7 }], "healthkit"),
    ).toEqual([
      {
        id: "healthkit:steps:2026-12-08",
        metricKey: "health.steps.daily",
        timestamp: "2026-12-08",
        value: 5000,
        dimensions: { activity: "total" },
        sourceRecordId: "healthkit:steps:2026-12-08",
      },
      {
        id: "healthkit:sleep:2026-12-08",
        metricKey: "health.sleep.duration",
        timestamp: "2026-12-08",
        value: 7,
        dimensions: { stage: "total" },
        sourceRecordId: "healthkit:sleep:2026-12-08",
      },
    ]);
    const connector: HealthConnectConnector = {
      status: async () => "available",
      hasAccess: async () => true,
      requestAccess: async () => true,
      readDaily: async () => [{ day: "2026-12-08", steps: 5000, sleepHours: 7 }],
    };
    const fake = fakeClient({
      sourceSettings: [{ ...githubSettings([]), source: "healthkit", realData: false }],
    });
    const result = await syncHealthKit(fake.client, connector, 30, { now });
    expect(result.outcome).toBe("accepted");
    expect(fake.calls).toEqual([
      "settings:healthkit:true",
      "connect:healthkit:0",
      "ingest:2:true",
      "record:healthkit:accepted:30일 · 걸음 1일 · 수면 1일",
    ]);
  });

  test("health connect sync reports denied permission without touching samples", async () => {
    const connector: HealthConnectConnector = {
      status: async () => "available",
      hasAccess: async () => false,
      requestAccess: async () => false,
      readDaily: async () => [],
    };
    const fake = fakeClient();
    const result = await syncHealthConnect(fake.client, connector, 30, { now });
    expect(result.outcome).toBe("failed");
    expect(result.detail).toBe("Health Connect 권한이 거부되었습니다");
    expect(fake.calls).toEqual(["record:health_connect:failed:Health Connect 권한이 거부되었습니다"]);

    const outdated = await syncHealthConnect(
      fake.client,
      { ...connector, status: async () => "needs_update" },
      30,
    );
    expect(outdated.detail).toBe("Health Connect 업데이트가 필요합니다");
  });
});

describe("github device login", () => {
  function deviceFlow(answer: (poll: number) => Record<string, unknown>, options: { clock?: () => number; onSleep?: () => void } = {}) {
    const calls: string[] = [];
    const sleeps: number[] = [];
    let polls = 0;
    const fetch = async (input: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${input} ${init?.body}`);
      if (input.endsWith("/device/code"))
        return Response.json({
          device_code: "device-1",
          user_code: "WDJB-MJHT",
          verification_uri: "https://github.com/login/device",
          expires_in: 900,
          interval: 5,
        });
      polls += 1;
      return Response.json(answer(polls));
    };
    const sleep = async (ms: number) => {
      sleeps.push(ms);
      options.onSleep?.();
    };
    return { calls, sleeps, deps: { fetch, sleep, now: options.clock ?? (() => 0) } };
  }

  test("shows the user code and resolves the token once the user approves", async () => {
    const flow = deviceFlow((poll) =>
      poll === 1 ? { error: "authorization_pending" } : poll === 2 ? { error: "slow_down" } : { access_token: "gho_demo" },
    );
    const login = await startGithubDeviceLogin({ clientId: " Iv1.test " }, flow.deps);
    expect(login.userCode).toBe("WDJB-MJHT");
    expect(login.verificationUri).toBe("https://github.com/login/device");
    expect(login.expiresAt).toBe(900_000);
    expect(flow.calls[0]).toBe("POST https://github.com/login/device/code client_id=Iv1.test&scope=");
    await expect(login.poll()).resolves.toBe("gho_demo");
    expect(flow.sleeps).toEqual([5000, 5000, 10000]);
    expect(flow.calls[1]).toContain("grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Adevice_code");
    expect(flow.calls).toHaveLength(4);
  });

  test("resolves the approved account using the returned token", async () => {
    const api = router({ "/user": { body: { login: "octocat" } } });
    await expect(getGithubLogin("gho_demo", api)).resolves.toBe("octocat");
    expect(api.headers[0].authorization).toBe("Bearer gho_demo");
  });

  test("does not accept a token if cancellation races with the response", async () => {
    const controller = new AbortController();
    const flow = deviceFlow(() => {
      controller.abort();
      return { access_token: "gho_cancelled" };
    });
    const login = await startGithubDeviceLogin({ clientId: "Iv1.test" }, { ...flow.deps, signal: controller.signal });
    await expect(login.poll()).rejects.toThrow("취소");
  });

  test("does not send credentials to pagination URLs outside the GitHub API", async () => {
    const api = router({
      "/repos/loopy-lim/one/commits": {
        body: [],
        headers: { link: '<https://other.example/next>; rel="next"' },
      },
    });
    await expect(collectGithubSamples({ owner: "loopy-lim", repos: ["one"], days: 3, token: "demo" }, api))
      .rejects.toThrow("잘못된 GitHub API 주소");
    expect(api.calls).toHaveLength(1);
  });

  test("reports expiry, denial and cancellation", async () => {
    let clock = 0;
    const expired = deviceFlow(() => ({ error: "authorization_pending" }), {
      clock: () => clock,
      onSleep: () => (clock += 11_000),
    });
    const shortLived = await startGithubDeviceLogin(
      { clientId: "Iv1.test" },
      {
        ...expired.deps,
        fetch: async (input, init) =>
          input.endsWith("/device/code")
            ? Response.json({ device_code: "d", user_code: "A", expires_in: 10, interval: 1 })
            : expired.deps.fetch(input, init),
      },
    );
    await expect(shortLived.poll()).rejects.toThrow("대기 시간");

    const denied = deviceFlow(() => ({ error: "access_denied" }));
    await expect((await startGithubDeviceLogin({ clientId: "Iv1.test" }, denied.deps)).poll()).rejects.toThrow("거부");

    const cancelled = deviceFlow(() => ({ error: "authorization_pending" }));
    const login = await startGithubDeviceLogin({ clientId: "Iv1.test" }, cancelled.deps);
    login.cancel();
    expect(login.cancelled).toBe(true);
    await expect(login.poll()).rejects.toThrow("취소");
    expect(cancelled.sleeps).toHaveLength(0);
  });

  test("needs an app client id and a device code", async () => {
    await expect(startGithubDeviceLogin({ clientId: "  " }, deviceFlow(() => ({})).deps)).rejects.toThrow("Client ID");
    const broken = deviceFlow(() => ({}));
    await expect(
      startGithubDeviceLogin({ clientId: "Iv1.test" }, {
        ...broken.deps,
        fetch: async () => Response.json({ error: "incorrect_client_credentials" }),
      }),
    ).rejects.toThrow("incorrect_client_credentials");
  });
});

