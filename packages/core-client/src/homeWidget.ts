import type { AppSnapshot, HydratedArtifact, OneEngineClient } from "./contract";
import { type GithubDeps } from "./github";
import { amount, changeLabel, unitLabel } from "./metricDisplay";
import { drawDesign } from "./design";
import { displayDesign, primaryIndex, toolOf } from "./toolDesign";
import { actionLabel, activityOf, activityState, executeActivity, signalOf } from "./activity";
import { dailyGoal, homeGoalDesign } from "./dailyGoal";
import { buildDailySample, dailyMetricByKey, localTodayIso } from "./daily";
import { due, collectApi, type ApiBatch } from "./api";
import { automaticConnection } from "./connections";

export interface HomeWidget {
  onDisplayError?(): void;
  onResume?(listener: () => void): () => void;
  onOpen?(listener: (id: string) => void): () => void;
  refresh?(id: string): Promise<boolean>;
  setStale?(id: string, stale: boolean): Promise<void>;
  selected(): Promise<string[]>;
  select(id: string, card: string): Promise<string>;
  publish(id: string, card: string): Promise<void>;
}

export interface LayoutBlock {
  kind: "value" | "chart" | "delta" | "date" | "text";
  weight: number;
  text?: string;
}
export type WidgetLayout = LayoutBlock[][];

export function widgetLayout(item: HydratedArtifact): WidgetLayout | undefined {
  const { view } = item.artifact;
  const raw = view.props?.layout;
  if (!raw || raw.length > 65536 || !supported.has(view.component)) return;
  try {
    const rows: WidgetLayout = JSON.parse(raw);
    if (!Array.isArray(rows) || !rows.length || rows.flat().length > 128) return;
    return rows.map((row) => {
      if (!Array.isArray(row) || !row.length) throw new Error();
      return row.map(({ kind, weight, text }) => {
        if (
          !["value", "chart", "delta", "date", "text"].includes(kind) ||
          ![1, 2, 3].includes(weight)
        )
          throw new Error();
        if (kind !== "text") return { kind, weight };
        if (typeof text !== "string" || !text.trim() || [...text].length > 36) throw new Error();
        return { kind, weight, text };
      });
    });
  } catch {
    return;
  }
}

const supported = new Set(["MetricStatCard", "ProgressRing", "ActivityHeatmap"]);

export function metricPeriod(days: number) {
  return days === 1 ? "오늘" : `최근 ${days}일`;
}

export function metricGrid({ artifact, hydratedQueries }: HydratedArtifact) {
  const { view, queries } = artifact;
  if (
    view.id !== "metric-grid" ||
    queries.length < 2 ||
    queries.length > 4 ||
    view.children.length !== queries.length - 1
  )
    return;
  const cells = [];
  for (const [index, node] of [view, ...view.children].entries()) {
    const spec = queries[index]!;
    const query = hydratedQueries[spec.id];
    const label = index === 0 ? node.props.label : node.props.title;
    if (
      !label ||
      node.component !== "MetricStatCard" ||
      !query ||
      query.metricKey !== spec.metricKey ||
      node.dataBindings.primary !== `$queries.${spec.id}`
    )
      return;
    cells.push({
      label,
      amount: amount(query.currentValue, query.unit),
      unit: unitLabel(query.unit),
    });
  }
  return cells;
}

export function homeCard(item: HydratedArtifact) {
  const { artifact, hydratedQueries } = item;
  const { view } = artifact;
  const key = view.dataBindings.primary?.split(".")[1] ?? artifact.queries[0]?.id;
  const query = key && Object.hasOwn(hydratedQueries, key) ? hydratedQueries[key] : undefined;
  const metrics = metricGrid(item);
  if (
    !query ||
    artifact.target !== "os_widget" ||
    artifact.status !== "active" ||
    !supported.has(view.component) ||
    (view.children.length && !metrics)
  )
    return undefined;
  const layout = widgetLayout(item);
  const goal = dailyGoal(item, query);
  const design = goal ? homeGoalDesign(goal) : displayDesign(item, query);
  const activity = activityOf(item);
  const state = activity && activityState(item);
  const first = activity?.actions[homeActionIndex(item)];
  const signal = signalOf(item);
  const step =
    artifact.queries.length === 1 &&
    !artifact.queries[0]?.dimensionFilter &&
    !artifact.queries[0]?.groupBy
      ? dailyMetricByKey(query.metricKey)?.steps[0]
      : undefined;
  return {
    ...(metrics && { metrics }),
    ...(step && { quick: step.label }),
    ...(activity &&
      first &&
      (first.op === "add" ||
        first.op === "start" ||
        first.op === "stop" ||
        (first.op === "finish" && !state?.value)) && { quick: actionLabel(first, activity.unit) }),
    ...(design && { canvas: drawDesign(design, query) }),
    ...(layout && { layout, delta: query.deltaPct, change: changeLabel(query) }),
    title: artifact.title,
    period: metrics
      ? metricPeriod(artifact.queries[0]!.rangeDays)
      : signal?.matched
        ? `조건 충족 · ${signal.label}`
        : state?.startedAt
          ? "진행 중"
          : activity?.kind === "status"
            ? state?.value
              ? "완료"
              : "미완료"
            : activity?.hours
              ? `최근 ${activity.hours}시간`
              : (query.timeSeries.at(-1)?.date ?? "기간 내 기록 없음"),
    kind: view.component,
    value: query.currentValue,
    unit: unitLabel(query.unit),
    goal: query.targetValue ?? 0,
    points: activity?.hours
      ? []
      : view.component === "ActivityHeatmap"
        ? query.dailyCounts.slice(-28).map((point) => point.level)
        : query.timeSeries.slice(-28).map((point) => point.value),
  };
}

