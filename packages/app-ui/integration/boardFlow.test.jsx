import React from "react";
import { afterAll, expect, test } from "bun:test";
import { act, create } from "react-test-renderer";
import { Button } from "@unikit-bridge/ui";
import { Pressable, TextInput } from "@unikit-bridge/ui/primitives";
import { createBunOneClient, disposeBunOneClient } from "@one/core-client/bun";
import { activityState } from "@one/core-client/activity";
import { OneApp } from "../src/OneApp";
import { WidgetComposer } from "../src/surfaces/WidgetComposer";

const client = createBunOneClient();
afterAll(disposeBunOneClient);

async function withBoard(engine, run, platformKind = "desktop") {
  const before = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  let handleBack;
  const subscribeBack = (handler) => {
    handleBack = handler;
    return () => {
      handleBack = undefined;
    };
  };
  const back = () =>
    act(async () => {
      expect(handleBack()).toBe(true);
    });
  const tap = async (name) => {
    const button = [Button, Pressable]
      .flatMap((type) => root.root.findAllByType(type))
      .find(
        ({ props }) =>
          props.accessibilityLabel === name ||
          [props.children]
            .flat()
            .some((child) => child === name || child?.props?.children === name),
      );
    expect(button).toBeDefined();
    expect(button.props.disabled).toBeFalsy();
    await act(async () => {
      await button.props.onPress();
    });
  };
  try {
    await act(async () => {
      root = create(
        <OneApp
          client={engine}
          platformKind={platformKind}
          subscribeBack={subscribeBack}
          defaultDbPath=":memory:"
        />,
      );
    });
    await run(root, tap, back);
  } finally {
    await act(async () => root?.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = before;
  }
}

test("mobile Done submits the composed value once and back closes the open card before leaving", async () => {
  await withBoard(
    client,
    async (root, tap, back) => {
      await tap("메모");
      await tap("보드에 추가");
      await tap("메모 메모 추가");
      const text = () => root.root.findByType(TextInput);
      await act(async () => text().props.onChangeText("초안"));
      await back();
      await tap("메모 메모 추가");
      expect(text().props.value).toBe("초안");
      await tap("취소");
      await tap("메모 메모 추가");
      const field = text();
      expect(field.props.value).toBe("");
      expect(field.props.onKeyDown).toBeUndefined();
      await act(async () => field.props.onChangeText("기"));
      const done = () => field.props.onSubmitEditing({ nativeEvent: { text: "기록" } });
      await act(async () => {
        done();
        done();
      });
      const item = (await client.getSnapshot({})).pinned[0];
      expect(activityState(item).entries.map((e) => e.text)).toEqual(["기록"]);
      await tap("메모 관리");
      await tap("위젯 제거");
      await back();
      expect(JSON.stringify(root.toJSON())).not.toContain("제거하기");
      await back();
      expect(JSON.stringify(root.toJSON())).not.toContain("위젯 제거");
      await tap("메모 항목 편집 (1)");
      await back();
      expect(root.root.findAllByType(TextInput)).toHaveLength(0);
    },
    "mobile",
  );
});

test("leaving a recipe edit retains the fields until explicit cancellation", async () => {
  await withBoard(client, async (root, tap, back) => {
    await tap("메모");
    await tap("직접 수정");
    const title = () =>
      root.root
        .findAllByType(TextInput)
        .find((node) => node.props.accessibilityLabel === "위젯 제목");
    await act(async () => title().props.onChangeText("나의 메모"));
    await back();
    await tap("직접 수정");
    expect(title().props.value).toBe("나의 메모");
    await tap("수정 취소");
    await tap("직접 수정");
    expect(title().props.value).toBe("메모");
  });
});

test("builder forms survive both the top arrow and system back", async () => {
  await withBoard(client, async (root, tap, back) => {
    const name = () =>
      root.root
        .findAllByType(TextInput)
        .find((node) => node.props.accessibilityLabel === "위젯 이름");
    await tap("AI 없이 직접 만들기");
    await act(async () => name().props.onChangeText("아침 운동"));
    await tap("+ 버튼 추가");
    await tap("채팅으로");
    await tap("AI 없이 직접 만들기");
    expect(name().props.value).toBe("아침 운동");
    expect(
      root.root
        .findAllByType(TextInput)
        .some((node) => node.props.accessibilityLabel === "버튼 2 변화량"),
    ).toBe(true);
    await back();
    await tap("여러 지표 묶기");
    await tap("일상 기록 설정");
    await tap("빈 기록으로 시작");
    await tap("여러 지표 묶기");
    await tap("각각 만들기");
    await tap("독서 · 합계");
    await tap("물 마시기 · 합계");
    await tap("최근 30일");
    await back();
    await tap("여러 지표 묶기");
    await tap("미리보기");
    await tap("추가하고 다음");
    expect((await client.getSnapshot({})).pinned[0].artifact.queries[0]).toMatchObject({
      metricKey: "daily.reading.minutes",
      rangeDays: 30,
    });
  });
});

test("group records only the chosen daily metric and a board rename preserves readings and order", async () => {
  await withBoard(
    client,
    async (root, tap, back) => {
      await tap("메모");
      await tap("보드에 추가");
      await tap("새 위젯 만들기");
      const input = root.root.findByType(TextInput);
      await act(async () => input.props.onChangeText("물과 독서 같이 보여줘"));
      await tap("보내기");
      await tap("보드에 추가");
      const titles = () =>
        root.root
          .findAllByType(Pressable)
          .map((b) => b.props.accessibilityLabel)
          .filter((t) => t?.endsWith(" 관리"));
      expect(titles()).toEqual(
        (await client.getSnapshot({})).pinned.map((i) => `${i.artifact.title} 관리`),
      );
      await tap("독서 기록");
      await tap("+15분");
      await tap("+15분");
      const group = async () =>
        (await client.getSnapshot({})).pinned.find((i) => i.artifact.queries.length === 2);
      expect((await group()).hydratedQueries.q2.currentValue).toBe(30);
      await tap("직접 입력");
      const field = () => root.root.findByType(TextInput);
      await act(async () => field().props.onChangeText("123"));
      await tap("물 마시기 기록");
      await tap("직접 입력");
      expect(field().props.value).toBe("");
      await tap("독서 기록");
      await tap("직접 입력");
      expect(field().props.value).toBe("123");
      await act(async () => field().props.onSubmitEditing({ nativeEvent: { text: "21" } }));
      await tap("물 마시기 · 독서 관리");
      await tap("이름 변경");
      const title = root.root.findByType(TextInput);
      await act(async () => title.props.onChangeText("오늘의 기록"));
      await back();
      await tap("물 마시기 · 독서 관리");
      await tap("이름 변경");
      expect(field().props.value).toBe("오늘의 기록");
      await tap("저장");
      const item = await group();
      expect(item.artifact.title).toBe("오늘의 기록");
      expect(item.hydratedQueries.q1.currentValue).toBe(0);
      expect(item.hydratedQueries.q2.currentValue).toBe(21);
      expect((await client.getSnapshot({})).pinned).toHaveLength(2);
    },
    "mobile",
  );
});

test("chat keeps the input mounted and edits the complete group in order before saving", async () => {
  await withBoard(client, async (root, tap) => {
    const input = root.root.findByType(TextInput);
    const send = async (text) => {
      await act(async () => input.props.onChangeText(text));
      await tap("보내기");
      expect(root.root.findByType(TextInput)).toBe(input);
    };
    await send("물 마시기랑 독서, 커피 같이 보여줘");
    await send("독서 빼줘");
    await send("집중도 추가해 줘");
    await send("최근 30일로 바꿔줘");
    await send("제목 이번 달 기록");
    await tap("위젯 편집");
    await tap("뒤로");
    expect((await client.getSnapshot({})).pinned).toHaveLength(0);
    await tap("보드에 추가");
    const { pinned } = await client.getSnapshot({});
    expect(pinned).toHaveLength(1);
    expect(pinned[0].artifact.title).toBe("이번 달 기록");
    expect(pinned[0].artifact.queries.map((q) => [q.metricKey, q.rangeDays])).toEqual([
      ["daily.water.liters", 30],
      ["daily.coffee.cups", 30],
      ["daily.focus.minutes", 30],
    ]);
  });
});

test("separate previews survive a failed save and refresh without duplicating the first widget", async () => {
  let failSave = true;
  let failRefresh = false;
  await withBoard(
    {
      ...client,
      widgetChat: async (args) => {
        if (args.apply && failSave) {
          failSave = false;
          throw new Error("임시 저장 실패");
        }
        return client.widgetChat(args);
      },
      getSnapshot: async (args) => {
        if (failRefresh) {
          failRefresh = false;
          throw new Error("임시 조회 실패");
        }
        return client.getSnapshot(args);
      },
    },
    async (root, tap) => {
      const input = root.root.findByType(TextInput);
      await act(async () =>
        input.props.onChangeText("메모, 장보기 목록, 기타 연습 타이머 따로 만들어줘"),
      );
      await tap("보내기");
      await tap("건너뛰기");
      await tap("추가하고 다음");
      expect((await client.getSnapshot({})).pinned).toHaveLength(0);
      failRefresh = true;
      await tap("추가하고 다음");
      expect((await client.getSnapshot({})).pinned).toHaveLength(1);
      await tap("보드 다시 불러오기");
      await tap("보드에 추가");
      const { pinned } = await client.getSnapshot({});
      expect(pinned.map((item) => item.artifact.title).sort()).toEqual(["기타 연습", "장보기"]);
    },
  );
});

test("the manual picker can also create independent widgets in selection order", async () => {
  await withBoard(client, async (root, tap) => {
    await tap("여러 지표 묶기");
    await tap("일상 기록 설정");
    await tap("빈 기록으로 시작");
    await tap("여러 지표 묶기");
    await tap("각각 만들기");
    await tap("독서 · 합계");
    await tap("물 마시기 · 합계");
    await tap("최근 30일");
    await tap("미리보기");
    await tap("추가하고 다음");
    const { pinned } = await client.getSnapshot({});
    expect(pinned[0].artifact.queries).toMatchObject([
      { metricKey: "daily.reading.minutes", rangeDays: 30 },
    ]);
    await tap("초안 버리기");
    await tap("버리기");
    expect((await client.getSnapshot({})).pinned).toHaveLength(1);
  });
});

test("discarding a local preview restores the user's previous AI choice", async () => {
  await withBoard(
    {
      ...client,
      getCompilerState: async () => ({
        ready: true,
        settings: { mode: "managed", autoGrow: false },
      }),
    },
    async (root, tap) => {
      await tap("메모");
      await tap("대화로 수정");
      expect(JSON.stringify(root.toJSON())).toContain("기기 모드");
      await tap("뒤로");
      await tap("초안 버리기");
      await tap("버리기");
      await tap("One 베타 AI");
      await tap("AI 없이 기기에서 만들기");
      await tap("타이머");
      await tap("초안 버리기");
      await tap("버리기");
      await tap("기기 모드");
      expect((await client.getSnapshot({})).pinned).toHaveLength(0);
    },
  );
});

test("a source detour preserves the builder; a local list previews, saves and accepts one Enter per record", async () => {
  const list = async () => activityState((await client.getSnapshot({})).pinned[0]);
  await withBoard(client, async (root, tap) => {
    const composer = root.root.findByType(WidgetComposer);
    await tap("여러 지표 묶기");
    await tap("일상 기록 설정");
    expect(composer.props.active).toBe(false);
    await tap("빈 기록으로 시작");
    await tap("여러 지표 묶기");
    expect(composer.props.active).toBe(true);
    await tap("독서 · 합계");
    await tap("물 마시기 · 합계");
    await tap("미리보기");
    await tap("초안 버리기");
    await tap("버리기");
    await tap("할 일 목록");
    expect((await client.getSnapshot({})).pinned).toHaveLength(0);
    await tap("보드에 추가");
    expect((await list()).entries).toHaveLength(0);
    await tap("할 일 목록 항목 추가");
    const field = root.root.findByType(TextInput);
    expect(field.props.autoFocus).toBe(true);
    await act(async () => field.props.onChangeText("우유"));
    const enter = (extra = {}) =>
      field.props.onKeyDown({ key: "Enter", preventDefault() {}, ...extra });
    await act(async () => {
      enter({ nativeEvent: { isComposing: true } });
      enter({ nativeEvent: { keyCode: 229 } });
      enter({ repeat: true });
    });
    expect((await list()).entries).toHaveLength(0);
    await act(async () => enter());
    expect((await list()).entries.map((entry) => entry.text)).toEqual(["우유"]);
    await tap("할 일 목록 항목 편집 (1)");
    await tap("우유 수정");
    expect(root.root.findByType(TextInput).props.value).toBe("우유");
  });
});
