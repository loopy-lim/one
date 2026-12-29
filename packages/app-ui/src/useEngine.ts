import { useEffect, useRef, useState } from "react";
import { toast } from "@unikit-bridge/ui";
import type { AppSnapshot, OneEngineClient } from "@one/core-client/contract";
import { activityOf } from "@one/core-client/activity";
import { localTodayIso } from "@one/core-client/daily";

export function useEngine(client: OneEngineClient, dbPath: string) {
  const [snapshot, setSnapshot] = useState<AppSnapshot>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const tail = useRef<Promise<void> | undefined>(undefined);
  const [day, setDay] = useState(localTodayIso);
  const refreshedDay = useRef(day);
  const generation = useRef(0);
  const ready = useRef(false);

  async function execute<T>(
    operation: () => Promise<T>,
    accept: (value: T) => void,
    enqueue = false,
  ): Promise<T | undefined> {
    const pending = tail.current;
    if (pending && !enqueue) return undefined;
    const current = generation.current;
    let release!: () => void;
    const done = new Promise<void>((resolve) => {
      release = resolve;
    });
    tail.current = done;
    setBusy(true);
    setError(undefined);
    let result: T | undefined;
    try {
      if (pending) {
        await pending;
        if (!ready.current) return;
      }
      if (current !== generation.current) return;
      const value = await operation();
      if (generation.current === current) {
        accept(value);
        result = value;
      }
    } catch (cause) {
      if (generation.current === current) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setError(
          !ready.current
            ? "기기의 저장 공간을 확인한 뒤 다시 열어 주세요. 저장소가 열리기 전에는 기록할 수 없습니다."
            : /^[가-힣][^\r\n/\\]{0,119}$/u.test(message)
              ? message
              : "잠시 후 다시 시도해 주세요.",
        );
      }
    } finally {
      release();
      if (generation.current === current && tail.current === done) {
        tail.current = undefined;
        setBusy(false);
      }
    }
    return result;
  }

  async function run<T>(operation: () => Promise<T>, accept: (value: T) => void, enqueue = false) {
    if (ready.current) return execute(operation, accept, enqueue);
  }

  function acceptStore(value: AppSnapshot) {
    if (!value.dbPath || (value.dbPath === ":memory:" && dbPath !== ":memory:")) {
      ready.current = false;
      setSnapshot(undefined);
      throw new Error("Invalid store");
    }
    ready.current = true;
    setSnapshot(value);
  }

  function refresh(enqueue = false) {
    return run(() => client.getSnapshot({}), acceptStore, enqueue);
  }

  useEffect(() => {
    tail.current = undefined;
    setSnapshot(undefined);
    void execute(() => client.initStore({ dbPath }), acceptStore);
    return () => {
      ready.current = false;
      generation.current++;
    };
  }, [client, dbPath, attempt]);

  useEffect(() => {
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 0);
    const timer = setTimeout(
      () => setDay(localTodayIso()),
      Math.max(1, midnight.getTime() - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [day]);

  useEffect(() => {
    if (!snapshot || busy || refreshedDay.current === day) return;
    refreshedDay.current = day;
    void refresh();
  }, [client, snapshot, busy, day]);

  const rolling = snapshot?.pinned.some((item) => !!activityOf(item)?.hours);
  useEffect(() => {
    if (!rolling) return;
    const timer = setInterval(() => {
      void refresh();
    }, 60_000);
    return () => clearInterval(timer);
  }, [client, rolling]);

  function mutate(operation: () => Promise<AppSnapshot>, receipt: string) {
    return run(operation, (value) => {
      setSnapshot(value);
      toast.success(receipt);
    });
  }

  return {
    snapshot,
    busy,
    error,
    clearError: () => setError(undefined),
    client,
    refresh,
    run,
    record: (operation: () => Promise<AppSnapshot>) => run(operation, setSnapshot, true),
    mutate,
    setSnapshot,
    retry: () => setAttempt((a) => a + 1),
  };
}

export type Engine = ReturnType<typeof useEngine>;
