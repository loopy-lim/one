import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { proposeWidget, runCompilerGrowth, widgetPrompt } from "../src/compiler";
import type { CompilerPayload, SignalMode } from "../src/contract";
import { createBunOneClient, disposeBunOneClient } from "../src/bun";
import { connections } from "../src/connections";
import { buildDailySample } from "../src/daily";
import { dailyGoal } from "../src/dailyGoal";
import { activityState, activityOf, executeActivity, type Activity, type ActivityRequest } from "../src/activity";
import { addStarter, starterOptions } from "../src/starters";
import { createHash } from 'node:crypto';
import {discoverOAuth,resolveClientId} from '../src/oauthClients';
import { webProof, mobileRedirect } from '../src/browserOAuth';
import { authorizeBrowser, authorizeDevice, executePlan, oauthTargets, packInputs, parsePlan, queryApi, refreshApi } from "../src/api";
import { secureClient, OPENROUTER, isProtected, sealForPreview, unavailable } from "../src/security";
import { webVault } from "../src/webVault";
import { probeCompiler } from "../src/compiler";
import { syncGithub } from "../src/sources";
import { getGithubLogin } from "../src/github";
import { designOf, signatureDesign, themedDesign, WIDGET_THEMES } from "../src/design";
import { CANVAS_ICONS } from "../src/designIcons";
import { saveUsage, usageSamples } from "../src/usage";
import { homeCard, publishHomeWidget, quickLog, refreshHomeWidget, widgetBoardId, type HomeWidget, type WidgetLayout } from "../src/homeWidget";

const tempDir = mkdtempSync(join(tmpdir(), "one-rustra-bridge-"));
const dbPath = join(tempDir, "one.sqlite");
const client = createBunOneClient();

afterAll(async () => {
  await disposeBunOneClient();
  rmSync(tempDir, { recursive: true, force: true });
});

