import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proposeWidget, runCompilerGrowth, widgetPrompt } from "../src/compiler";
import type { CompilerPayload, SignalMode } from "../src/contract";
import { createBunOneClient, disposeBunOneClient } from "../src/bun";
import { syncGithub } from "../src/sources";
import { designOf, signatureDesign } from "../src/design";
import { saveUsage, usageSamples } from "../src/usage";
import { homeCard, publishHomeWidget, refreshHomeWidget, type HomeWidget, type WidgetLayout } from "../src/homeWidget";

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
      "usage",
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

  test("direct and pasted widgets use the same approval boundary", async () => {
    await client.initStore({ dbPath: join(tempDir, "widgets.sqlite") });
    const snapshot = await client.connectSource({ source: "github", seedDays: 7 });
    const prompt = widgetPrompt(snapshot.sources, "지난 달 커밋을 달력으로");
    expect(prompt).not.toContain("sampleCount");
    expect(prompt).not.toContain("health.steps.daily");
    const recipe = { title: "커밋 달력", metric: "github.commits.daily", chart: "calendar", aggregation: "sum", days: 30 };
    const settings = (await client.getCompilerState({})).settings;
    const direct = await proposeWidget(client, { settings, prompt }, {
      fetch: async (_, init) => {
        expect(JSON.parse(String(init?.body)).messages).toEqual([{ role: "user", content: prompt }]);
        return Response.json({ choices: [{ message: { content: JSON.stringify(recipe) } }] });
      },
    });
    expect(direct.accepted).toBe(true);
    expect(direct.snapshot.pinned).toHaveLength(0);
    const draft = direct.snapshot.autoFeed.find((item) => item.artifact.title === recipe.title)!;
    expect(draft.artifact.view.component).toBe("ActivityHeatmap");
    const pasted = await proposeWidget(client, { reply: `\`\`\`json\n${JSON.stringify(recipe)}\n\`\`\`` });
    expect(pasted.retried).toBe(true);
    const confirmed = await client.confirmArtifact({ artifactId: draft.artifact.id });
    expect(confirmed.osWidgets.some((item) => item.artifact.title === recipe.title)).toBe(true);
    const duplicate = await proposeWidget(client, { reply: JSON.stringify(recipe) });
    expect(duplicate.errors.join()).toContain("이미 보드에 있는 위젯");
    for (const patch of [
      { id: "x", status: "active" }, { days: 366 }, { metric: "health.steps.daily" },
      { chart: "ring" }, { chart: "unknown" }, { chart: "ring", goal: 1e21 },
      { title: "제목\n줄바꿈" },
    ]) {
      const result = await proposeWidget(client, { reply: JSON.stringify({ ...recipe, title: "새 위젯", ...patch }) });
      expect(result.accepted).toBe(false);
      expect(result.snapshot.pinned).toEqual(confirmed.pinned);
      expect(result.snapshot.autoFeed).toEqual(confirmed.autoFeed);
    }
    await client.applyUserPolicy({
      actionType: "goal_target", relatedMetricKeys: [recipe.metric],
      summary: "커밋 목표", parameters: { targetValue: "50" },
    });
    const conflict = await proposeWidget(client, {
      reply: JSON.stringify({ ...recipe, chart: "ring", goal: 20 }),
    });
    expect(conflict.accepted).toBe(false);
    expect(conflict.errors.join()).toContain("저장된 목표는 50");
    for (const [options, component] of [
      [{ chart: "stat", metric: ` ${recipe.metric} ` }, "MetricStatCard"],
      [{ chart: "ring", goal: 50 }, "ProgressRing"],
      [{ chart: "trend" }, "TrendAgainstBaseline"],
      [{ chart: "scatter", compare: "github.prs.merged" }, "CorrelationScatter"],
    ] as const) {
      const result = await proposeWidget(client, {
        reply: JSON.stringify({ ...recipe, ...options, title: options.chart }),
      });
      expect(result.accepted).toBe(true);
      const item = result.snapshot.autoFeed.find((entry) => entry.artifact.title === options.chart);
      expect(item?.artifact.view.component).toBe(component);
    }
    await client.initStore({ dbPath });
  });

  test("refreshes only the selected widget and clears its cache on disconnect", async () => {
    await client.initStore({ dbPath: join(tempDir, "home.sqlite") });
    const settings = {
      source: "github", account: "example", token: "private-test-token", repos: ["repo"],
      syncDays: 7, realData: true, autoSync: true,
    };
    await client.updateSourceSettings(settings);
    const connected = await client.connectSource({ source: "github", seedDays: 0 });
    const draft = connected.autoFeed.find((item) => item.artifact.view.component === "MetricStatCard")!;
    const id = draft.artifact.id;
    const snapshot = await client.confirmArtifact({ artifactId: id });
    let card = "";
    let calls = 0;
    const home: HomeWidget = {
      selected: async () => [id],
      select: async () => "",
      publish: async (key, json) => { expect(key).toBe(id); card = json; },
    };
    await publishHomeWidget(home, snapshot);
    expect(JSON.parse(card).value).toBe(0);
    let parent = id;
    for (const patch of ["home-v2", "home-v3"]) {
      const proposal = await client.submitCompiledArtifact({
        artifactJson: JSON.stringify({
          ...draft.artifact, id: patch, title: patch, parentArtifactId: parent, status: "patch_pending",
        }),
      });
      expect(proposal.accepted).toBe(true);
      const upgraded = await client.confirmArtifact({ artifactId: patch });
      expect(upgraded.osWidgets.find((item) => item.artifact.id === id)?.artifact.parentArtifactId).toBe(patch);
      await publishHomeWidget(home, upgraded);
      expect(JSON.parse(card).title).toBe(patch);
      parent = patch;
    }
    for (const patch of ["home-v3", "home-v2"]) {
      const restored = await client.rollbackArtifact({ artifactId: patch });
      await publishHomeWidget(home, restored);
      expect(JSON.parse(card).title).toBe(patch === "home-v3" ? "home-v2" : draft.artifact.title);
    }
    const day = new Date().toISOString().slice(0, 10);
    const deps = {
      now: new Date(`${day}T12:00:00`),
      dayOf: () => day,
      fetch: async (url: string) => {
        calls++;
        return Response.json(url.includes("/commits?") ? [{ commit: { author: { date: day } } }] : []);
      },
    };
    await refreshHomeWidget(client, home, deps);
    expect(calls).toBe(2);
    expect(JSON.parse(card).value).toBe(1);
    expect(Object.keys(JSON.parse(card)).sort()).toEqual(["goal", "kind", "period", "points", "title", "unit", "value"]);
    expect(card).not.toContain(settings.token);
    const saved = card;
    await expect(refreshHomeWidget(client, home, { fetch: async () => { throw new Error("offline"); } })).rejects.toThrow();
    expect(card).toBe(saved);
    let selection = id;
    let published = false;
    const changingHome = {
      ...home,
      selected: async () => [selection],
      publish: async () => { published = true; },
    };
    const changedResponse = (url: string) => Response.json(url.includes("/commits?")
      ? Array(5).fill({ commit: { author: { date: day } } }) : []);
    await refreshHomeWidget(client, changingHome, {
      ...deps,
      fetch: async (url) => {
        selection = "other";
        return changedResponse(url);
      },
    });
    expect(published).toBe(false);
    await publishHomeWidget(home, await client.getSnapshot({}));
    expect(card).toBe(saved);
    selection = id;
    await refreshHomeWidget(client, changingHome, {
      ...deps,
      fetch: async (url) => {
        if (url.includes("/commits?")) await client.updateSourceSettings({ ...settings, autoSync: false });
        return changedResponse(url);
      },
    });
    expect(published).toBe(false);
    await refreshHomeWidget(client, home, deps);
    expect(card).toBe(saved);
    expect(calls).toBe(2);
    await client.disconnectSource({ source: "github" });
    await refreshHomeWidget(client, home, deps);
    expect(card).toBe("");
    await client.initStore({ dbPath });
  });

  test("shares one GitHub fetch while updating and clearing each widget independently", async () => {
    await client.initStore({ dbPath: join(tempDir, "multi-widget.sqlite") });
    await client.updateSourceSettings({
      source: "github", account: "example", token: "", repos: ["repo"],
      syncDays: 7, realData: true, autoSync: true,
    });
    await client.connectSource({ source: "github", seedDays: 0 });
    await client.connectSource({ source: "health_connect", seedDays: 7 });
    const add = async (title: string, metric: string, goal?: number) => {
      const result = await proposeWidget(client, {
        reply: JSON.stringify({ title, metric, chart: goal ? "ring" : "stat", goal, days: 7, aggregation: "latest" }),
      });
      const id = result.snapshot.autoFeed.find((item) => item.artifact.title === title)!.artifact.id;
      await client.confirmArtifact({ artifactId: id });
      return id;
    };
    const stat = await add("전체 커밋", "github.commits.daily");
    const ring = await add("목표", "github.commits.daily", 30);
    const steps = await add("걸음 수", "health.steps.daily");
    let active = [stat, ring, steps];
    const updates = new Map<string, string>();
    const home: HomeWidget = {
      selected: async () => active,
      select: async () => "",
      publish: async (id, json) => { updates.set(id, json); },
    };
    const day = new Date().toISOString().slice(0, 10);
    let calls = 0;
    const deps = {
      now: new Date(`${day}T12:00:00`),
      dayOf: () => day,
      fetch: async (url: string) => {
        calls++;
        return Response.json(url.includes("/commits?") ? [{ commit: { author: { date: day } } }] : []);
      },
    };
    await refreshHomeWidget(client, home, deps);
    expect(calls).toBe(2);
    expect(JSON.parse(updates.get(stat)!)).toMatchObject({ value: 1, kind: "MetricStatCard" });
    expect(JSON.parse(updates.get(ring)!)).toMatchObject({ value: 1, kind: "ProgressRing", goal: 30 });
    expect(JSON.parse(updates.get(steps)!).title).toBe("걸음 수");
    updates.clear();
    expect(await refreshHomeWidget(client, home, deps, steps)).toBe(true);
    expect(calls).toBe(2);
    expect([...updates.keys()]).toEqual([steps]);
    updates.clear();
    expect(await refreshHomeWidget(client, home, deps, ring)).toBe(true);
    expect([...updates.keys()]).toEqual([ring]);
    expect(await refreshHomeWidget(client, home, deps, "removed")).toBe(false);
    expect(calls).toBe(4);
    updates.clear();
    await expect(refreshHomeWidget(client, home, {
      fetch: async () => { throw new Error("offline"); },
    })).rejects.toThrow();
    expect([...updates.keys()]).toEqual([steps]);
    updates.clear();
    await refreshHomeWidget(client, home, {
      ...deps,
      fetch: async (url) => {
        active = [ring, steps];
        return deps.fetch(url);
      },
    });
    expect(updates.has(stat)).toBe(false);
    expect(JSON.parse(updates.get(ring)!).goal).toBe(30);
    await client.disconnectSource({ source: "github" });
    await refreshHomeWidget(client, home, deps);
    expect(updates.get(ring)).toBe("");
    expect(JSON.parse(updates.get(steps)!).title).toBe("걸음 수");
    await client.initStore({ dbPath });
  });

  test("widget chat previews privately, revises one board slot and rolls back", async () => {
    await client.initStore({ dbPath: ":memory:" });
    try {
      await client.connectSource({ source: "usage", seedDays: 7 });
      const recipe = { title: "남은 한도", metric: "usage.ai.quota.remaining", aggregation: "latest", days: 7, chart: "stat" };
      const create = { parentId: null, recipeJson: JSON.stringify(recipe), apply: false };
      const initial = await client.getSnapshot({});
      const preview = await client.widgetChat(create);
      expect(preview.hydratedQueries.q1?.currentValue).toBe(68);
      expect(await client.getSnapshot({})).toEqual(initial);
      const original = await client.widgetChat({ ...create, apply: true });
      const parentId = original.artifact.id;
      const before = await client.getSnapshot({});
      const layout: WidgetLayout = [[{ kind: "chart", weight: 2 }, { kind: "value", weight: 1 }], [{ kind: "text", text: "이번 달", weight: 1 }]];
      const edit = { parentId, recipeJson: JSON.stringify({ ...recipe, days: 30, chart: "ring", goal: 100, layout }), apply: false };
      const expanded = Array.from({length: 5}, () => Array(4).fill({kind: "value"}));
      const large = await client.widgetChat({...edit, recipeJson: JSON.stringify({...recipe, layout: expanded})});
      expect(JSON.parse(large.artifact.view.props.layout!)).toHaveLength(5);
      for (const invalid of [[], [[]], [[{kind: "script"}]], [[{kind: "value", weight: 0}]], [[{kind: "text", text: "가".repeat(37)}]]]) {
        await expect(client.widgetChat({ ...edit, apply: true, recipeJson: JSON.stringify({ ...recipe, layout: invalid }) })).rejects.toThrow();
      }
      expect((await client.widgetChat(edit)).artifact.view.component).toBe("ProgressRing");
      expect(await client.getSnapshot({})).toEqual(before);
      await expect(client.widgetChat({ ...edit, recipeJson: JSON.stringify({ ...recipe, metric: "usage.api.cost.daily" }), apply: true })).rejects.toThrow();
      const updated = await client.widgetChat({ ...edit, apply: true });
      const after = await client.getSnapshot({});
      expect(after.pinned).toHaveLength(1);
      expect(after.pinned[0]?.canRollback).toBe(true);
      expect(after.pinned[0]?.artifact.slotOrder).toBe(original.artifact.slotOrder);
      expect(after.osWidgets[0]?.artifact.id).toBe(parentId);
      expect(after.osWidgets[0]?.artifact.view.component).toBe("ProgressRing");
      expect(homeCard(after.osWidgets[0]!)?.layout).toEqual(layout);
      await expect(client.widgetChat({ ...edit, apply: true })).rejects.toThrow();
      const restored = await client.rollbackArtifact({ artifactId: updated.artifact.id });
      expect(restored.pinned[0]?.artifact.id).toBe(parentId);
      expect(restored.osWidgets[0]?.artifact.view.component).toBe("MetricStatCard");
      const canvas = signatureDesign(true);
      canvas.layers.push({kind:"text",text:"남음",color:"#FFFFFF",x:242.5,y:90,w:45,h:20});
      const free = { ...edit, recipeJson: JSON.stringify({...recipe,canvas}) };
      const designed = await client.widgetChat(free);
      expect(designOf(designed)?.layers.at(-1)?.x).toBe(242.5);
      expect(await client.getSnapshot({})).toEqual(restored);
      for (const bad of [{x:-1},{kind:"script"},{w:500},{color:"url(test)"}]) {
        const broken = { ...canvas, layers: [{...canvas.layers[2],...bad}] };
        await expect(client.widgetChat({...free, apply:true, recipeJson:JSON.stringify({...recipe,canvas:broken})})).rejects.toThrow();
      }
      await client.widgetChat({...free, apply:true});
      const published = homeCard((await client.getSnapshot({})).osWidgets[0]!);
      expect(published?.canvas?.layers.find(l=>l.kind === "value")?.text).toBe("68%");
      expect(published?.canvas?.layers.find(l=>l.kind === "unit")?.text).toBe("");
      expect(published?.canvas?.layers.find(l=>l.kind === "delta")?.text).toBe("-2%p");
      expect(published?.canvas?.layers.find(l=>l.kind === "ring")).toMatchObject({ fraction: 0.68, x: 186, y: 28 });
      expect(published?.canvas?.layers.at(-1)?.text).toBe("남음");
    } finally { await client.initStore({ dbPath }); }
  });

  test("history survives restart and restores any ancestor as a reversible new revision", async () => {
    const store = { dbPath: join(tempDir, "versions.sqlite") };
    await client.initStore(store);
    try {
      await client.connectSource({source: "usage", seedDays: 7});
      const save = (title: string, parentId: string | null = null) => client.widgetChat({
        parentId, apply: true, recipeJson: JSON.stringify({title, metric: "usage.api.cost.daily", aggregation: "latest", days: 7, chart: "stat", canvas: signatureDesign(false, title === "B")}),
      });
      const a = await save("A");
      const other = await save("Other");
      const b = await save("B", a.artifact.id);
      const c = await save("C", b.artifact.id);
      const before = await client.initStore(store);
      const artifactId = c.artifact.id;
      const {versions} = await client.versionHistory({artifactId});
      expect(versions.map(v => v.artifact.version)).toEqual([3,2,1]);
      expect(versions.map(v => v.artifact.id)).toEqual([artifactId,b.artifact.id,a.artifact.id]);
      expect(designOf(versions[1]!)).toEqual(designOf(b));
      for (const versionId of [other.artifact.id, artifactId, "missing"]) {
        await expect(client.restoreVersion({artifactId, versionId})).rejects.toThrow();
      }
      expect(await client.getSnapshot({})).toEqual(before);
      const restored = await client.restoreVersion({artifactId, versionId:a.artifact.id});
      const latest = restored.pinned.find(v => v.artifact.version === 4)!;
      expect(latest.artifact.title).toBe(a.artifact.title);
      expect(latest.artifact.slotOrder).toBe(a.artifact.slotOrder);
      expect(restored.osWidgets.find(v => v.artifact.id === a.artifact.id)?.artifact.parentArtifactId).toBe(latest.artifact.id);
      expect(restored.pinned.find(v => v.artifact.id === other.artifact.id)).toEqual(other);
      await expect(client.restoreVersion({artifactId, versionId:b.artifact.id})).rejects.toThrow();
      const again = await client.restoreVersion({artifactId:latest.artifact.id, versionId:artifactId});
      const last = again.pinned.find(v => v.artifact.version === 5)!;
      expect(last.artifact.title).toBe(c.artifact.title);
      expect((await client.versionHistory({artifactId:last.artifact.id})).versions.map(v=>v.artifact.version)).toEqual([5,4,3,2,1]);
    } finally { await client.initStore({dbPath}); }
  });

  test("usage widgets replace samples, track a capped key and keep secrets local", async () => {
    await client.initStore({ dbPath: join(tempDir, "usage.sqlite") });
    const sample = await client.connectSource({ source: "usage", seedDays: 7 });
    expect(sample.autoFeed).toHaveLength(2);
    for (const { artifact } of sample.autoFeed) {
      expect(artifact.title).toContain("샘플");
      await client.confirmArtifact({ artifactId: artifact.id });
    }
    expect(() => usageSamples({ cost: -1, remaining: 50 })).toThrow();
    expect(() => usageSamples({ cost: 0, remaining: 101 })).toThrow();
    await saveUsage(client, { cost: 3, remaining: 60 });
    const manual = await saveUsage(client, { cost: 4.75, remaining: 40 });
    expect(manual.sources.filter((s) => s.source === "usage").map((s) => s.sampleCount)).toEqual([1, 1]);
    expect(manual.osWidgets.map((item) => item.hydratedQueries.q1.currentValue).sort()).toEqual([4.75, 40]);
    expect(manual.osWidgets.every(item => item.hydratedQueries.q1.hasComparison === false)).toBe(true);
    const input = { token: "private-key-fixture", autoSync: true };
    await expect(saveUsage(client, input, {
      fetch: async () => Response.json({ data: { usage_daily: 3, limit: null, limit_remaining: null } }),
    })).rejects.toThrow("한도가 없습니다");
    expect((await client.getSnapshot({})).osWidgets).toEqual(manual.osWidgets);
    let calls = 0;
    const fetch = async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://openrouter.ai/api/v1/key");
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${input.token}`);
      calls++;
      return Response.json({ data: { usage_daily: calls + 0.25, limit: 20, limit_remaining: 5, usage: 120 } });
    };
    const connected = await saveUsage(client, input, { fetch });
    const cards: string[] = [];
    await refreshHomeWidget(client, {
      selected: async () => connected.osWidgets.map((item) => item.artifact.id),
      select: async () => "",
      publish: async (_, json) => { cards.push(json); },
    }, { fetch });
    expect(calls).toBe(2);
    expect(cards.map((json) => JSON.parse(json).value).sort()).toEqual([2.25, 25]);
    expect(cards.join()).not.toContain(input.token);
    expect(JSON.stringify(await client.getCompilerPayload({}))).not.toContain(input.token);
    await client.initStore({ dbPath });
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
