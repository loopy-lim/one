import type { AppSnapshot, HydratedArtifact, OneEngineClient } from "./contract";
import { type GithubDeps } from "./github";
import { changeLabel, unitLabel } from "./metricDisplay";
import { designOf, drawDesign } from "./design";
import { due, collectApi } from "./api";
import { automaticConnection } from "./connections";

export interface HomeWidget {
  onResume?(listener: () => void): () => void;
  refresh?(id: string): Promise<boolean>;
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

export function homeCard(item: HydratedArtifact) {
  const { artifact, hydratedQueries } = item;
  const { view } = artifact;
  const key = view.dataBindings.primary?.split(".")[1] ?? artifact.queries[0]?.id;
  const query = key && Object.hasOwn(hydratedQueries, key) ? hydratedQueries[key] : undefined;
  if (
    !query ||
    artifact.target !== "os_widget" ||
    artifact.status !== "active" ||
    !supported.has(view.component) ||
    view.children.length
  )
    return undefined;
  const layout = widgetLayout(item);
  const design = designOf(item);
  return {
    ...(design && { canvas: drawDesign(design, query) }),
    ...(layout && { layout, delta: query.deltaPct, change: changeLabel(query) }),
    title: artifact.title,
    period: query.timeSeries.at(-1)?.date ?? "기간 내 기록 없음",
    kind: view.component,
    value: query.currentValue,
    unit: unitLabel(query.unit),
    goal: query.targetValue ?? 0,
    points:
      view.component === "ActivityHeatmap"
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
  let snapshot = await client.getSnapshot({});
  if (snapshot.dbPath === ":memory:") snapshot = await client.initStore({ dbPath: "" });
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
    return remote.length && (requestedId || due(record, deps.now)) ? [{ key, remote }] : [];
  });
  await publishHomeWidget(
    home,
    snapshot,
    ids.filter((id) => ![...groups, ...custom].some((group) => group.remote.includes(id))),
  );
  const results = await Promise.allSettled([
    ...custom.map(async ({ key, remote }) => {
      const reading = await collectApi(client, snapshot, key, deps);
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
      const updated = await client.apiReading(reading);
      if (!deps.signal?.aborted) await publishHomeWidget(home, updated, remaining);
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
      const updated = await client.ingestSamples({ samples, runTriggers: false });
      if (!deps.signal?.aborted) await publishHomeWidget(home, updated, remaining);
      return true;
    }),
  ]);
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
    if (!result.value) return false;
  }
  return !deps.signal?.aborted;
}