describe("Rustra Bun FFI -> Rust one-core real end-to-end lifecycle", () => {
  test("custom measurements preview without writes and execute only declared actions across restarts", async () => {
    const path = join(tempDir, "actions.sqlite");
    const initial = await client.initStore({ dbPath: path });
    const activity = { name: "유약 배합", unit: "g", actions: [
      { label: "한 스푼", op: "add", value: 12.5 }, { label: "덜기", op: "add", value: -3 },
      { label: "입력", op: "input" }, { label: "비우기", op: "set", value: 0 },
    ] };
    const recipe = { metric: "$new", title: "오늘의 배합", activity, aggregation: "latest", days: 7, chart: "ring", goal: 100 };
    const input = { recipeJson: JSON.stringify(recipe), apply: false, parentId: null };
    const preview = await client.widgetChat(input);
    expect(preview.hydratedQueries.q1!.currentValue).toBe(0);
    expect((await client.getSnapshot({})).sources).toEqual(initial.sources);
    const saved = await client.widgetChat({ ...input, apply: true });
    const id = saved.artifact.id;
    const home = { selected: async () => [id], select: async () => "", publish: async () => {} };
    const state = await client.getSnapshot({});
    expect(homeCard(state.osWidgets[0]!)?.quick).toBe("한 스푼 +12.5g");
    await Promise.all([quickLog(client, id, 0, home), quickLog(client, id, 0), quickLog(client, id, 1)]);
    const reloaded = await client.initStore({ dbPath: path });
    expect(reloaded.pinned[0]!.hydratedQueries.q1!.currentValue).toBe(22);
    await expect(quickLog(client, id, 1, home)).rejects.toThrow();
    await expect(quickLog(client, id, 0, home, undefined, "한 스푼 +3g")).rejects.toThrow();
    await expect(quickLog(client, id, 2, undefined, 0.001)).rejects.toThrow("소수 둘째 자리");
    expect((await client.getSnapshot({})).pinned[0]!.hydratedQueries.q1!.currentValue).toBe(22);
    expect((await quickLog(client, id, 2, undefined, 39.5)).pinned[0]!.hydratedQueries.q1!.currentValue).toBe(39.5);
    expect((await quickLog(client, id, 3)).pinned[0]!.hydratedQueries.q1!.currentValue).toBe(0);
    for (const invalid of [{ ...activity, actions: [{ op: "run", label: "실행" }] }, { ...activity, hours: 2 }, { ...activity, actions: [] }]) {
      await expect(client.widgetChat({ ...input, apply: true, recipeJson: JSON.stringify({ ...recipe, activity: invalid }) })).rejects.toThrow();
    }
    const timed = { ...activity, hours: 3, actions: activity.actions.slice(0, 3) };
    const window = await client.widgetChat({ ...input, apply: true, recipeJson: JSON.stringify({ ...recipe, activity: timed }) });
    const key = window.artifact.queries[0]!.metricKey;
    await expect(client.ingestSamples({ samples: [{ id: "old", timestamp: new Date(Date.now()-4*3600000).toISOString(), metricKey: key, value: 40, dimensions: {}, sourceRecordId: "old" }], runTriggers: false })).rejects.toThrow();
    const past=await client.trialActivity({recipeJson:JSON.stringify({...recipe,activity:timed}),parentId:'',requestsJson:JSON.stringify([[{op:'press',index:2,value:40},Date.now()-4*3600000],[{op:'press',index:0},Date.now()-100]])});
    expect(activityState(past)?.value).toBe(12.5);
    await quickLog(client, window.artifact.id, 0);
    const updated = await quickLog(client, window.artifact.id, 2, undefined, 5);
    expect(updated.pinned.find((x) => x.artifact.id === window.artifact.id)?.hydratedQueries.q1?.currentValue).toBe(17.5);
  });

  test("separate by default, explicitly linked records undo resets and survive version changes", async () => {
    const store = { dbPath: join(tempDir,"separate.sqlite") };
    const empty = await client.initStore(store);
    const activity: Activity = { name: "포장", unit: "개", notifyAt: 20, actions: [
      {label:"한 묶음",op:"add",value:5}, {label:"초기화",op:"set",value:0}, {label:"입력",op:"input"}
    ] };
    const base = {title: "포장", metric:"$new",activity,aggregation:"latest",days:7,chart:"ring",goal:50};
    const create = (recipe:object,parentId:string|null=null)=>client.widgetChat({recipeJson:JSON.stringify(recipe),apply:true,parentId});
    const trial = (recipe:object,requests:ActivityRequest[])=>client.trialActivity({recipeJson:JSON.stringify(recipe),parentId:"",requestsJson:JSON.stringify(requests.map(r=>[r,Date.now()]))});
    const press = {op:"press",index:0} as const;
    expect(activityState(await trial(base,[press,press]))?.value).toBe(10);
    expect(await client.getSnapshot({})).toEqual(empty);
    const a=await create(base), b=await create(base);
    const key=a.artifact.queries[0]!.metricKey;
    expect(b.artifact.queries[0]!.metricKey).not.toBe(key);
    const shared={...base,title:"같은 기록",metric:key,goal:80};
    const c=await create(shared);
    const run=(id:string,request:ActivityRequest)=>executeActivity(client,id,request);
    const read=async()=> (await client.getSnapshot({})).pinned.map(i=>activityState(i)?.value);
    await Promise.all(Array.from({length:10},()=>run(a.artifact.id,press)));
    expect(await read()).toEqual([50,0,50]);
    const reset={op:'press',index:1} as const;
    expect(activityState(await trial(shared,[reset]))?.value).toBe(0);
    expect(await read()).toEqual([50,0,50]);
    await run(c.artifact.id,reset);
    await client.initStore(store);
    expect(await read()).toEqual([0,0,0]);
    await expect(run(a.artifact.id,{op:'undo',id:'stale'})).rejects.toThrow();
    await run(a.artifact.id,{op:'undo'});
    expect(await read()).toEqual([50,0,50]);
    const revised=await create({...base,metric:key,activity:{...activity,position:'top',actions:[{label:'박스',op:'add',value:7}]}},a.artifact.id);
    await expect(run(a.artifact.id,press)).rejects.toThrow();
    await run(revised.artifact.id,press);
    const restored=await client.restoreVersion({artifactId:revised.artifact.id,versionId:a.artifact.id});
    expect(activityOf(restored.pinned[0]!)?.actions).toEqual(activity.actions);
    expect(await read()).toEqual([57,0,57]);
    const failingHome={selected:async()=>[a.artifact.id],publish:async()=>{throw Error('offline')},select:async()=>'',onDisplayError:()=>{displayErrors++}};
    let displayErrors=0;
    await quickLog(client,a.artifact.id,0,failingHome);
    expect(displayErrors).toBe(1);
    expect(await read()).toEqual([62,0,62]);
    await expect(create({...shared,activity:{...activity,unit:'분'}})).rejects.toThrow();
    await expect(create({...base,activity:{...activity,actions:[{op:'post',label:'전송'}]}})).rejects.toThrow();
    expect((await client.getSnapshot({})).sources.filter(s=>s.source==='activity')).toHaveLength(2);
  });

  test("text, dates, lists, daily status and timers use the same isolated reversible commands",async()=>{
    const store={dbPath:join(tempDir,'items.sqlite')};
    await client.initStore(store);
    const recipe=(kind:string,ops:string[])=>JSON.stringify({title:kind,metric:'$new',days:7,aggregation:'latest',chart:'stat',activity:{name:kind,unit:kind==='timer'?'분':'개',kind,actions:ops.map(op=>({op,label:op}))}});
    const create=async(kind:string,ops:string[])=> (await client.widgetChat({recipeJson:recipe(kind,ops),apply:true,parentId:null})).artifact.id;
    const act=async(id:string,request:ActivityRequest)=>activityState((await executeActivity(client,id,request)).pinned.find(i=>i.artifact.id===id)!)!;
    const list=await create('list',['append']);
    const memo=await create('text',['append']);
    const date=await create('date',['append']);
    const append=(text:string)=>({op:'press',index:0,text} as const);
    const entry=(await act(list,append('준비물'))).entries[0]!;
    await expect(act(memo,{op:'delete',id:entry.id})).rejects.toThrow();
    expect((await act(list,{op:'edit',id:entry.id,text:'새 항목'})).entries[0]?.text).toBe('새 항목');
    expect((await act(list,{op:'toggle',id:entry.id})).value).toBe(0);
    expect((await act(list,{op:'delete',id:entry.id})).entries).toEqual([]);
    await client.initStore(store);
    expect((await act(list,{op:'undo'})).entries[0]).toMatchObject({text:'새 항목',done:true});
    expect((await act(list,{op:'undo'})).value).toBe(1);
    await act(memo,append('local-only-비공개-문장'));
    await expect(act(date,append('2026-02-31'))).rejects.toThrow();
    expect((await act(date,append('2028-02-29'))).entries).toHaveLength(1);
    const state=await client.initStore(store);
    expect(JSON.stringify(await client.getCompilerPayload({}))).not.toContain('local-only-비공개-문장');
    expect(JSON.stringify(state.osWidgets.map(homeCard))).not.toContain('local-only-비공개-문장');
    const original=state.pinned.find(i=>i.artifact.id===memo)!.artifact;
    const changed={...original,id:'invalid-copy',target:'app_autofeed',status:'proposed',slotOrder:null,view:{...original.view,props:{...original.view.props,activity:JSON.stringify(JSON.parse(recipe('list',['append'])).activity)}}};
    for (const raw of [changed,{oneWidgetV1:{...JSON.parse(recipe('list',['append'])),metric:original.queries[0]!.metricKey}}]) {
      const output=await client.submitCompiledArtifact({artifactJson:JSON.stringify(raw)});
      expect(output.accepted).toBe(false);
      expect(output.errors.join()).toContain('공유');
    }
    await expect(client.widgetChat({recipeJson:JSON.stringify({...JSON.parse(recipe('status',['finish','clear'])),aggregation:'sum'}),apply:true,parentId:null})).rejects.toThrow();
    const status=await create('status',['finish','clear']);
    expect((await act(status,{op:'press',index:0})).value).toBe(1);
    expect((await act(status,{op:'press',index:1})).value).toBe(0);
    const timer=await create('timer',['start','stop']);
    const running=await act(timer,{op:'press',index:0});
    const reopened=await client.initStore(store);
    expect(activityState(reopened.pinned.find(i=>i.artifact.id===timer)!)?.startedAt).toBe(running.startedAt);
    await expect(act(timer,{op:'press',index:0})).rejects.toThrow();
    expect((await act(timer,{op:'press',index:1})).startedAt).toBeNull();
    expect((await act(timer,{op:'undo'})).startedAt).toBe(running.startedAt);
    const now=Date.now()-100;
    const simulated=await client.trialActivity({recipeJson:recipe('timer',['start','stop']),parentId:'',requestsJson:JSON.stringify([[{op:'press',index:0},now-90000],[{op:'press',index:1},now]])});
    expect(activityState(simulated)?.value).toBe(1.5);
  });

  test("daily starters reuse inbox widgets without seeding data or connecting services", async () => {
    let state = await client.initStore({ dbPath: ":memory:" });
    const water = starterOptions.find((option) => option.key === "daily.water.liters")!;
    const connected = (next: typeof state) => { state = next; };
    const first = await addStarter(client, state, water, connected);
    expect(state.sources.filter((s) => s.source === "daily").every((s) => s.connected && !s.sampleCount)).toBe(true);
    expect(first.next.pinned[0]?.artifact.id).toBe(first.id);
    expect(first.next.autoFeed.some(({ artifact }) => artifact.queries[0]?.metricKey === water.key)).toBe(false);
    const today = first.next.pinned[0]!.hydratedQueries.q1!.dailyCounts.at(-1)!.date;
    state = await client.ingestSamples({ samples: [buildDailySample(water.key, 0.25, today)], runTriggers: true });
    for (const option of starterOptions.filter((item) => item.source === "daily" && item !== water)) {
      state = (await addStarter(client, state, option, connected)).next;
    }
    expect(state.pinned).toHaveLength(5);
    expect(state.pinned.find((item) => item.artifact.id === first.id)?.hydratedQueries.q1?.currentValue).toBe(0.25);
    expect(state.sources.filter((s) => s.sampleCount).map((s) => s.key)).toEqual([water.key]);
    for (const external of starterOptions.filter((item) => item.source !== "daily")) {
      await expect(addStarter(client, state, external, connected)).rejects.toThrow("먼저 서비스를 연결해 주세요");
    }
    expect((await client.getSnapshot({})).sources.some((s) => s.connected && s.source !== "daily")).toBe(false);
  });

  test("home taps resolve the current revision and serialize increments without reopening removed widgets", async () => {
    const state = await client.initStore({ dbPath: join(tempDir, "quick.sqlite") });
    const water = starterOptions.find((option) => option.key === "daily.water.liters")!;
    const { id, next } = await addStarter(client, state, water, () => {});
    expect(homeCard(next.osWidgets[0]!)?.quick).toBe("+0.25L");
    let selected = [id];
    const values: number[] = [];
    const home: HomeWidget = {
      selected: async () => selected,
      select: async () => "",
      publish: async (_, card) => { values.push(JSON.parse(card).value); },
    };
    await Promise.all([quickLog(client, id, 0, home), quickLog(client, id, 0, home), quickLog(client, id, 0, home)]);
    expect(values).toEqual([0.25, 0.5, 0.75]);
    let parentId = id;
    for (const theme of WIDGET_THEMES) {
      const saved = await client.widgetChat({ parentId, apply: true, recipeJson: JSON.stringify({
        metric: water.key, title: water.title, aggregation: "latest", days: 7, chart: "ring", goal: 1,
        canvas: themedDesign(theme.id, true),
      }) });
      parentId = saved.artifact.id;
      const snapshot = await client.getSnapshot({});
      expect(widgetBoardId(snapshot, id)).toBe(parentId);
      const card = homeCard(snapshot.osWidgets[0]!)!;
      expect(card.canvas?.layers).toContainEqual(expect.objectContaining({ text: "75%" }));
      expect(JSON.stringify(card)).not.toContain("비교 불가");
    }
    const complete = await quickLog(client, id, 0, home);
    expect(homeCard(complete.osWidgets[0]!)?.canvas?.layers).toContainEqual(expect.objectContaining({ text: "목표 달성" }));
    const latest=activityState(complete.pinned[0]!)?.history[0];
    expect(latest?.value).toBe(1);
    const undone=await executeActivity(client,parentId,{op:'undo',id:latest!.id});
    expect(homeCard(undone.osWidgets[0]!)?.value).toBe(0.75);
    await expect(executeActivity(client,parentId,{op:'undo',id:latest!.id})).rejects.toThrow();
    selected = [];
    await expect(quickLog(client, id, 0, home)).rejects.toThrow("제거된 위젯");
    selected = [id];
    const disconnected = await client.disconnectSource({ source: "daily" });
    expect(widgetBoardId(disconnected, id)).toBeUndefined();
    await expect(quickLog(client, id, 0, home)).rejects.toThrow("다시 확인");
    expect(values).toEqual([0.25, 0.5, 0.75, 1]);
  });

  test("daily goals adapt in place on the board and home screen, without changing user designs", async () => {
    const empty = await client.initStore({ dbPath: ":memory:" });
    const water = starterOptions.find((option) => option.key === "daily.water.liters")!;
    const { next, id } = await addStarter(client, empty, water, () => {});
    const initial = next.pinned[0]!;
    const dates = initial.hydratedQueries.q1!.dailyCounts.map((day) => day.date);
    expect(dailyGoal(initial, initial.hydratedQueries.q1!)).toMatchObject({ phase: "start" });
    expect(homeCard(next.osWidgets[0]!)?.canvas?.layers).toContainEqual(
      expect.objectContaining({ kind: "ring", fraction: 0 }),
    );
    const save = async (value: number, index = 6) => {
      const result = await client.ingestSamples({
        samples: [buildDailySample(water.key, value, dates[index]!)],
        runTriggers: true,
      });
      const board = result.pinned[0]!;
      const home = result.osWidgets[0]!;
      expect(board.artifact).toEqual(initial.artifact);
      expect(home.artifact.id).toBe(id);
      const state = dailyGoal(board, board.hydratedQueries.q1!)!;
      const layers = homeCard(home)!.canvas!.layers;
      expect(layers).toContainEqual(expect.objectContaining({ kind: "ring", fraction: state.fraction }));
      expect(layers).toContainEqual(expect.objectContaining({ text: state.detail }));
      return state;
    };
    expect(await save(0.5)).toMatchObject({ phase: "progress", percent: 25, detail: "1.5 L 남음" });
    expect((await save(2)).phase).toBe("complete");
    expect(await save(2.25)).toMatchObject({ phase: "complete", percent: 100, headline: "2.25 L" });
    expect(await save(1.99)).toMatchObject({ phase: "progress", percent: 99 });
    expect((await save(2, 0)).history).toBeUndefined();
    const history = (await save(0.25, 4)).history!;
    expect(history.completedDays).toBe(1);
    expect(history.week.map((day) => day.amount)).toEqual([2, undefined, undefined, undefined, 0.25, undefined, 1.99]);
    expect((await save(0)).phase).toBe("start");
    const custom = structuredClone(next.osWidgets[0]!);
    const layout: WidgetLayout = [[{ kind: "value", weight: 1 }]];
    custom.artifact.view.props.layout = JSON.stringify(layout);
    expect(homeCard(custom)?.layout).toEqual(layout);
    expect(homeCard(custom)?.canvas).toBeUndefined();
    delete custom.artifact.view.props.layout;
    const design = signatureDesign(true);
    custom.artifact.view.props.canvas = JSON.stringify(design);
    expect(homeCard(custom)?.canvas?.background).toBe(design.background);
    expect(dailyGoal(custom, custom.hydratedQueries.q1!)).toBeUndefined();
    custom.artifact.view.props.canvas = JSON.stringify({
      background: "#0D1916",
      layers: [{ kind: "image", x: 24, y: 24, w: 40, h: 40, color: "#6EE7B7", icon: "water" }],
    });
    expect(homeCard(custom)?.canvas?.layers).toContainEqual(
      expect.objectContaining({ kind: "image", icon: "water", path: CANVAS_ICONS.water }),
    );
  });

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
      "daily",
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
      now: new Date(`${day}T12:00:00`),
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
      lastSyncDetail: "30일 · 커밋 1건 · 병합 PR 0건",
      lastSyncOutcome: "accepted",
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
    const fraction = await proposeWidget(client, {
      reply: JSON.stringify({ ...recipe, title: "소수 목표 링", chart: "ring", goal: 2.5 }),
    });
    expect(fraction.accepted).toBe(true);
    expect(fraction.errors).toEqual([]);
    const baseline = fraction.snapshot;
    for (const patch of [
      { id: "x", status: "active" }, { days: 366 }, { metric: "health.steps.daily" },
      { chart: "ring" }, { chart: "unknown" }, { chart: "ring", goal: 1e21 },
      { chart: "ring", goal: 0 },
      { title: "제목\n줄바꿈" },
    ]) {
      const result = await proposeWidget(client, { reply: JSON.stringify({ ...recipe, title: "새 위젯", ...patch }) });
      expect(result.accepted).toBe(false);
      expect(result.snapshot.pinned).toEqual(baseline.pinned);
      expect(result.snapshot.autoFeed).toEqual(baseline.autoFeed);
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
    const stale = new Set<string>();
    const home: HomeWidget = {
      setStale: async (id, failed) => {
        if (failed) stale.add(id);
        else stale.delete(id);
      },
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
    expect(stale).toEqual(new Set([stat, ring]));
    await refreshHomeWidget(client, home, deps, ring);
    expect(stale).toEqual(new Set([stat]));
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

  test("GitHub login, save, sync and restart use the same token even when a PR query is rejected", async () => {
    const store = { dbPath: join(tempDir, "github-auth.sqlite") };
    const token = "gho_synthetic_fixture";
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const secured = secureClient(client, webVault(async () => key), connections);
    const requests: string[] = [];
    let denyPulls = true;
    const fetch = async (url: string, init?: RequestInit) => {
      const { origin, pathname } = new URL(url);
      expect(origin).toBe("https://api.github.com");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${token}`);
      requests.push(pathname);
      if (pathname === "/user") return Response.json({ login: "example" });
      if (denyPulls && pathname.endsWith("/pulls")) return Response.json({ message: token }, { status: 401 });
      return Response.json([]);
    };
    try {
      await secured.initStore(store);
      const account = await getGithubLogin(token, { fetch });
      await secured.updateSourceSettings({ source: "github", account, realData: true, token, repos: ["demo"], autoSync: true, syncDays: 30 });
      const saved = (await secured.getSnapshot({})).sourceSettings.find((s) => s.source === "github")!;
      expect(isProtected(saved.token)).toBe(true);
      const github = connections.get("github")!;
      const result = await github.sync(secured, saved, { fetch, verifyOnUnauthorized: true });
      expect(result.outcome).toBe("failed");
      expect(result.detail).toContain("example/demo PR");
      expect(result.detail).toContain("계정 인증은 정상");
      expect(JSON.stringify(result)).not.toContain(token);
      expect(requests).toEqual(["/user", "/repos/example/demo/commits", "/repos/example/demo/pulls", "/user"]);
      const reopened = (await secured.initStore(store)).sourceSettings.find((s) => s.source === "github")!;
      expect(reopened.lastSyncDetail).toBe(result.detail);
      expect(reopened.lastSyncOutcome).toBe("failed");
      denyPulls = false;
      const retried = await github.sync(secured, reopened, { fetch, verifyOnUnauthorized: true });
      expect(retried.outcome).toBe("accepted");
      expect(requests.slice(4)).toEqual(["/repos/example/demo/commits", "/repos/example/demo/pulls"]);
    } finally {
      await client.initStore({ dbPath });
    }
  });

  test("scoped credentials migrate without deleting readings and can be reused after restart", async () => {
    const store = { dbPath: join(tempDir, "protected.sqlite") };
    const secret = "fixture-not-a-live-credential";
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const vault = webVault(async () => key);
    const secured = secureClient(client, vault, connections);
    const fetch = async (url: string, init?: RequestInit) => {
      expect(url).toBe(`${OPENROUTER}/key`);
      expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${secret}`);
      expect(init?.redirect).toBe("error");
      return Response.json({ data: { usage_daily: 1.23, limit: 10, limit_remaining: 5 } });
    };
    try {
      await client.initStore(store);
      await client.updateCompilerSettings({ mode: "byok", baseUrl: OPENROUTER, model: "fixture", apiKey: secret, autoGrow: false });
      const before = await saveUsage(client, {token:secret, autoSync:true}, {fetch});
      const migrated = await secured.initStore(store);
      expect(migrated.sources).toEqual(before.sources);
      expect(migrated.autoFeed).toEqual(before.autoFeed);
      expect(JSON.stringify(migrated)).not.toContain(secret);
      const ai = (await secured.getCompilerState({})).settings;
      expect(isProtected(ai.apiKey)).toBe(true);
      expect(readFileSync(store.dbPath).includes(secret)).toBe(false);
      const failed = async () => { throw new Error("unexpected fetch"); };
      await expect(probeCompiler({...ai, baseUrl:"https://example.test/v1"}, {fetch:failed})).rejects.toThrow("저장된 인증");
      await expect(probeCompiler({...ai, baseUrl:"http://example.test"}, {fetch:failed})).rejects.toThrow("HTTPS");
      await expect(secured.updateSourceSettings({ ...migrated.sourceSettings[0]!, source:"github", account:"test", token:ai.apiKey })).rejects.toThrow("저장된 인증");
      const shared = await saveUsage(secured, {token:ai.apiKey, autoSync:true}, {fetch});
      const usage = shared.sourceSettings.find(s => s.source === "usage")!;
      expect(usage.token).toBe(ai.apiKey);
      await secured.initStore(store);
      expect(await connections.get("usage")!.collect(usage, {fetch})).toHaveLength(2);
      await expect(secured.updateCompilerSettings({...ai, apiKey:ai.apiKey.slice(0,-8)+"AAAAAAAA"})).rejects.toThrow("저장된 인증");
      const scope = "https://api.example.test/v1";
      const rawKey = "new-standalone-test-credential";
      await expect(client.setCredential({scope, credential: rawKey})).rejects.toThrow();
      await expect(secured.setCredential({scope: "http://api.example.test", credential: rawKey})).rejects.toThrow("HTTPS");
      const saved = await secured.setCredential({scope: `${scope}/`, credential: rawKey});
      expect(JSON.stringify(saved)).not.toContain(rawKey);
      const credential = (await secured.initStore(store)).credentials[scope]!;
      expect(isProtected(credential)).toBe(true);
      const active = await secured.updateCompilerSettings({...ai, baseUrl:scope, apiKey:credential});
      await probeCompiler(active.settings, {fetch: async (url, init) => {
        expect(url).toBe(`${scope}/models`);
        expect(new Headers(init?.headers).get("Authorization")).toBe(`Bearer ${rawKey}`);
        return Response.json({ data: [] });
      }});
      await expect(secured.setCredential({scope, credential:""})).rejects.toThrow("먼저 해제");
      await secured.updateCompilerSettings(ai);
      expect((await secured.setCredential({scope, credential:""})).credentials).toEqual({});
      const locked = secureClient(client, { ...vault, seal: async () => { throw new Error("locked"); } }, connections);
      await expect(locked.updateCompilerSettings({...ai, apiKey:"replacement"})).rejects.toThrow("locked");
      expect((await client.getCompilerState({})).settings.apiKey).toBe(ai.apiKey);
    } finally { await client.initStore({ dbPath }); }
  });

  test('issuer-only discovery and registration lead to PKCE login and a sealed grant after consent',async()=>{
    const store={dbPath:join(tempDir,'browser.sqlite')};
    const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const secured=secureClient(client,webVault(async()=>key),connections);
    try {
      const before=await secured.initStore(store);
      const issuer='https://login.example.org';
      const proposal=parsePlan({name:'Visits',baseUrl:'https://data.example.org',path:'/visits',field:'count',auth:'oauth',oauth:{issuer,scope:'reports.read offline_access'}});
      let challenge='',exchanges=0,registrations=0,verifier='';
      const fetch=async(url:string,init?:RequestInit)=>{
        expect(init?.credentials).toBe('omit');expect(init?.redirect).toBe('error');
        if(url===issuer+'/.well-known/oauth-authorization-server')return Response.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:'https://tokens.example.net/token',registration_endpoint:issuer+'/register',response_types_supported:['code'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none']});
        if(url===issuer+'/register'){
          registrations++;
          expect(init?.method).toBe('POST');
          return Response.json({client_id:'client-id',token_endpoint_auth_method:'none',redirect_uris:[mobileRedirect]},{status:201});
        }
        if(init?.method==='POST'){
          exchanges++;
          expect(url).toBe('https://tokens.example.net/token');
          const form=new URLSearchParams(String(init.body));
          expect(form.get('code')).toBe('fixture+code=');
          expect(form.get('redirect_uri')).toBe(mobileRedirect);
          expect(form.get('client_id')).toBe('client-id');
          expect(form.get('grant_type')).toBe('authorization_code');
          expect(form.has('client_secret')).toBe(false);
          verifier=form.get('code_verifier')!;
          expect(createHash('sha256').update(verifier).digest('base64url')).toBe(challenge);
          return Response.json({access_token:'browser-access',token_type:'Bearer',refresh_token:'browser-refresh',expires_in:3600});
        }
        expect(url).toBe('https://data.example.org/visits');
        expect(new Headers(init?.headers).get('authorization')).toBe('Bearer browser-access');
        return Response.json({count:31});
      };
      const plan=await discoverOAuth(proposal,{fetch,redirectUri:mobileRedirect});
      expect(registrations).toBe(0);
      const clientId=await resolveClientId(plan,{fetch,redirectUri:mobileRedirect,confirmedTargets:oauthTargets(plan)});
      expect(registrations).toBe(1);
      const grant=await authorizeBrowser(plan,clientId,{redirectUri:mobileRedirect,prepare:webProof,open:async address=>{
        const url=new URL(address);
        expect(url.origin+url.pathname).toBe('https://login.example.org/authorize');
        expect(url.searchParams.get('response_type')).toBe('code');
        expect(url.searchParams.get('client_id')).toBe('client-id');
        expect(url.searchParams.get('scope')).toBe('reports.read offline_access');
        expect(url.searchParams.get('code_challenge_method')).toBe('S256');
        expect(url.searchParams.has('code_verifier')).toBe(false);
        expect(url.searchParams.get('redirect_uri')).toBe(mobileRedirect);
        challenge=url.searchParams.get('code_challenge')!;
        return mobileRedirect+'?state='+url.searchParams.get('state')+'&code=fixture%2Bcode%3D';
      }},{fetch,confirmedTargets:oauthTargets(plan)});
      const result=await executePlan(plan,packInputs(plan,[grant]),{fetch});
      const input={...result,planJson:JSON.stringify(plan),recipeJson:JSON.stringify({title:'Visits',chart:'stat',days:7,aggregation:'latest'})};
      await secured.apiWidget({...input,apply:false});
      expect(await secured.getSnapshot({})).toEqual(before);
      const item=await secured.apiWidget({...input,apply:true});
      const reopened=await secured.initStore(store);
      const updated=await refreshApi(secured,reopened,item.artifact.queries[0]!.metricKey,{fetch});
      expect(updated.pinned[0]?.hydratedQueries.q1.currentValue).toBe(31);
      expect(exchanges).toBe(1);
      for(const secret of [verifier,'fixture+code=','browser-access','browser-refresh','client-id'])expect(JSON.stringify(updated)).not.toContain(secret);
    } finally {await client.initStore({dbPath});}
  });

  test.each([false,true])("device OAuth and an independent API combine paged readings across restarts (separate hosts: %s)", async (separate) => {
    const store={dbPath:join(tempDir,`combined-${separate}.sqlite`)};
    const device=separate?'https://codes.example.net':'https://reports.example.org';
    const token=separate?'https://tokens.example.com':'https://reports.example.org';
    const login=separate?'https://login.example.net':'https://reports.example.org';
    const origins=separate?{deviceOrigin:device,tokenOrigin:token,verificationOrigin:login}:{};
    const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
    const secured=secureClient(client,webVault(async()=>key),connections);
    try {
      const before=await secured.initStore(store);
      const plan=parsePlan({name:'Share',unit:'%',baseUrl:'https://reports.example.org/v1',path:'/items',auth:'oauth',oauth:{...origins,devicePath:'/device',tokenPath:'/token',scope:'reports.read'},field:'rows.*',reduce:'sum',scale:100,pagination:{param:'cursor',next:'next',maxPages:2},combine:[{op:'divide',source:{name:'Total',baseUrl:'https://limits.example.org',path:'/total',auth:'x-api-key',field:'total'}}]});
      const waits:number[]=[];
      let polls=0,rotations=0;
      const fetch=async(url:string,init?:RequestInit)=>{
        const headers=new Headers(init?.headers);
        expect(init?.redirect).toBe('error');
        if(init?.method==='POST'){
          expect(headers.has('authorization')).toBe(false);
          expect(init.body).toContain('client_id=public-id');
          if(url===device+'/device'){
            expect(init.body).toBe('client_id=public-id&scope=reports.read');
            return Response.json({device_code:'device-code',user_code:'ONE-TEST',verification_uri:login+'/login',expires_in:600});
          }
          expect(url).toBe(token+'/token');
          if(String(init.body).includes('grant_type=refresh_token')){
            expect(init.body).toContain('refresh_token=refresh-old');rotations++;
            return Response.json({access_token:'access-new',token_type:'bearer',refresh_token:'refresh-new',expires_in:3600});
          }
          expect(init.body).toContain('device_code=device-code');
          if(++polls<3)return Response.json({error:polls===1?'authorization_pending':'slow_down'},{status:400});
          return Response.json({access_token:'access-old',token_type:'Bearer',refresh_token:'refresh-old',expires_in:1});
        }
        if(url==='https://limits.example.org/total'){
          expect(headers.get('x-api-key')).toBe('limits-key');expect(headers.has('authorization')).toBe(false);
          return Response.json({total:20});
        }
        expect(url.startsWith('https://reports.example.org/v1/items')).toBe(true);
        expect(headers.get('authorization')).toBe('Bearer access-new');expect(headers.has('x-api-key')).toBe(false);
        if(url.endsWith('/items'))return Response.json({rows:[2,3],next:'x&other=1'});
        expect(url).toBe('https://reports.example.org/v1/items?cursor=x%26other%3D1');
        return Response.json({rows:[5],next:null});
      };
      const grant=await authorizeDevice(plan,'public-id',challenge=>expect(challenge).toEqual({code:'ONE-TEST',url:login+'/login'}),{fetch,confirmedTargets:separate?oauthTargets(plan):undefined,wait:async ms=>{waits.push(ms);}});
      expect(waits).toEqual([5000,5000,10000]);
      const second=await sealForPreview('https://limits.example.org','limits-key');
      if(separate){
        let requests=0;
        for(const changed of [{...plan,path:'/other'},{...plan,oauth:{...plan.oauth!,tokenOrigin:'https://changed.example.org'}},{...plan,baseUrl:'https://other.example.org'}]){
          await expect(executePlan(changed,packInputs(plan,[grant,second]),{fetch:async()=>{requests++;return Response.error();}})).rejects.toThrow();
        }
        expect(requests).toBe(0);
      }
      const result=await executePlan(plan,packInputs(plan,[grant,second]),{fetch});
      expect(result.value).toBe(50);
      const input={...result,recipeJson:JSON.stringify({title:'Share',chart:'stat',days:7,aggregation:'latest'}),planJson:JSON.stringify(plan)};
      await secured.apiWidget({...input,apply:false});
      expect(await secured.getSnapshot({})).toEqual(before);
      await expect(secured.apiWidget({...input,apply:true,credential:JSON.stringify(['access-old',second])})).rejects.toThrow();
      const item=await secured.apiWidget({...input,apply:true});
      const metric=item.artifact.queries[0]!.metricKey;
      const reopened=await secured.initStore(store);
      expect(reopened.apiConnections[metric].sealedInputs).toBe(result.credential);
      for(const secret of ['device-code','access-new','refresh-new','limits-key'])expect(JSON.stringify(reopened)).not.toContain(secret);
      const expiring=packInputs(plan,[grant,second]);
      const pending=await secured.apiReading({metricKey:metric,lastSync:reopened.apiConnections[metric].lastSync,value:0,disconnect:false,previousInputs:result.credential,sealedInputs:expiring});
      await expect(refreshApi(secured,pending,metric,{fetch:async(url,init)=>url.includes('limits.')?Response.error():fetch(url,init)})).rejects.toThrow();
      const recovered=await secured.initStore(store);
      expect(recovered.apiConnections[metric].sealedInputs).not.toBe(expiring);
      expect(recovered.apiConnections[metric].lastSync).toBe(reopened.apiConnections[metric].lastSync);
      expect(recovered.pinned[0]?.hydratedQueries.q1.currentValue).toBe(50);
      const updated=await refreshApi(secured,pending,metric,{fetch});
      expect(rotations).toBe(2);
      expect(updated.pinned[0]?.hydratedQueries.q1.currentValue).toBe(50);
      await expect(refreshApi(secured,updated,metric,{fetch:async(url,init)=>url.includes('limits.')?Response.error():fetch(url,init)})).rejects.toThrow();
      expect((await secured.getSnapshot({})).apiConnections).toEqual(updated.apiConnections);
      const disconnected=await secured.apiReading({metricKey:metric,lastSync:updated.apiConnections[metric].lastSync,disconnect:true,value:0});
      expect(disconnected.apiConnections).toEqual({});
      expect(disconnected.credentials).toEqual({});
    } finally {await client.initStore({dbPath});}
  });

  test("API proposal previews roll back and approved plans refresh without a provider module", async () => {
    const store = {dbPath:join(tempDir,"dynamic.sqlite")};
    const key = await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
    const secured=secureClient(client,webVault(async()=>key),connections);
    try {
      const before=await secured.initStore(store);
      const plan=parsePlan({name:"Daily orders",baseUrl:"https://orders.example.org/v2",path:"/orders?range=today",field:"data.*.cents",reduce:"sum",scale:0.01,unit:"USD",auth:"x-api-key",intervalMinutes:120});
      const secret="only-for-a-mock-service";
      const credential=await sealForPreview(plan.baseUrl,secret);
      let calls=0;
      const fetch=async (url:string, init?:RequestInit)=>{
        expect(url).toBe("https://orders.example.org/v2/orders?range=today");
        expect(init?.redirect).toBe("error");
        expect(new Headers(init?.headers).get("x-api-key")).toBe(secret);
        calls++;
        return Response.json({data:[{cents:100*calls},{cents:25}]});
      };
      const value=await queryApi(plan,credential,{fetch});
      const recipeJson=JSON.stringify({title:"Orders",days:7,aggregation:"latest",chart:"stat"});
      const input={planJson:JSON.stringify(plan),value,recipeJson,credential,apply:false};
      const preview=await secured.apiWidget(input);
      expect(preview.hydratedQueries.q1.currentValue).toBe(1.25);
      expect(await secured.getSnapshot({})).toEqual(before);
      await expect(secured.apiWidget({...input,apply:true,recipeJson:"{}"})).rejects.toThrow();
      expect(await secured.getSnapshot({})).toEqual(before);
      const saved=await secured.apiWidget({...input,apply:true});
      const metricKey=saved.artifact.queries[0]!.metricKey;
      const reopened=await secured.initStore(store);
      expect(reopened.apiConnections[metricKey].planJson).toBe(input.planJson);
      expect(JSON.stringify(reopened)).not.toContain(secret);
      expect(JSON.stringify(await secured.getCompilerPayload({}))).not.toContain(plan.baseUrl);
      expect(JSON.stringify(homeCard(reopened.osWidgets[0]!))).not.toContain(credential);
      const published:string[]=[];
      const home={selected:async()=>[saved.artifact.id],select:async()=>"",publish:async (_:string,card:string)=>{published.push(card);}};
      await refreshHomeWidget(secured,home,{fetch});
      expect(calls).toBe(1);
      await refreshHomeWidget(secured,home,{fetch,now:new Date(Date.now()+3*3600000)});
      expect(calls).toBe(2);
      expect(JSON.parse(published.at(-1)!).value).toBe(2.25);
      const beforeUnpin=await secured.getSnapshot({});
      let selected=true;
      const unpinned={...home,selected:async()=>selected?[saved.artifact.id]:[]};
      await refreshHomeWidget(secured,unpinned,{fetch:async(url,init)=>{selected=false;return fetch(url,init);},now:new Date(Date.now()+3*3600000)});
      expect((await secured.getSnapshot({})).apiConnections).toEqual(beforeUnpin.apiConnections);
      await expect(refreshApi(secured,reopened,metricKey,{fetch})).rejects.toThrow("변경");
      await expect(secured.setCredential({scope:plan.baseUrl,credential:""})).rejects.toThrow("먼저 해제");
      const updated=await secured.getSnapshot({});
      const removed=await secured.apiReading({metricKey,lastSync:updated.apiConnections[metricKey].lastSync,value:0,disconnect:true});
      expect(removed.apiConnections).toEqual({});
      await expect(refreshApi(secured,updated,metricKey,{fetch})).rejects.toThrow("변경");
      await secured.setCredential({scope:plan.baseUrl,credential:""});
    } finally { await client.initStore({dbPath}); }
  });

  test("unavailable vault allows safe startup, retries migration and supports removing an HTTP key",async()=>{
    const store={dbPath:join(tempDir,"locked.sqlite")};
    try {
      await client.initStore(store);
      const input={mode:"local",baseUrl:"http://localhost:9999",apiKey:"legacy-fixture",model:"old",autoGrow:true};
      await client.updateCompilerSettings(input);
      const key=await crypto.subtle.generateKey({name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
      const vault=webVault(async()=>key);
      const locked=secureClient(client,{...vault,seal:async()=>{throw new Error("locked");}},connections);
      expect((await locked.initStore(store)).dbPath).toBe(store.dbPath);
      expect((await locked.getCompilerState({})).settings.apiKey).toBe(unavailable);
      const secured=secureClient(client,vault,connections);
      await Promise.all([secured.initStore(store),secured.initStore(store)]);
      const state=await secured.getCompilerState({});
      expect(state.ready).toBe(false);
      expect(state.settings.apiKey).not.toBe(unavailable);
      expect((await secured.updateCompilerSettings({...state.settings, model:"changed"})).settings.model).toBe("changed");
      expect((await secured.updateCompilerSettings({...state.settings,apiKey:""})).ready).toBe(true);
    } finally {await client.initStore({dbPath});}
  });

  test("inbox reads survive restart without marking later proposals read", async () => {
    const store = { dbPath: join(tempDir, "read.sqlite") };
    try {
      await client.initStore(store);
      const first = await client.connectSource({ source: "github", seedDays: 7 });
      expect(first.unreadFeedKeys.length).toBeGreaterThan(0);
      const next = await client.connectSource({ source: "usage", seedDays: 7 });
      const later = next.unreadFeedKeys.filter(key => !first.unreadFeedKeys.includes(key));
      expect(later.length).toBeGreaterThan(0);
      const read = await client.markFeedRead({ keys: first.unreadFeedKeys });
      expect(read.unreadFeedKeys).toEqual(later);
      expect((await client.initStore(store)).unreadFeedKeys).toEqual(later);
      await client.markFeedRead({ keys: later });
      expect((await client.initStore(store)).unreadFeedKeys).toEqual([]);
    } finally { await client.initStore({ dbPath }); }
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
