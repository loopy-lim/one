import { useEffect, useRef, useState } from "react";
import { toast } from "@unikit-bridge/ui";
import {
  syncHealthConnect,
  syncHealthKit,
  type HealthConnectConnector,
  type SourceSyncResult,
} from "@one/core-client/sources";
import { due, refreshApi, type ApiBatch } from "@one/core-client/api";
import {
  automaticConnection,
  connections,
  recentlySyncedPublicGithub,
} from "@one/core-client/connections";
import type { Engine } from "./useEngine";

const labels: Record<string, string> = {
  health_connect: "Health Connect",
  healthkit: "HealthKit",
  ...Object.fromEntries([...connections].map(([id, connection]) => [id, connection.label])),
};

export interface SourceSyncController {
  syncing?: string;
  sync(source: string): Promise<SourceSyncResult>;
}

function failed(source: string, detail: string): SourceSyncResult {
  return { source, outcome: "failed", detail };
}

export function useSourceSync(
  engine: Engine,
  healthConnect?: HealthConnectConnector,
  healthKit?: HealthConnectConnector,
): SourceSyncController {
  const [syncing, setSyncing] = useState<string>();
  const busy = useRef(false);
  const receipts = useRef(new Map<string, number>());
  const latest = useRef(engine);
  latest.current = engine;

  async function sync(source: string, quiet = false): Promise<SourceSyncResult> {
    if (busy.current) {
      if (!quiet)
        toast.error(`${labels[source] ?? source} 동기화에 실패했습니다.`, {
          description: "이미 동기화 중입니다",
        });
      return failed(source, "이미 동기화 중입니다");
    }
    busy.current = true;
    setSyncing(source);
    const previous = receipts.current.get(source);
    if (previous !== undefined) toast.dismiss(previous);
    const label = labels[source] ?? source;
    const current = latest.current;
    try {
      const snapshot = await current.client.getSnapshot({});
      const settings = snapshot.sourceSettings.find((item) => item.source === source);
      let result: SourceSyncResult;
      const connection = connections.get(source);
      if (connection) {
        result = settings?.realData
          ? await connection.sync(current.client, settings, { verifyOnUnauthorized: !quiet })
          : failed(source, "실제 연결 설정이 없습니다");
      } else if (source === "health_connect") {
        result = healthConnect
          ? await syncHealthConnect(current.client, healthConnect, settings?.syncDays ?? 30)
          : failed(source, "이 기기에서는 Health Connect를 쓸 수 없습니다");
      } else if (source === "healthkit") {
        result = healthKit
          ? await syncHealthKit(current.client, healthKit, settings?.syncDays ?? 30)
          : failed(source, "이 기기에서는 HealthKit을 쓸 수 없습니다");
      } else {
        result = failed(source, "이 소스는 실제 연결을 지원하지 않습니다");
      }
      if (result.snapshot) latest.current.setSnapshot(result.snapshot);
      const receipt =
        result.outcome === "accepted"
          ? toast.success(`${label} 동기화를 마쳤습니다.`, { description: result.detail })
          : toast.error(`${label} 동기화에 실패했습니다.`, { description: result.detail });
      receipts.current.set(source, receipt);
      return result;
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      receipts.current.set(
        source,
        toast.error(`${label} 동기화에 실패했습니다.`, { description: detail }),
      );
      return failed(source, detail);
    } finally {
      busy.current = false;
      setSyncing(undefined);
    }
  }

  const loaded = Boolean(engine.snapshot);
  useEffect(() => {
    const snapshot = latest.current.snapshot;
    if (!snapshot) return;
    let active = true;
    async function refreshDue() {
      const current = latest.current.snapshot;
      if (!current) return;
      const batch: ApiBatch = new Map();
      for (const [key, record] of Object.entries(current.apiConnections)) {
        if (!active) return;
        try {
          if (!due(record)) continue;
          const updated = await refreshApi(latest.current.client, current, key, {}, batch);
          if (active) latest.current.setSnapshot(updated);
        } catch (error) {
          if (error instanceof Error && "code" in error && error.code === "codex_binding_changed")
            continue;
          if (active) toast.error("API 갱신에 실패해 마지막 기록을 유지합니다.");
        }
      }
    }
    const timer = setInterval(() => {
      if (!busy.current && !latest.current.busy) void refreshDue();
    }, 300_000);
    void (async () => {
      await refreshDue();
      for (const item of snapshot.sourceSettings) {
        if (!active) return;
        if (!item.realData || !item.autoSync || recentlySyncedPublicGithub(item)) continue;
        if (automaticConnection(item)) {
          await sync(item.source, true);
        } else if (item.source === "health_connect" && healthConnect) {
          const granted = await healthConnect.hasAccess().catch(() => false);
          if (active && granted) await sync("health_connect", true);
        } else if (item.source === "healthkit" && healthKit) {
          const granted = await healthKit.hasAccess().catch(() => false);
          if (active && granted) await sync("healthkit", true);
        }
      }
    })();
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loaded, healthConnect, healthKit]);

  return { syncing, sync };
}
