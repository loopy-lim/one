import { useEffect, useRef, useState } from "react";
import { toast } from "@unikit-bridge/ui";
import {
  growthEventKey,
  probeCompiler,
  runCompilerGrowth,
  type CompilerGrowthResult,
} from "@one/core-client/compiler";
import type {
  CompilerSettings,
  CompilerState,
  UpdateCompilerSettingsInput,
} from "@one/core-client/contract";
import { describeGrowth } from "./compilerText";
import type { Engine } from "./useEngine";

const RETRY_DELAY_MS = 10 * 60_000;

export interface CompilerController {
  state?: CompilerState;
  running: "idle" | "auto" | "manual";
  save(input: UpdateCompilerSettingsInput): Promise<CompilerState>;
  probe(settings: CompilerSettings): Promise<string>;
  grow(): Promise<CompilerGrowthResult>;
}

export function useCompiler(engine: Engine): CompilerController {
  const client = engine.client;
  const snapshot = engine.snapshot;
  const initialized = !!snapshot;
  const [state, setState] = useState<CompilerState>();
  const [running, setRunning] = useState<"idle" | "auto" | "manual">("idle");
  const autoGrow = state?.settings.autoGrow;
  const ready = state?.ready;
  const alive = useRef(true);
  const busy = useRef(false);
  const seen = useRef(new Set<string>());
  const failedAt = useRef(0);
  const latest = useRef(engine);
  latest.current = engine;

  useEffect(() => {
    if (!initialized) return;
    alive.current = true;
    const load = async () => {
      try {
        const next = await client.getCompilerState({});
        if (alive.current) setState(next);
      } catch (cause) {
        toast.error("AI 연결 설정을 불러오지 못했습니다.", {
          description: cause instanceof Error ? cause.message : String(cause),
        });
      }
    };
    void load();
    return () => {
      alive.current = false;
    };
  }, [client, initialized]);

  async function settle(result: CompilerGrowthResult) {
    const fresh = await latest.current.client.getSnapshot({}).catch(() => undefined);
    if (!alive.current) return;
    if (fresh) latest.current.setSnapshot(fresh);
    setState(result.state);
  }

  useEffect(() => {
    if (!snapshot || !autoGrow || !ready || busy.current) return;
    const key = growthEventKey(snapshot);
    if (!key || seen.current.has(key) || Date.now() - failedAt.current < RETRY_DELAY_MS) return;
    seen.current.add(key);
    busy.current = true;
    setRunning("auto");
    void (async () => {
      try {
        const result = await runCompilerGrowth(client, "auto");
        if (result.outcome === "failed") {
          seen.current.delete(key);
          failedAt.current = Date.now();
        } else if (alive.current && result.outcome === "accepted") {
          toast.success("AI가 새 위젯 제안을 인박스에 추가했습니다.", {
            description: result.detail,
          });
        }
        await settle(result);
      } catch (cause) {
        seen.current.delete(key);
        if (alive.current)
          toast.error("자동 위젯 제안 요청을 마치지 못했습니다.", {
            description: cause instanceof Error ? cause.message : String(cause),
          });
      } finally {
        busy.current = false;
        if (alive.current) setRunning("idle");
      }
    })();
  }, [client, snapshot, autoGrow, ready]);

  async function save(input: UpdateCompilerSettingsInput) {
    const next = await client.updateCompilerSettings(input);
    failedAt.current = 0;
    if (alive.current) setState(next);
    return next;
  }

  async function grow() {
    if (busy.current) {
      if (!state) throw new Error("AI에 위젯을 요청하는 중입니다.");
      return { outcome: "failed" as const, detail: "이미 AI에 위젯을 요청하는 중입니다.", state };
    }
    busy.current = true;
    setRunning("manual");
    try {
      const result = await runCompilerGrowth(client, "manual");
      await settle(result);
      const notice = describeGrowth(result);
      if (result.outcome === "accepted") toast.success(notice.title, { description: notice.description });
      else toast.error(notice.title, { description: notice.description });
      return result;
    } finally {
      busy.current = false;
      if (alive.current) setRunning("idle");
    }
  }

  return { state, running, save, probe: probeCompiler, grow };
}