export function selectedItem(snapshot: AppSnapshot, id: string) {
  const item = snapshot.osWidgets.find(({ artifact }) => artifact.id === id);
  if (
    !item ||
    !item.artifact.queries.every((query) =>
      snapshot.sources.some((source) => source.connected && source.key === query.metricKey),
    )
  )
    return;
  return item;
}

export async function publishHomeWidget(home: HomeWidget, snapshot: AppSnapshot, ids?: string[]) {
  const selected = ids ?? (await home.selected());
  await Promise.all(
    selected.map(async (id) => {
      const item = selectedItem(snapshot, id);
      const card = item && homeCard(item);
      await home.publish(id, card ? JSON.stringify(card) : "");
    }),
  );
}

export function widgetBoardId(snapshot: AppSnapshot, id: string) {
  const widget = selectedItem(snapshot, id)?.artifact;
  const target = widget?.parentArtifactId ?? widget?.id;
  return snapshot.pinned.find(
    ({ artifact }) => artifact.id === target && artifact.status === "active",
  )?.artifact.id;
}

function homeActionIndex(item: HydratedArtifact) {
  const spec = activityOf(item);
  if (spec && toolOf(item) && (spec.kind ?? "number") === "number") return primaryIndex(spec);
  if (spec?.kind === "timer")
    return spec.actions.findIndex(
      (a) => a.op === (activityState(item)?.startedAt ? "stop" : "start"),
    );
  return 0;
}

async function homeSnapshot(client: OneEngineClient) {
  let snapshot = await client.getSnapshot({});
  if (snapshot.dbPath === ":memory:") snapshot = await client.initStore({ dbPath: "" });
  if (!snapshot.dbPath || snapshot.dbPath === ":memory:")
    throw new Error("저장소를 열지 못했습니다.");
  return snapshot;
}

let pendingLog = Promise.resolve();

export function quickLog(
  client: OneEngineClient,
  id: string,
  step: number | { metricKey: string; index: number },
  home?: HomeWidget,
  input?: number,
  tappedLabel?: string,
) {
  const stepIndex = typeof step === "number" ? step : step.index;
  const task = pendingLog.then(async () => {
    if (home && !(await home.selected()).includes(id))
      throw new Error("홈 화면에서 제거된 위젯입니다.");
    const snapshot = home ? await homeSnapshot(client) : await client.getSnapshot({});
    const item = home
      ? selectedItem(snapshot, id)
      : snapshot.pinned.find(({ artifact }) => artifact.id === id);
    const binding =
      typeof step === "number"
        ? item?.artifact.queries[0]
        : !home && item?.artifact.view.id === "metric-grid"
          ? item.artifact.queries.find((q) => q.metricKey === step.metricKey)
          : undefined;
    const query = binding && item?.hydratedQueries[binding.id];
    const dailyStep = query && dailyMetricByKey(query.metricKey)?.steps[stepIndex];
    const activity = item && activityOf(item);
    const index = home && item ? homeActionIndex(item) : stepIndex;
    const action = activity?.actions[index];
    const quick = home && item && homeCard(item)?.quick;
    if (
      !item ||
      !query ||
      query.metricKey !== binding.metricKey ||
      (!dailyStep && !action) ||
      item.artifact.status !== "active" ||
      !snapshot.sources.some((s) => s.key === query.metricKey && s.connected) ||
      (home && (stepIndex !== 0 || !quick || (tappedLabel !== undefined && quick !== tappedLabel)))
    )
      throw new Error("기록할 위젯을 다시 확인해 주세요.");
    const date = query.dailyCounts.at(-1)?.date ?? localTodayIso();
    const today = query.timeSeries.find((point) => point.date === date)?.value ?? 0;
    const next =
      activity && action
        ? await executeActivity(client, home ? (widgetBoardId(snapshot, id) ?? "") : id, {
            op: "press",
            index,
            value: input,
          })
        : await client.ingestSamples({
            samples: [buildDailySample(query.metricKey, today + dailyStep!.delta, date)],
            runTriggers: true,
          });
    if (home) await publishHomeWidget(home, next).catch(() => home.onDisplayError?.());
    return next;
  });
  pendingLog = task.then(
    () => {},
    () => {},
  );
  return task;
}

