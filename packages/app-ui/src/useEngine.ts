import { useEffect, useRef, useState } from "react";
import { toast } from "@unikit-bridge/ui";
import type { AppSnapshot, OneEngineClient } from "@one/core-client/contract";

export function useEngine(client: OneEngineClient, dbPath: string) {
  const [snapshot, setSnapshot] = useState<AppSnapshot>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const locked = useRef(true);
  const generation = useRef(0);

  async function run<T>(operation: () => Promise<T>, accept: (value: T) => void): Promise<T | undefined> {
    if (locked.current) return undefined;
    const current = generation.current;
    locked.current = true;
    setBusy(true);
    setError(undefined);
    let result: T | undefined;
    try {
      const value = await operation();
      result = value;
      if (generation.current === current) accept(value);
    } catch (cause) {
      if (generation.current === current) {
        const message = cause instanceof Error ? cause.message : String(cause);
        setError(message);
        toast.error("요청을 완료하지 못했습니다.", { description: message });
      }
    } finally {
      if (generation.current === current) {
        locked.current = false;
        setBusy(false);
      }
    }
    return result;
  }

  useEffect(() => {
    locked.current = false;
    setSnapshot(undefined);
    void run(() => client.initStore({ dbPath }), setSnapshot);
    return () => {
      generation.current++;
    };
  }, [client, dbPath, attempt]);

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
    client,
    run,
    mutate,
    setSnapshot,
    retry: () => setAttempt((a) => a + 1),
  };
}

export type Engine = ReturnType<typeof useEngine>;
