import type {
  AppSnapshot,
  NormalizedMetricSample,
  OneEngineClient,
  SourceSettings,
  SourceSyncOutcome,
} from "./contract";
import { collectGithubSamples, localDay } from "./github";
import type { GithubDeps } from "./github";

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

export function githubReading(settings: SourceSettings, deps: SyncDeps) {
  if (!settings.account.trim()) throw new Error("GitHub 사용자명 또는 조직 이름이 필요합니다");
  return collectGithubSamples({owner: settings.account, repos: settings.repos, token: settings.token || undefined, days: settings.syncDays}, deps);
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
    const detail = collected.repos.length
      ? `${collected.repos.length}개 저장소 · ${collected.days}일 · 기록 ${collected.samples.length}건`
      : `최근 ${collected.days}일 동안 커밋·병합 활동이 없어요.`;
    const snapshot = await record(client, "github", "accepted", detail);
    return { source: "github", outcome: "accepted", detail, snapshot };
  } catch (error) {
    const detail = describe(error);
    return { source: "github", outcome: "failed", detail, snapshot: await record(client, "github", "failed", detail) };
  }
}

export function healthSamples(points: HealthDailyPoint[]): NormalizedMetricSample[] {
  const samples: NormalizedMetricSample[] = [];
  for (const point of points) {
    if (point.steps > 0)
      samples.push({
        id: `health_connect:steps:${point.day}`,
        metricKey: STEPS_METRIC,
        timestamp: point.day,
        value: point.steps,
        dimensions: { activity: "total" },
        sourceRecordId: `health_connect:steps:${point.day}`,
      });
    if (point.sleepHours != null && point.sleepHours > 0)
      samples.push({
        id: `health_connect:sleep:${point.day}`,
        metricKey: SLEEP_METRIC,
        timestamp: point.day,
        value: point.sleepHours,
        dimensions: { stage: "total" },
        sourceRecordId: `health_connect:sleep:${point.day}`,
      });
  }
  return samples;
}

export async function syncHealthConnect(
  client: OneEngineClient,
  connector: HealthConnectConnector,
  days: number,
  deps: SyncDeps = {},
): Promise<SourceSyncResult> {
  try {
    const status = await connector.status();
    if (status === "needs_update") throw new Error("Health Connect 업데이트가 필요합니다");
    if (status !== "available") throw new Error("이 기기에서는 Health Connect를 쓸 수 없습니다");
    if (!(await connector.hasAccess()) && !(await connector.requestAccess()))
      throw new Error("Health Connect 권한이 거부되었습니다");
    const current = await client.getSnapshot({});
    const settings = current.sourceSettings.find((item) => item.source === "health_connect");
    if (settings && !settings.realData)
      await client.updateSourceSettings({
        source: "health_connect",
        realData: true,
        account: "",
        token: "",
        repos: [],
        syncDays: days,
        autoSync: true,
      });
    const samples = healthSamples(await connector.readDaily(localDay(deps.now ?? new Date()), days));
    await client.connectSource({ source: "health_connect", seedDays: 0 });
    await client.ingestSamples({ samples, runTriggers: true });
    const steps = samples.filter((sample) => sample.metricKey === STEPS_METRIC).length;
    const sleep = samples.length - steps;
    const detail = `${days}일 · 걸음 ${steps}일 · 수면 ${sleep}일`;
    const snapshot = await record(client, "health_connect", "accepted", detail);
    return { source: "health_connect", outcome: "accepted", detail, snapshot };
  } catch (error) {
    const detail = describe(error);
    return {
      source: "health_connect",
      outcome: "failed",
      detail,
      snapshot: await record(client, "health_connect", "failed", detail),
    };
  }
}
