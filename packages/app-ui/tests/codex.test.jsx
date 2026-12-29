import React from "react";
import { expect, test } from "bun:test";
import { create, act } from "react-test-renderer";
import { Button, UnikitThemeProvider } from "@unikit-bridge/ui";
import { TextInput } from "@unikit-bridge/ui/primitives";
import { CodexProvider } from "../src/surfaces/CodexConnection";
import { GrowthLab } from "../src/surfaces/GrowthLab";
import { WidgetComposer } from "../src/surfaces/WidgetComposer";

test("Codex approval isolates local turns and blocks further sends after expiration", async () => {
  const before = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  let state = "off";
  let browser = "";
  let model = "gpt-6-luna";
  let unavailable = false;
  const requests = [];
  const firstAnswer = Promise.withResolvers();
  const bridge = {
    status: async () => ({ state, model }),
    models: async () => {
      if (unavailable) throw Error("private-value");
      return ["gpt-6-luna", "gpt-6.3-astra"];
    },
    selectModel: async (id) => {
      model = id;
    },
    begin: async () => ({ id: "mock", code: "MOCK-TEST", interval: 1000 }),
    poll: async () => {
      state = "ready";
      return true;
    },
    cancel: async () => {},
    disconnect: async () => {
      state = "off";
    },
    generate: async (prompt) => {
      requests.push(prompt);
      if (requests.length === 2) {
        throw Object.assign(Error("private-value"), { code: "codex_http_400" });
      }
      if (requests.length === 3) {
        state = "expired";
        throw Error("expired");
      }
      return firstAnswer.promise;
    },
  };
  const compiler = {
    running: "idle",
    state: {
      ready: false,
      settings: {
        mode: "local",
        baseUrl: "",
        model: "",
        apiKey: "",
        autoGrow: false,
        updatedAt: "",
      },
    },
  };
  const engine = { client: {}, busy: false, snapshot: { sources: [], pinned: [] } };
  const button = (label) =>
    root.root
      .findAllByType(Button)
      .find(
        (b) => [b.props.children].flat().includes(label) || b.props.accessibilityLabel === label,
      );
  async function tap(name) {
    const b = button(name);
    expect(b).toBeDefined();
    expect(b.props.disabled).toBeFalsy();
    await act(async () => {
      await b.props.onPress();
    });
  }
  const input = () =>
    root.root
      .findAllByType(TextInput)
      .find((node) => node.props.accessibilityLabel === "위젯 및 설정 요청");
  async function send(text) {
    await act(async () => input().props.onChangeText(text));
    await tap("보내기");
  }
  function Screens() {
    const [page, open] = React.useState();
    return (
      <>
        <WidgetComposer
          isDesktop
          active={!page}
          engine={engine}
          compiler={compiler}
          go={(tab, id) => {
            expect(tab).toBe("lab");
            open(id);
          }}
        />
        {page && (
          <GrowthLab
            page={page}
            snapshot={{ ...engine.snapshot, credentials: {}, sourceSettings: [], policies: [] }}
            engine={engine}
            compiler={compiler}
            open={open}
          />
        )}
      </>
    );
  }
  try {
    await act(async () => {
      root = create(
        <UnikitThemeProvider>
          <CodexProvider
            bridge={bridge}
            open={async (url) => {
              browser = url;
            }}
          >
            <Screens />
          </CodexProvider>
        </UnikitThemeProvider>,
      );
    });
    await tap("문장 예시 보기");
    await tap("기타 연습 타이머");
    expect(input().props.value).toBe("기타 연습 타이머");
    expect(requests).toHaveLength(0);
    await send("private-offline-test");
    expect(button("ChatGPT로 로그인")).toBeUndefined();
    await tap("AI 연결");
    await tap("ChatGPT 설정");
    await tap("ChatGPT로 로그인");
    await tap("OpenAI에서 승인");
    expect(browser).toBe("https://auth.openai.com/codex/device");
    await act(async () => {
      await Bun.sleep(1050);
    });
    expect(state).toBe("ready");
    await act(async () => root.root.findByType(GrowthLab).props.open(undefined));
    await act(async () => input().props.onChangeText("codex-test"));
    await tap("모델 변경: gpt-6-luna");
    expect(button("gpt-6-luna · 선택됨").props.disabled).toBe(true);
    await tap("gpt-6.3-astra");
    expect(model).toBe("gpt-6.3-astra");
    expect(input().props.value).toBe("codex-test");
    expect(button("모델 변경: gpt-6.3-astra")).toBeDefined();
    unavailable = true;
    await tap("모델 변경: gpt-6.3-astra");
    expect(JSON.stringify(root.toJSON())).toContain("기존 모델을 유지");
    expect(JSON.stringify(root.toJSON())).not.toContain("private-value");
    await tap("닫기");
    expect(button("모델 변경: gpt-6.3-astra")).toBeDefined();
    const enter = (options = {}) =>
      input().props.onKeyDown({ key: "Enter", preventDefault() {}, ...options });
    await act(async () => {
      enter({ nativeEvent: { isComposing: true } });
      enter({ shiftKey: true });
      enter({ repeat: true });
    });
    expect(requests).toHaveLength(0);
    await act(async () => {
      enter();
      enter();
    });
    expect(requests).toHaveLength(1);
    expect(requests[0]).toContain("codex-test");
    expect(requests[0]).not.toContain("private-offline-test");
    expect(input().props.value).toBe("");
    expect(JSON.stringify(root.toJSON())).toContain("codex-test");
    expect(button("보내기").props.disabled).toBe(true);
    await act(async () => input().props.onChangeText("second"));
    await act(async () => firstAnswer.resolve(JSON.stringify({ question: "기준은?" })));
    expect(input().props.value).toBe("second");
    expect(JSON.stringify(root.toJSON()).match(/codex-test/g)).toHaveLength(1);
    await tap("보내기");
    expect(requests).toHaveLength(2);
    expect(JSON.stringify(root.toJSON())).toContain("HTTP 400");
    expect(JSON.stringify(root.toJSON())).not.toContain("private-value");
    expect(button("ChatGPT 연결 확인")).toBeUndefined();
    expect(input().props.value).toBe("second");
    await tap("보내기");
    expect(requests).toHaveLength(3);
    expect(requests[2]).toBe(requests[1]);
    expect(JSON.stringify(root.toJSON())).toContain("로그인 상태와 이용 권한");
    expect(button("보내기").props.disabled).toBe(true);
    await tap("ChatGPT 연결 확인");
    expect(button("ChatGPT로 로그인")).toBeDefined();
    await tap("Codex 사용 중지");
    expect(state).toBe("off");
  } finally {
    await act(async () => root?.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = before;
  }
});
