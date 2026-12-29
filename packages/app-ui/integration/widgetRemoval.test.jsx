import React from "react";
import { afterAll, expect, test } from "bun:test";
import { act, create } from "react-test-renderer";
import { UnikitThemeProvider } from "@unikit-bridge/ui";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { publishHomeWidget } from "@one/core-client/homeWidget";
import { Button } from "../src/primitives/Controls";
import { Pinned, Widgets } from "../src/surfaces/Artifacts";

const client = createBunOneClient();
afterAll(disposeBunOneClient);

test("removing a revised widget archives only its active card, not its data or sibling", async () => {
  const before = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    await client.initStore({ dbPath: ":memory:" });
    await client.connectSource({ source: "github", seedDays: 7 });
    const save = (title, parentId = null) =>
      client.widgetChat({
        parentId,
        apply: true,
        recipeJson: JSON.stringify({
          title,
          metric: "github.commits.daily",
          aggregation: "sum",
          days: 7,
          chart: "stat",
        }),
      });
    const first = await save("커밋");
    const sibling = await save("나의 커밋");
    const edited = await save("이번 주 커밋", first.artifact.id);
    const selected = [first.artifact.id, sibling.artifact.id];
    const updates = new Map();
    const home = {
      selected: async () => selected,
      publish: async (id, json) => updates.set(id, json),
      select: async (id, json) => {
        expect(json).toBe("");
        selected.splice(selected.indexOf(id), 1);
        return "표시 중지";
      },
    };
    const engine = {
      client,
      busy: false,
      snapshot: await client.getSnapshot({}),
      mutate: async (operation) => {
        engine.snapshot = await operation();
        await publishHomeWidget(home, engine.snapshot);
      },
    };
    const render = async (content) => {
      await act(async () => {
        const view = <UnikitThemeProvider>{content}</UnikitThemeProvider>;
        if (root) root.update(view);
        else root = create(view);
      });
    };
    const tap = async (name) => {
      const button = root.root
        .findAllByType(Button)
        .find(
          ({ props }) =>
            props.accessibilityLabel === name ||
            props.children === name ||
            props.children?.props?.children === name,
        );
      expect(button).toBeDefined();
      expect(button.props.disabled).toBeFalsy();
      await act(async () => {
        await button.props.onPress();
      });
    };
    await render(<Pinned engine={engine} snapshot={engine.snapshot} go={() => {}} />);
    await tap("이번 주 커밋 관리");
    await tap("위젯 제거");
    await tap("취소");
    expect((await client.getSnapshot({})).pinned).toHaveLength(2);
    await render(
      <Widgets
        engine={engine}
        snapshot={engine.snapshot}
        homeWidget={home}
        openPinned={() => {}}
      />,
    );
    await tap("나의 커밋 위젯 관리");
    await tap("홈 표시 끄기");
    expect(selected).toEqual([first.artifact.id]);
    expect((await client.getSnapshot({})).pinned).toHaveLength(2);
    await tap("이번 주 커밋 위젯 관리");
    await tap("위젯 제거");
    await tap("제거하기");
    expect(updates.get(first.artifact.id)).toBe("");
    const next = await client.getSnapshot({});
    expect(next.pinned.map((item) => item.artifact.id)).toEqual([sibling.artifact.id]);
    expect(next.pinned[0].hydratedQueries.q1).toEqual(edited.hydratedQueries.q1);
    expect(next.osWidgets.map((item) => item.artifact.id)).toEqual([sibling.artifact.id]);
    expect(next.policies).toEqual([]);
  } finally {
    await act(async () => root?.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = before;
  }
});
