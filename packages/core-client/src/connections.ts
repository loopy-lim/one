import type { NormalizedMetricSample, OneEngineClient, SourceSettings } from "./contract";
import { githubPublicFallback, type GithubDeps } from "./github";
import { githubReading, syncGithub, type SourceSyncResult } from "./sources";
import { syncUsage, usageReading } from "./usage";
import { GITHUB_SCOPE, OPENROUTER } from "./security";

export interface ApiConnection {
  label: string;
  scope: string;
  enabled: (settings: SourceSettings) => boolean;
  collect: (settings: SourceSettings, deps: GithubDeps) => Promise<NormalizedMetricSample[]>;
  sync: (
    client: OneEngineClient,
    settings: SourceSettings,
    deps?: GithubDeps,
  ) => Promise<SourceSyncResult>;
}

export const connections = new Map<string, ApiConnection>([
  [
    "github",
    {
      label: "GitHub",
      scope: GITHUB_SCOPE,
      enabled: (settings) => !!settings.account.trim(),
      collect: async (settings, deps) => (await githubReading(settings, deps)).samples,
      sync: syncGithub,
    },
  ],
  [
    "usage",
    {
      label: "OpenRouter",
      scope: OPENROUTER,
      enabled: (settings) => !!settings.token,
      collect: usageReading,
      sync: async (client, settings) => ({
        source: settings.source,
        outcome: "accepted",
        detail: "API 비용과 AI 잔여 한도를 갱신했습니다.",
        snapshot: await syncUsage(client, settings),
      }),
    },
  ],
]);

export const publicGithubRefreshMinutes = 15;

export function recentlySyncedPublicGithub(settings: SourceSettings, now = Date.now()) {
  if (
    settings.source !== "github" ||
    settings.lastSyncOutcome !== "accepted" ||
    !settings.lastSyncAt
  )
    return false;
  if (settings.token && !settings.lastSyncDetail?.startsWith(githubPublicFallback)) return false;
  const age = now - Date.parse(settings.lastSyncAt);
  return age >= 0 && age < publicGithubRefreshMinutes * 60_000;
}

export function automaticConnection(settings: SourceSettings) {
  const connection = connections.get(settings.source);
  return settings.realData && settings.autoSync && connection?.enabled(settings)
    ? connection
    : undefined;
}
