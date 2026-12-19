import type { NormalizedMetricSample, OneEngineClient, SourceSettings } from "./contract";
import { bearer, OPENROUTER } from "./security";
import type { GithubDeps } from "./github";

export interface UsageReading {
  cost: number;
  remaining: number;
}

export function usageSamples(reading: UsageReading, now = new Date()): NormalizedMetricSample[] {
  const { cost, remaining } = reading;
  if (
    !Number.isFinite(cost) ||
    cost < 0 ||
    !Number.isFinite(remaining) ||
    remaining < 0 ||
    remaining > 100
  )
    throw new Error("API 비용은 0 이상, 잔여율은 0~100 사이로 입력하세요.");
  const timestamp = now.toISOString().slice(0, 10);
  return Object.entries({
    "usage.api.cost.daily": cost,
    "usage.ai.quota.remaining": remaining,
  }).map(([metricKey, value]) => {
    const id = `${metricKey}:${timestamp}`;
    return { id, sourceRecordId: id, metricKey, timestamp, value, dimensions: {} };
  });
}

export async function readOpenRouter(token: string, deps: GithubDeps = {}): Promise<UsageReading> {
  if (!token.trim()) throw new Error("OpenRouter API 키를 입력하세요.");
  const response = await (deps.fetch ?? globalThis.fetch)(`${OPENROUTER}/key`, {
    headers: { Authorization: await bearer(OPENROUTER, token.trim()) },
    redirect: "error",
    signal: deps.signal,
  });
  if (!response.ok) throw new Error(`OpenRouter 사용량 조회 실패 (HTTP ${response.status})`);
  const { data } = await response.json();
  if (data?.limit === null)
    throw new Error("이 키에는 지출 한도가 없습니다. 한도를 설정하거나 직접 입력하세요.");
  if (
    !Number.isFinite(data?.usage_daily) ||
    data.usage_daily < 0 ||
    !Number.isFinite(data.limit) ||
    data.limit <= 0 ||
    !Number.isFinite(data.limit_remaining) ||
    data.limit_remaining < 0 ||
    data.limit_remaining > data.limit
  )
    throw new Error("키별 비용과 남은 한도를 확인할 수 없습니다.");
  return { cost: data.usage_daily, remaining: 100 * (data.limit_remaining / data.limit) };
}

export async function saveUsage(
  client: OneEngineClient,
  input: UsageReading | { token: string; autoSync: boolean },
  deps: GithubDeps = {},
) {
  const token = "token" in input ? input.token.trim() : "";
  const reading = "token" in input ? await readOpenRouter(token, deps) : input;
  const samples = usageSamples(reading, deps.now);
  await client.updateSourceSettings({
    source: "usage",
    realData: true,
    account: "",
    repos: [],
    token,
    syncDays: 1,
    autoSync: "autoSync" in input && input.autoSync,
  });
  await client.connectSource({ source: "usage", seedDays: 0 });
  return storeReading(client, samples);
}

async function storeReading(client: OneEngineClient, samples: NormalizedMetricSample[]) {
  await client.ingestSamples({ samples, runTriggers: true });
  return client.recordSourceSync({
    source: "usage",
    outcome: "accepted",
    detail: "API 비용과 AI 잔여 한도 기록",
  });
}

export async function usageReading(settings: SourceSettings, deps: GithubDeps) {
  if (settings.source !== "usage" || !settings.realData || !settings.token)
    throw new Error("OpenRouter 연결이 필요합니다.");
  return usageSamples(await readOpenRouter(settings.token, deps), deps.now);
}

export async function syncUsage(
  client: OneEngineClient,
  settings: SourceSettings,
  deps: GithubDeps = {},
) {
  const samples = await usageReading(settings, deps);
  const snapshot = await client.getSnapshot({});
  const current = snapshot.sourceSettings.find((s) => s.source === "usage");
  if (
    JSON.stringify(current) !== JSON.stringify(settings) ||
    !snapshot.sources.some((m) => m.source === "usage" && m.connected)
  )
    throw new Error("사용량 연결 상태가 변경되었습니다.");
  return storeReading(client, samples);
}
