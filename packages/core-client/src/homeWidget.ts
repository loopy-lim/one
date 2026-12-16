import type { AppSnapshot, HydratedArtifact, OneEngineClient } from "./contract";
import { collectGithubSamples, type GithubDeps } from "./github";

export interface HomeWidget {
  onResume?(listener: () => void): () => void;
  refresh?(id: string): Promise<boolean>;
  selected(): Promise<string[]>;
  select(id: string, card: string): Promise<string>;
  publish(id: string, card: string): Promise<void>;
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
  return {
    title: artifact.title,
    period: query.timeSeries.at(-1)?.date ?? "기간 내 기록 없음",
    kind: view.component,
    value: query.currentValue,
    unit: query.unit,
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
  const github = snapshot.sourceSettings.find((s) => s.source === "github");
  const remote = ids.filter((id) => {
    const item = selectedItem(snapshot, id);
    return (
      github?.realData &&
      github.autoSync &&
      item &&
      homeCard(item) &&
      item.artifact.queries.some((q) => q.metricKey.startsWith("github."))
    );
  });
  await publishHomeWidget(
    home,
    snapshot,
    ids.filter((id) => !remote.includes(id)),
  );
  if (github && remote.length) {
    const { samples } = await collectGithubSamples(
      {
        owner: github.account,
        repos: github.repos,
        token: github.token || undefined,
        days: github.syncDays,
      },
      deps,
    );
    const active = await home.selected();
    snapshot = await client.getSnapshot({});
    const remaining = remote.filter((id) => active.includes(id) && selectedItem(snapshot, id));
    const current = snapshot.sourceSettings.find((s) => s.source === "github");
    if (
      deps.signal?.aborted ||
      !remaining.length ||
      JSON.stringify(current) !== JSON.stringify(github)
    )
      return requestedId === undefined;
    snapshot = await client.ingestSamples({ samples, runTriggers: false });
    if (!deps.signal?.aborted) await publishHomeWidget(home, snapshot, remaining);
  }
  return !deps.signal?.aborted;
}
