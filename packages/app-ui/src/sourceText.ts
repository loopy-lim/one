import type { SourceSettings } from "@one/core-client/contract";
import {
  githubPublicFallback,
  githubRateLimit,
  githubReadDenied,
  githubSyncUnauthorized,
} from "@one/core-client/github";
import { formatRunTime } from "./compilerText";

export function githubStatus(settings: SourceSettings | undefined) {
  if (settings?.source !== "github" || !settings.realData) return;
  const detail = settings.lastSyncDetail ?? "";
  const rejected =
    detail.startsWith(githubSyncUnauthorized) || detail === "GitHub 토큰이 유효하지 않습니다";
  const failed =
    settings.lastSyncOutcome === "failed" || rejected || detail.startsWith(githubReadDenied);
  const fallback = detail.startsWith(githubPublicFallback);
  const [summary, reason] = fallback
    ? detail.slice(githubPublicFallback.length).trim().split("\n", 2)
    : [detail];
  const needsLogin = Boolean(settings.token) && (rejected || reason === githubSyncUnauthorized);
  const offerLogin = needsLogin || (!settings.token && detail.startsWith(githubRateLimit));
  const label = failed
    ? "동기화 실패"
    : fallback
      ? "공개 조회"
      : settings.lastSyncOutcome === "accepted"
        ? "연결됨"
        : settings.lastSyncAt
          ? "이전 기록"
          : "동기화 대기";
  return { failed, needsLogin, offerLogin, fallback, label, summary, reason };
}

export function describeSyncedSource(settings: SourceSettings | undefined): string | undefined {
  if (!settings?.lastSyncAt) return undefined;
  const detail = settings.lastSyncDetail ? ` · ${settings.lastSyncDetail}` : "";
  return `마지막 동기화 ${formatRunTime(settings.lastSyncAt)}${detail}`;
}

export function describeConnection(input: {
  connected: boolean;
  real: boolean;
  days: number;
  count: number;
}): string {
  const state = input.connected ? (input.real ? "실제 연결됨" : "연결됨") : "연결 안 됨";
  return `${state} · ${input.days}일 · ${input.count}건`;
}
