import type { AppSnapshot, HydratedArtifact, OneEngineClient } from "./contract";
import { collectGithubSamples, type GithubDeps } from "./github";

export interface HomeWidget {
  onResume?(listener: () => void): () => void;
  selected(): Promise<string>;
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

export async function publishHomeWidget(
  home: HomeWidget,
  snapshot: AppSnapshot,
  expectedId?: string,
) {
  const id = expectedId ?? (await home.selected());
  if (!id) return;
  const item = selectedItem(snapshot, id);
  const card = item && homeCard(item);
  await home.publish(id, card ? JSON.stringify(card) : "");
}

export async function refreshHomeWidget(
  client: OneEngineClient,
  home: HomeWidget,
  deps: GithubDeps = {},
) {
  const id = await home.selected();
  if (!id) return;
  let snapshot = await client.getSnapshot({});
  if (snapshot.dbPath === ":memory:") snapshot = await client.initStore({ dbPath: "" });
  const item = selectedItem(snapshot, id);
  const github = snapshot.sourceSettings.find((s) => s.source === "github");
  if (
    item &&
    homeCard(item) &&
    github?.realData &&
    github.autoSync &&
    item.artifact.queries.some((q) => q.metricKey.startsWith("github."))
  ) {
    const { samples } = await collectGithubSamples(
      {
        owner: github.account,
        repos: github.repos,
        token: github.token || undefined,
        days: github.syncDays,
      },
      deps,
    );
    if ((await home.selected()) !== id) return;
    snapshot = await client.getSnapshot({});
    const current = snapshot.sourceSettings.find((s) => s.source === "github");
    if (
      deps.signal?.aborted ||
      !selectedItem(snapshot, id) ||
      JSON.stringify(current) !== JSON.stringify(github)
    )
      return;
    snapshot = await client.ingestSamples({ samples, runTriggers: false });
  }
  if (!deps.signal?.aborted) await publishHomeWidget(home, snapshot, id);
}
