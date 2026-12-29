import React from "react";
import { mkdtempSync, mkdirSync, rmSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, mock, spyOn, test } from "bun:test";
import { act, create } from "react-test-renderer";
import { Alert, Button, toast } from "@unikit-bridge/ui";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { quickLog, refreshHomeWidget } from "@one/core-client/homeWidget";
import { OneApp } from "../src/OneApp";

test("resume cannot unlock a failed store; retry must open persistent storage", async () => {
  const before = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const dir = mkdtempSync(join(tmpdir(), "one-recovery-"));
  const dbPath = join(dir, "private.sqlite");
  mkdirSync(dbPath);
  const client = createBunOneClient();
  const errors = spyOn(toast, "error");
  const opening = Promise.withResolvers();
  let resume;
  let root;
  let reads = 0;
  let attempts = 0;
  const engine = {
    ...client,
    async initStore(input) {
      attempts++;
      if (attempts === 1) await opening.promise;
      if (attempts === 2) return client.getSnapshot({});
      return client.initStore(input);
    },
    getSnapshot(input) {
      reads++;
      return client.getSnapshot(input);
    },
  };
  const homeWidget = {
    onResume(listener) {
      resume = listener;
      return () => {
        resume = undefined;
      };
    },
    selected: async () => [],
  };
  const retry = () => root.root.findAllByType(Button).find((b) => b.props.children === "다시 열기");
  try {
    await client.initStore({ dbPath: ":memory:" });
    await act(async () => {
      root = create(
        <OneApp
          client={engine}
          platformKind="mobile"
          defaultDbPath={dbPath}
          homeWidget={homeWidget}
        />,
      );
    });
    await act(async () => {
      resume();
      opening.resolve();
    });
    await act(async () => resume());
    expect(reads).toBe(0);
    expect(errors).not.toHaveBeenCalled();
    expect(root.root.findAllByType(Alert)).toHaveLength(1);
    const rendered = JSON.stringify(root.toJSON());
    expect(rendered).toContain("저장소를 열지 못했습니다");
    expect(rendered).not.toContain("private.sqlite");
    expect(rendered).not.toContain("닫기");
    await act(async () => retry().props.onPress());
    await act(async () => resume());
    expect(reads).toBe(0);
    rmdirSync(dbPath);
    await act(async () => retry().props.onPress());
    expect(retry()).toBeUndefined();
    expect((await client.getSnapshot({})).dbPath).toBe(dbPath);
    const saved = await client.widgetChat({
      recipeJson: JSON.stringify({
        metric: "$new",
        title: "복구 후 저장",
        activity: { name: "독서", unit: "분", actions: [{ label: "10분", op: "add", value: 10 }] },
        aggregation: "latest",
        days: 7,
        chart: "ring",
        goal: 30,
      }),
      apply: true,
      parentId: null,
    });
    await act(async () => resume());
    expect(reads).toBe(1);
    await client.initStore({ dbPath: ":memory:" });
    const reopened = await client.initStore({ dbPath });
    expect(reopened.pinned.map((item) => item.artifact.id)).toContain(saved.artifact.id);
  } finally {
    await act(async () => root?.unmount());
    errors.mockRestore();
    globalThis.IS_REACT_ACT_ENVIRONMENT = before;
    await disposeBunOneClient();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Android foreground and home widget opens use the same native path or fail closed", async () => {
  const dbPath = "/data/user/0/kr.ll3.one/files/one_personal_os.sqlite";
  const paths = [];
  const memory = { dbPath: ":memory:", sourceSettings: [] };
  mock.module("../../core-client/generated/react-native", () => ({
    unikit: { ready: async () => {} },
    getSnapshot: async () => memory,
    getCompilerState: async () => ({ settings: {} }),
    initStore: async (input) => {
      paths.push(input.dbPath);
      return paths.length === 1 ? { ...memory, dbPath: input.dbPath } : memory;
    },
  }));
  const { createReactNativeOneClient } = await import("@one/core-client/react-native");
  const client = createReactNativeOneClient({ dbPath }, "android");
  const home = { selected: async () => ["widget"] };
  expect((await client.initStore({ dbPath: "" })).dbPath).toBe(dbPath);
  await expect(quickLog(client, "widget", 0, home)).rejects.toThrow("저장소");
  await expect(refreshHomeWidget(client, home)).rejects.toThrow("저장소");
  const unavailable = createReactNativeOneClient({}, "android");
  await expect(unavailable.initStore({ dbPath: "" })).rejects.toThrow("storage unavailable");
  expect(paths).toEqual([dbPath, dbPath, dbPath]);
});