export async function refreshHomeWidget(
  client: OneEngineClient,
  home: HomeWidget,
  deps: GithubDeps = {},
  requestedId?: string,
) {
  const ids = (await home.selected()).filter(
    (id) => requestedId === undefined || id === requestedId,
  );
  if (!ids.length) return requestedId === undefined;
  const snapshot = await homeSnapshot(client);
  if (requestedId && !selectedItem(snapshot, requestedId)) return false;
  const groups = snapshot.sourceSettings.flatMap((settings) => {
    const connection = automaticConnection(settings);
    if (!connection) return [];
    const remote = ids.filter((id) => {
      const item = selectedItem(snapshot, id);
      return (
        item &&
        homeCard(item) &&
        item.artifact.queries.some((q) => q.metricKey.startsWith(`${settings.source}.`))
      );
    });
    return remote.length ? [{ settings, remote, connection }] : [];
  });
  const custom = Object.entries(snapshot.apiConnections).flatMap(([key, record]) => {
    const remote = ids.filter((id) =>
      selectedItem(snapshot, id)?.artifact.queries.some((q) => q.metricKey === key),
    );
    if (!remote.length) return [];
    try {
      if (!requestedId && !due(record, deps.now)) return [];
    } catch (error) {
      return [{ key, remote, error }];
    }
    return [{ key, remote, error: undefined }];
  });
  await publishHomeWidget(
    home,
    snapshot,
    ids.filter((id) => ![...groups, ...custom].some((group) => group.remote.includes(id))),
  );
  const refreshed = new Set<string>();
  async function publishUpdated(updated: AppSnapshot, remaining: string[]) {
    if (deps.signal?.aborted) return;
    await publishHomeWidget(home, updated, remaining);
    for (const id of remaining) refreshed.add(id);
  }
  const batch: ApiBatch = new Map();
  const results = await Promise.allSettled([
    ...custom.map(async ({ key, remote, error }) => {
      if (error) throw error;
      const reading = await collectApi(client, snapshot, key, deps, batch);
      const active = await home.selected();
      const latest = await client.getSnapshot({});
      const remaining = remote.filter(
        (id) =>
          active.includes(id) &&
          selectedItem(latest, id)?.artifact.queries.some((q) => q.metricKey === key),
      );
      if (
        deps.signal?.aborted ||
        !remaining.length ||
        latest.apiConnections[key]?.lastSync !== reading.lastSync
      )
        return requestedId === undefined;
      await publishUpdated(await client.apiReading(reading), remaining);
      return true;
    }),
    ...groups.map(async ({ settings, remote, connection }) => {
      const samples = await connection.collect(settings, deps);
      const active = await home.selected();
      const latest = await client.getSnapshot({});
      const remaining = remote.filter((id) => active.includes(id) && selectedItem(latest, id));
      const current = latest.sourceSettings.find((s) => s.source === settings.source);
      if (
        deps.signal?.aborted ||
        !remaining.length ||
        JSON.stringify(current) !== JSON.stringify(settings)
      )
        return requestedId === undefined;
      await publishUpdated(await client.ingestSamples({ samples, runTriggers: false }), remaining);
      return true;
    }),
  ]);
  if (home.setStale) {
    const requests = [...custom, ...groups];
    const failed = new Set(
      requests.flatMap(({ remote }, index) =>
        results[index]?.status === "rejected" || deps.signal?.aborted ? remote : [],
      ),
    );
    const active = await home.selected();
    for (const id of active) {
      if (failed.has(id) || refreshed.has(id)) await home.setStale(id, failed.has(id));
    }
  }
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
    if (!result.value) return false;
  }
  return !deps.signal?.aborted;
}
