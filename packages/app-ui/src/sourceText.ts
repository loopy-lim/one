import type { SourceSettings } from "@one/core-client/contract";
import { formatRunTime } from "./compilerText";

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
