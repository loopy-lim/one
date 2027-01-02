import type {
  AppSnapshot,
  NormalizedMetricSample,
  OneEngineClient,
  SourceSettings,
  SourceSyncOutcome,
} from "./contract";
import {
  collectGithubSamples,
  GITHUB_COMMITS,
  GITHUB_PRS,
  GithubApiError,
  githubPublicFallback,
  localDay,
  type GithubDeps,
} from "./github";

export const STEPS_METRIC = "health.steps.daily";
export const SLEEP_METRIC = "health.sleep.duration";

export interface SourceSyncResult {
  source: string;
  outcome: SourceSyncOutcome;
  detail: string;
  snapshot?: AppSnapshot;
}

export interface HealthDailyPoint {
  day: string;
  steps: number;
  sleepHours: number | null;
}

export type HealthConnectStatus = "available" | "unavailable" | "needs_update";

export interface HealthConnectConnector {
  status(): Promise<HealthConnectStatus>;
  hasAccess(): Promise<boolean>;
  requestAccess(): Promise<boolean>;
  readDaily(today: string, days: number): Promise<HealthDailyPoint[]>;
}

export type HealthSource = "health_connect" | "healthkit";

export interface SyncDeps extends GithubDeps {
  now?: Date;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function record(
  client: OneEngineClient,
  source: string,
  outcome: SourceSyncOutcome,
  detail: string,
): Promise<AppSnapshot | undefined> {
  try {
    return await client.recordSourceSync({ source, outcome, detail });
  } catch {
    return undefined;
  }
}

export async function githubReading(settings: SourceSettings, deps: SyncDeps) {
  const { account: owner, repos, token, syncDays: days } = settings;
  if (!owner.trim()) throw new Error("GitHub 사용자명 또는 조직 이름이 필요합니다");
  const plan = { owner, repos, days };
  try {
    const result = await collectGithubSamples({ ...plan, token }, deps);
    return { ...result, fallbackReason: undefined };
  } catch (error) {
    if (
      !token ||
      repos.length ||
      deps.signal?.aborted ||
      !(error instanceof GithubApiError) ||
      error.status !== 401
    )
      throw error;
    try {
      const result = await collectGithubSamples(plan, deps);
      return { ...result, fallbackReason: error.message };
    } catch (retryError) {
      if (deps.signal?.aborted) throw retryError;
      throw new Error(`${error.message} 공개 조회: ${describe(retryError)}`);
    }
  }
}

export async function syncGithub(
  client: OneEngineClient,
  settings: SourceSettings,
  deps: SyncDeps = {},
): Promise<SourceSyncResult> {
  try {
    const collected = await githubReading(settings, deps);
    await client.connectSource({ source: "github", seedDays: 0 });
    await client.ingestSamples({ samples: collected.samples, runTriggers: true });
    const total = (key: string) =>
      collected.samples.reduce(
        (sum, sample) => (sample.metricKey === key ? sum + sample.value : sum),
        0,
      );
    const summary = collected.repos.length
      ? `${collected.days}일 · 커밋 ${total(GITHUB_COMMITS)}건 · 병합 PR ${total(GITHUB_PRS)}건`
      : `최근 ${collected.days}일 동안 커밋·병합 활동이 없어요.`;
    const detail = collected.fallbackReason
      ? `${githubPublicFallback} ${summary}\n${collected.fallbackReason}`
      : summary;
    const snapshot = await record(client, "github", "accepted", detail);
    return { source: "github", outcome: "accepted", detail, snapshot };
  } catch (error) {
    const detail = describe(error);
    return {
      source: "github",
      outcome: "failed",
      detail,
      snapshot: await record(client, "github", "failed", detail),
    };
  }
}

export function healthSamples(
  points: HealthDailyPoint[],
  source: HealthSource = "health_connect",
): NormalizedMetricSample[] {
  const samples: NormalizedMetricSample[] = [];
  for (const point of points) {
    if (point.steps > 0)
      samples.push({
        id: `${source}:steps:${point.day}`,
        metricKey: STEPS_METRIC,
        timestamp: point.day,
        value: point.steps,
        dimensions: { activity: "total" },
        sourceRecordId: `${source}:steps:${point.day}`,
      });
    if (point.sleepHours != null && point.sleepHours > 0)
      samples.push({
        id: `${source}:sleep:${point.day}`,
        metricKey: SLEEP_METRIC,
        timestamp: point.day,
        value: point.sleepHours,
        dimensions: { stage: "total" },
        sourceRecordId: `${source}:sleep:${point.day}`,
      });
  }
  return samples;
}

const healthLabels: Record<HealthSource, string> = {
  health_connect: "Health Connect",
  healthkit: "HealthKit",
};

async function syncHealth(
  client: OneEngineClient,
  connector: HealthConnectConnector,
  source: HealthSource,
  days: number,
  deps: SyncDeps = {},
): Promise<SourceSyncResult> {
  const label = healthLabels[source];
  try {
    const status = await connector.status();
    if (status === "needs_update") throw new Error(`${label} 업데이트가 필요합니다`);
    if (status !== "available") throw new Error(`이 기기에서는 ${label}을 쓸 수 없습니다`);
    if (!(await connector.hasAccess()) && !(await connector.requestAccess()))
      throw new Error(`${label} 권한이 거부되었습니다`);
    const current = await client.getSnapshot({});
    const settings = current.sourceSettings.find((item) => item.source === source);
    if (settings && !settings.realData)
      await client.updateSourceSettings({
        source,
        realData: true,
        account: "",
        token: "",
        repos: [],
        syncDays: days,
        autoSync: true,
      });
    const samples = healthSamples(
      await connector.readDaily(localDay(deps.now ?? new Date()), days),
      source,
    );
    await client.connectSource({ source, seedDays: 0 });
    await client.ingestSamples({ samples, runTriggers: true });
    const steps = samples.filter((sample) => sample.metricKey === STEPS_METRIC).length;
    const sleep = samples.length - steps;
    const detail = `${days}일 · 걸음 ${steps}일 · 수면 ${sleep}일`;
    const snapshot = await record(client, source, "accepted", detail);
    return { source, outcome: "accepted", detail, snapshot };
  } catch (error) {
    const detail = describe(error);
    return {
      source,
      outcome: "failed",
      detail,
      snapshot: await record(client, source, "failed", detail),
    };
  }
}

export function syncHealthConnect(
  client: OneEngineClient,
  connector: HealthConnectConnector,
  days: number,
  deps: SyncDeps = {},
): Promise<SourceSyncResult> {
  return syncHealth(client, connector, "health_connect", days, deps);
}

export function syncHealthKit(
  client: OneEngineClient,
  connector: HealthConnectConnector,
  days: number,
  deps: SyncDeps = {},
): Promise<SourceSyncResult> {
  return syncHealth(client, connector, "healthkit", days, deps);
}
