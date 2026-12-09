import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runCompilerGrowth } from "../src/compiler";
import type { CompilerPayload, SignalMode } from "../src/contract";
import { createBunOneClient, disposeBunOneClient } from "../src/bun";
import { syncGithub } from "../src/sources";

const tempDir = mkdtempSync(join(tmpdir(), "one-rustra-bridge-"));
const dbPath = join(tempDir, "one.sqlite");
const client = createBunOneClient();

afterAll(async () => {
  await disposeBunOneClient();
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Rustra Bun FFI -> Rust one-core real end-to-end lifecycle", () => {
  test("executes full 4-stage self-evolving A2UI workflow against real SQLite Rust core", async () => {
    const initial = await client.initStore({ dbPath });
    expect(initial.dbPath).toBe(dbPath);
    expect(initial.pinned.length).toBe(0);

    const afterGithub = await client.connectSource({ source: "github", seedDays: 7 });
    expect(afterGithub.autoFeed.length).toBeGreaterThanOrEqual(2);

    const repoBarProposal = afterGithub.autoFeed.find(
      (item) => item.artifact.view.component === "PeriodComparisonBar",
    );
    const statProposal = afterGithub.autoFeed.find(
      (item) => item.artifact.view.component === "MetricStatCard",
    );
    expect(repoBarProposal).toBeDefined();
    expect(statProposal).toBeDefined();

    await client.confirmArtifact({ artifactId: repoBarProposal!.artifact.id });
    const afterConfirmStat = await client.confirmArtifact({
      artifactId: statProposal!.artifact.id,
    });
    expect(afterConfirmStat.pinned.length).toBe(2);
    expect(afterConfirmStat.osWidgets.length).toBeGreaterThanOrEqual(1);

    const afterNewRepo = await client.simulateGrowthEvent({ eventKind: "new_repo" });
    const pinnedRepoBar = afterNewRepo.pinned.find(
      (item) => item.artifact.view.component === "PeriodComparisonBar",
    );
    expect(pinnedRepoBar).toBeDefined();
    const firstQuery = Object.values(pinnedRepoBar!.hydratedQueries)[0];
    expect(firstQuery?.groupedSeries.some((g) => g.group === "one-a2ui")).toBe(true);

    const afterHealth = await client.connectSource({
      source: "health_connect",
      seedDays: 14,
    });
    expect(afterHealth.sources.some((s) => s.source === "health_connect" && s.connected)).toBe(
      true,
    );

    const afterMaturity = await client.simulateGrowthEvent({
      eventKind: "advance_maturity_14d",
    });
    const patchProposal = afterMaturity.autoFeed.find(
      (item) => item.artifact.status === "patch_pending",
    );
    expect(patchProposal).toBeDefined();

    const afterMergePatch = await client.confirmArtifact({
      artifactId: patchProposal!.artifact.id,
    });
    const upgraded = afterMergePatch.pinned.find(
      (item) => item.artifact.id === patchProposal!.artifact.id,
    );
    expect(upgraded?.canRollback).toBe(true);

    const afterRollback = await client.rollbackArtifact({
      artifactId: upgraded!.artifact.id,
    });
    expect(
      afterRollback.pinned.some((item) => item.artifact.id === statProposal!.artifact.id),
    ).toBe(true);

    const afterAnomaly = await client.simulateGrowthEvent({
      eventKind: "inject_anomaly",
    });
    const alertBanner = afterAnomaly.autoFeed.find(
      (item) => item.artifact.view.component === "ActionAlertBanner",
    );
    expect(alertBanner).toBeDefined();

    const afterReport = await client.simulateGrowthEvent({
      eventKind: "compile_monthly_report",
    });
    const allowed = new Set([
      "MetricStatCard",
      "ProgressRing",
      "TrendAgainstBaseline",
      "PeriodComparisonBar",
      "ActivityHeatmap",
      "CorrelationScatter",
      "ActionAlertBanner",
    ]);
    for (const item of [...afterReport.pinned, ...afterReport.autoFeed, ...afterReport.osWidgets]) {
      expect(allowed.has(item.artifact.view.component)).toBe(true);
      for (const child of item.artifact.view.children) {
        expect(allowed.has(child.component)).toBe(true);
      }
    }

    const payload = await client.getCompilerPayload({});
    expect(payload.rawTelemetryIncluded).toBe(false);
    expect(payload.connectedMetrics.length).toBeGreaterThanOrEqual(2);

    const rejected = await client.submitCompiledArtifact({
      artifactJson: JSON.stringify({
        id: "bad-os-widget",
        version: 1,
        status: "proposed",
        target: "os_widget",
        title: "Forbidden Scatter",
        rationale: "Guardrail test",
        queries: [
          {
            id: "q1",
            metricKey: "github.commits.daily",
            aggregation: "sum",
            rangeDays: 7,
          },
        ],
        view: {
          id: "v1",
          component: "CorrelationScatter",
          props: {},
          dataBindings: { primary: "$queries.q1" },
          children: [],
        },
        alerts: [],
        autoAddPolicy: "propose_widget",
        createdAt: "2026-12-06T00:00:00Z",
      }),
    });
    expect(rejected.accepted).toBe(false);
    expect(rejected.errors.length).toBeGreaterThan(0);
  });

  test("grows through a local OpenAI-compatible server, with one repair round", async () => {
    const seen: Array<{ path: string; authorization?: string; body: Record<string, unknown> }> = [];
    let brokenFirst = true;
    const server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      async fetch(request) {
        const url = new URL(request.url);
        seen.push({
          path: url.pathname,
          authorization: request.headers.get("authorization") ?? undefined,
          body: (await request.json()) as Record<string, unknown>,
        });
        const messages = seen.at(-1)!.body.messages as Array<{ role: string; content: string }>;
        const user = messages.find((message) => message.role === "user")!.content;
        const payload = JSON.parse(user.slice(user.indexOf("{"))) as CompilerPayload;
        const metric = payload.connectedMetrics[0]!;
        const view = (component: string, dataBindings: Record<string, string>) => ({
          title: `컴파일 테스트 ${component} ${payload.today}`,
          rationale: "로컬 서버 경로 검증용 제안입니다.",
          status: "proposed",
          target: "app_autofeed",
          queries: [
            {
              id: "q1",
              metricKey: brokenFirst ? "nope.metric" : metric.metricKey,
              aggregation: metric.defaultAggregation,
              rangeDays: 14,
            },
          ],
          view: { id: "root", component, props: {}, dataBindings, children: [] },
          alerts: [],
          autoAddPolicy: "manual",
        });
        const artifact = view("TrendAgainstBaseline", {
          primary: "$queries.q1",
          baseline: "$queries.q1.baselineValue",
        });
        brokenFirst = false;
        return Response.json({
          choices: [{ message: { content: JSON.stringify(artifact) } }],
        });
      },
    });
    const state = await client.updateCompilerSettings({
      mode: "local",
      baseUrl: `http://127.0.0.1:${server.port}`,
      apiKey: "",
      model: "mock-model",
      autoGrow: true,
    });
    expect(state.ready).toBe(true);
    expect(state.settings.baseUrl).toBe(`http://127.0.0.1:${server.port}`);

    const grown = await runCompilerGrowth(client, "auto");
    server.stop(true);
    expect(grown.outcome).toBe("accepted");
    if (grown.outcome !== "accepted") throw new Error(grown.detail);
    expect(grown.detail).toMatch(/^컴파일 테스트 TrendAgainstBaseline \d{4}-\d{2}-\d{2}$/);
    expect(grown.state.lastRun?.outcome).toBe("accepted");
    expect(grown.state.autoRunsToday).toBe(1);
    const proposal = grown.snapshot.autoFeed.find(
      (item) => item.artifact.title === grown.detail,
    );
    expect(proposal?.artifact.view.component).toBe("TrendAgainstBaseline");
    expect(proposal?.artifact.queries[0]?.metricKey).toBe("github.commits.daily");

    expect(seen.map((request) => request.path)).toEqual([
      "/v1/chat/completions",
      "/v1/chat/completions",
    ]);
    expect(seen[0]?.authorization).toBeUndefined();
    expect(seen[0]?.body).toMatchObject({
      model: "mock-model",
      response_format: { type: "json_object" },
    });
    const repair = (seen[1]!.body.messages as Array<{ role: string; content: string }>).at(-1)!;
    expect(repair.content).toContain("unknown metricKey 'nope.metric'");

    const offline = await runCompilerGrowth(client, "manual", { timeoutMs: 500 });
    expect(offline.outcome).toBe("failed");
    expect(offline.detail).toContain("연결하지 못했습니다");
    expect(offline.state.lastRun?.outcome).toBe("failed");
    expect(offline.state.autoRunsToday).toBe(1);
  });

  test("switches a source to real data through the bridge and records the sync", async () => {
    const before = await client.getSnapshot({});
    expect(before.sourceSettings.map((item) => item.source)).toEqual([
      "github",
      "health_connect",
      "healthkit",
    ]);
    const switched = await client.updateSourceSettings({
      source: "github",
      realData: true,
      account: "loopy-lim",
      token: "",
      repos: ["one"],
      syncDays: 30,
      autoSync: true,
    });
    const github = switched.sources.filter((metric) => metric.key.startsWith("github."));
    expect(github.map((metric) => metric.sampleCount)).toEqual([0, 0]);
    expect(switched.sourceSettings[0]).toMatchObject({ realData: true, account: "loopy-lim" });

    const day = "2026-12-08";
    const record = `github:commits:loopy-lim/one:${day}`;
    const sync = await syncGithub(client, switched.sourceSettings[0], {
      dayOf: (iso) => iso.slice(0, 10),
      fetch: async (input) => {
        const url = new URL(input);
        const body = url.pathname.endsWith("/commits")
          ? [{ commit: { author: { date: `${day}T02:00:00Z` } } }]
          : [];
        return new Response(JSON.stringify(body), { status: 200 });
      },
    });
    expect(sync.outcome).toBe("accepted");
    expect(sync.snapshot?.sources.find((metric) => metric.key === "github.commits.daily")).toMatchObject({
      connected: true,
      sampleCount: 30,
      sampleDays: 30,
    });
    expect(sync.snapshot?.sourceSettings[0]).toMatchObject({
      lastSyncDetail: "1개 저장소 · 30일 · 기록 60건",
    });
    const stored = await client.ingestSamples(
      {
        samples: [
          {
            id: record,
            metricKey: "github.commits.daily",
            timestamp: day,
            value: 9,
            dimensions: { repo: "one" },
            sourceRecordId: record,
          },
        ],
        runTriggers: false,
      },
    );
    expect(stored.sources.find((metric) => metric.key === "github.commits.daily")?.sampleCount).toBe(30);
  });

  test("stores the chart signal mode with the device data", async () => {
    expect((await client.getSnapshot({})).signalMode).toBe("cobalt");
    const switched = await client.setSignalMode({ mode: "monochrome" });
    expect(switched.signalMode).toBe("monochrome");
    const reopened = await client.initStore({ dbPath });
    expect(reopened.signalMode).toBe("monochrome");
    await expect(
      client.setSignalMode({ mode: "neon" as unknown as SignalMode }),
    ).rejects.toThrow();
    await client.setSignalMode({ mode: "cobalt" });
  });
});
