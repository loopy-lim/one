import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { activityState, executeActivity } from "@one/core-client/activity";
import {
  defaultTool,
  toolDesign,
  toolOf,
  toolKinds,
  progressMarks,
} from "@one/core-client/toolDesign";
import { homeCard } from "@one/core-client/homeWidget";
import { localReply, recipeOf } from "../src/surfaces/widgetChat";

test("desk tools keep a single record across trials, redesign, undo and restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "one-tools-"));
  const client = createBunOneClient();
  const store = { dbPath: join(dir, "desk.sqlite") };
  try {
    await client.initStore(store);
    const recipe = JSON.parse(
      localReply([], undefined, "목도리 뜨기 목표 32단, +1단 버튼").recipeJson!,
    );
    const first = defaultTool("counter");
    const request = {
      parentId: null,
      recipeJson: JSON.stringify({ ...recipe, canvas: toolDesign(first) }),
    };
    const saved = await client.widgetChat({ ...request, apply: true });
    expect(toolOf(saved)).toEqual(first);
    const id = saved.artifact.id;
    const updated = await executeActivity(client, id, { op: "press", index: 0 });
    const current = updated.pinned.find((x) => x.artifact.id === id)!;
    const canvas = toolDesign({ kind: "ticket", color: 2 });
    const edit = { parentId: id, recipeJson: JSON.stringify({ ...recipeOf(current), canvas }) };
    const trial = await client.trialActivity({
      ...edit,
      requestsJson: JSON.stringify([[{ op: "press", index: 0 }, Date.now()]]),
    });
    expect(activityState(trial)?.value).toBe(2);
    const changed = await client.widgetChat({ ...edit, apply: true });
    const reopened = await client.initStore(store);
    const item = reopened.pinned.find((x) => x.artifact.id === changed.artifact.id)!;
    expect(toolOf(item)).toEqual({ kind: "ticket", color: 2 });
    expect(activityState(item)?.value).toBe(1);
    const mirror = reopened.osWidgets.find(
      (w) => w.artifact.queries[0]?.metricKey === item.artifact.queries[0]?.metricKey,
    )!;
    const layers = homeCard(mirror)?.canvas?.layers ?? [];
    expect(layers.some((l) => l.kind === "text" && l.text?.includes("32단"))).toBe(true);
    expect(progressMarks("ticket", 2, 32)).toEqual([0.5, 0, 0, 0, 0, 0, 0, 0]);
    expect(progressMarks("counter", -1, 3)).toEqual([0, 0, 0]);
    expect(progressMarks("counter", 1.5, 3)).toEqual([1, 0.5, 0]);
    expect(progressMarks("counter", 9, 3)).toEqual([1, 1, 1]);
    expect(progressMarks("counter", 1)).toEqual([]);
    expect(progressMarks("ticket", 1, 32).filter(Boolean)).toHaveLength(1);
    expect(progressMarks("ticket", 31, 32).every((n) => n === 1)).toBe(false);
    expect(progressMarks("ticket", 32, 32).every((n) => n === 1)).toBe(true);
    expect(item.artifact.queries[0]?.metricKey).toBe(current.artifact.queries[0]?.metricKey);
    const undone = await executeActivity(client, item.artifact.id, { op: "undo" });
    expect(
      activityState(undone.pinned.find((x) => x.artifact.id === item.artifact.id)!)?.value,
    ).toBe(0);
    canvas.layers[0]!.x++;
    expect(
      toolOf({
        ...item,
        artifact: {
          ...item.artifact,
          view: {
            ...item.artifact.view,
            props: { ...item.artifact.view.props, canvas: JSON.stringify(canvas) },
          },
        },
      }),
    ).toBeUndefined();
    const list = JSON.parse(localReply([], undefined, "장보기 할 일 목록").recipeJson!);
    expect(toolKinds(list.activity)).toEqual(["note"]);
    const note = await client.widgetChat({
      parentId: null,
      apply: true,
      recipeJson: JSON.stringify({ ...list, canvas: toolDesign(defaultTool("note")) }),
    });
    expect(toolOf(note)).toEqual(defaultTool("note"));
    recipe.activity.actions = [
      { op: "input", label: "직접 입력" },
      { op: "add", label: "한 단", value: 1 },
    ];
    const reordered = await client.widgetChat({
      ...request,
      recipeJson: JSON.stringify({ ...recipe, canvas: toolDesign(defaultTool("ticket")) }),
      apply: true,
    });
    const home = (await client.initStore(store)).osWidgets.find(
      (w) => w.artifact.queries[0]?.metricKey === reordered.artifact.queries[0]?.metricKey,
    )!;
    expect(homeCard(home)?.quick).toContain("한 단");
  } finally {
    await disposeBunOneClient();
    rmSync(dir, { recursive: true, force: true });
  }
});
