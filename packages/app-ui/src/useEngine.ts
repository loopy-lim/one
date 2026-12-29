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

  useEffect(() => {
    if (!error) return;
    const id = toast.error("요청을 완료하지 못했습니다.", { description: error });
    return () => toast.dismiss(id);
  }, [error]);

  async function run<T>(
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
      if (pending) await pending;
      if (current !== generation.current) return;
      const value = await operation();
      result = value;
      if (generation.current === current) accept(value);
    } catch (cause) {
      if (generation.current === current) {
        setError(cause instanceof Error ? cause.message : String(cause));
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

  useEffect(() => {
    tail.current = undefined;
    setSnapshot(undefined);
    void run(() => client.initStore({ dbPath }), setSnapshot);
    return () => {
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
    void run(() => client.getSnapshot({}), setSnapshot);
  }, [client, snapshot, busy, day]);

  const rolling = snapshot?.pinned.some((item) => !!activityOf(item)?.hours);
  useEffect(() => {
    if (!rolling) return;
    const timer = setInterval(() => {
      void run(() => client.getSnapshot({}), setSnapshot);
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
    run,
    record: (operation: () => Promise<AppSnapshot>) => run(operation, setSnapshot, true),
    mutate,
    setSnapshot,
    retry: () => setAttempt((a) => a + 1),
  };
}

export type Engine = ReturnType<typeof useEngine>;
