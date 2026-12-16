import { useEffect, useRef, useState } from "react";
import { toast } from "@unikit-bridge/ui";
import { syncGithub, syncHealthConnect, type HealthConnectConnector, type SourceSyncResult } from "@one/core-client/sources";
import { syncUsage } from "@one/core-client/usage";
import type { Engine } from "./useEngine";

const labels: Record<string, string> = {
  github: "GitHub",
  health_connect: "Health Connect",
  usage: "OpenRouter",
};

export interface SourceSyncController {
  syncing?: string;
  sync(source: string): Promise<SourceSyncResult>;
}

function failed(source: string, detail: string): SourceSyncResult {
  return { source, outcome: "failed", detail };
}

export function useSourceSync(engine: Engine, healthConnect?: HealthConnectConnector): SourceSyncController {
  const [syncing, setSyncing] = useState<string>();
  const busy = useRef(false);
  const latest = useRef(engine);
  latest.current = engine;

  async function sync(source: string, quiet = false): Promise<SourceSyncResult> {
    if (busy.current) {
      if (!quiet) toast.error(`${labels[source] ?? source} 동기화에 실패했습니다.`, { description: "이미 동기화 중입니다" });
      return failed(source, "이미 동기화 중입니다");
    }
    busy.current = true;
    setSyncing(source);
    const current = latest.current;
    try {
      const snapshot = await current.client.getSnapshot({});
      const settings = snapshot.sourceSettings.find((item) => item.source === source);
      let result: SourceSyncResult;
      if (source === "github") {
        result = settings?.realData
          ? await syncGithub(current.client, settings)
          : failed(source, "GitHub 실제 연결 설정이 없습니다");
      } else if (source === "usage" && settings) {
        const updated = await syncUsage(current.client, settings);
        result = { source, outcome: "accepted", detail: "API 비용과 AI 잔여 한도를 갱신했습니다.", snapshot: updated };
      } else if (source === "health_connect") {
        result = healthConnect
          ? await syncHealthConnect(current.client, healthConnect, settings?.syncDays ?? 30)
          : failed(source, "이 기기에서는 Health Connect를 쓸 수 없습니다");
      } else {
        result = failed(source, "이 소스는 실제 연결을 지원하지 않습니다");
      }
      if (result.snapshot) latest.current.setSnapshot(result.snapshot);
      const label = labels[source] ?? source;
      if (result.outcome === "accepted") toast.success(`${label} 동기화를 마쳤습니다.`, { description: result.detail });
      else toast.error(`${label} 동기화에 실패했습니다.`, { description: result.detail });
      return result;
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      toast.error(`${labels[source] ?? source} 동기화에 실패했습니다.`, { description: detail });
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
    void (async () => {
      for (const item of snapshot.sourceSettings) {
        if (!active) return;
        if (!item.realData || !item.autoSync) continue;
        if (item.source === "github" || item.source === "usage") {
          await sync(item.source, true);
        } else if (item.source === "health_connect" && healthConnect) {
          const granted = await healthConnect.hasAccess().catch(() => false);
          if (active && granted) await sync("health_connect", true);
        }
      }
    })();
    return () => { active = false; };
  }, [loaded, healthConnect]);

  return { syncing, sync };
}
