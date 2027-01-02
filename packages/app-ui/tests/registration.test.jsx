import React from "react";
import { expect, test } from "bun:test";
import { act, create } from "react-test-renderer";
import { Button, UnikitThemeProvider } from "@unikit-bridge/ui";
import { TextInput } from "@unikit-bridge/ui/primitives";
import { RegistrationClipboard, RegistrationCode } from "../src/primitives/RegistrationCode";
import { SourceRow } from "../src/surfaces/SourceConnect";
import { githubPublicFallback, githubSyncUnauthorized } from "@one/core-client/github";
import { syncGithub } from "@one/core-client/sources";

async function mounted(children, copy, run) {
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  let root;
  try {
    await act(async () => {
      root = create(
        <UnikitThemeProvider>
          <RegistrationClipboard.Provider value={copy}>{children}</RegistrationClipboard.Provider>
        </UnikitThemeProvider>,
      );
    });
    const button = (label) =>
      root.root
        .findAllByType(Button)
        .find(({ props }) => props.children === label || props.accessibilityLabel === label);
    const tap = (label) =>
      act(async () => {
        await button(label).props.onPress();
      });
    await run({ button, tap, root });
  } finally {
    await act(async () => root?.unmount());
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}

test("only a tap copies the displayed code and the browser waits for the clipboard", async () => {
  const events = [];
  const copy = async (code) => {
    await Promise.resolve();
    events.push(code);
  };
  await mounted(
    <RegistrationCode code="TEST-1234" open={async () => events.push("open")} />,
    copy,
    async ({ tap }) => {
      expect(events).toEqual([]);
      await tap("코드 복사");
      expect(events).toEqual(["TEST-1234"]);
      await tap("코드 복사 후 열기");
      expect(events).toEqual(["TEST-1234", "TEST-1234", "open"]);
    },
  );
});

test("a failed copy leaves the code visible and lets the user open without pasting", async () => {
  let opens = 0;
  await mounted(
    <RegistrationCode code="TEST-1234" open={async () => opens++} />,
    async () => {
      throw Error("denied");
    },
    async ({ tap, root }) => {
      await tap("코드 복사 후 열기");
      expect(opens).toBe(0);
      expect(JSON.stringify(root.toJSON())).toContain("TEST-1234");
      await tap("승인 페이지 열기");
      expect(opens).toBe(1);
    },
  );
});

test("a saved failure offers retry rather than claiming a connection with no activity", async () => {
  const settings = {
    source: "github",
    account: "example",
    realData: true,
    token: "",
    repos: ["demo"],
    lastSyncAt: "2026-12-08T07:00:00Z",
    lastSyncDetail: "읽기 권한을 확인하세요(403).",
    lastSyncOutcome: "failed",
  };
  const sources = [{ source: "github", connected: true, sampleCount: 0, sampleDays: 0 }];
  const calls = [];
  await mounted(
    <SourceRow
      sourceKey="github"
      title="GitHub"
      snapshot={{ sources, sourceSettings: [settings] }}
      actions={{ sync: (id) => calls.push(id) }}
    />,
    undefined,
    async ({ tap, root }) => {
      const content = JSON.stringify(root.toJSON());
      expect(content).toContain("동기화 실패");
      expect(content).toContain("마지막 시도");
      expect(content).not.toContain("최근 활동 없음");
      await tap("다시 시도");
      expect(calls).toEqual(["github"]);
    },
  );
});

test("public recovery shows the activity totals and re-login without claiming failure", async () => {
  const settings = {
    source: "github",
    account: "example",
    realData: true,
    token: "one:sealed:v1:mock",
    repos: [],
    lastSyncAt: "2026-12-08T07:00:00Z",
    lastSyncOutcome: "accepted",
    lastSyncDetail: `${githubPublicFallback} 30일 · 커밋 3건 · 병합 PR 1건\n${githubSyncUnauthorized}`,
  };
  await mounted(
    <SourceRow
      sourceKey="github"
      title="GitHub"
      githubClientId="test"
      snapshot={{ sources: [], sourceSettings: [settings] }}
      actions={{}}
    />,
    undefined,
    async ({ button, root }) => {
      const content = JSON.stringify(root.toJSON());
      expect(content).toContain("공개 조회");
      expect(content).toContain("커밋 3건 · 병합 PR 1건");
      expect(content).not.toContain("동기화 실패");
      expect(button("GitHub 다시 로그인")).toBeDefined();
    },
  );
});

test("a verified account keeps the repository permission diagnosis after public recovery", async () => {
  const settings = {
    source: "github",
    account: "example",
    realData: true,
    token: "ghp_fixture",
    repos: [],
    syncDays: 30,
  };
  const result = await syncGithub(
    {
      async connectSource() {},
      async ingestSamples() {},
      async recordSourceSync({ outcome, detail }) {
        return {
          sources: [],
          sourceSettings: [{ ...settings, lastSyncOutcome: outcome, lastSyncDetail: detail }],
        };
      },
    },
    settings,
    {
      verifyOnUnauthorized: true,
      async fetch(input, init) {
        const path = new URL(input).pathname;
        if (path === "/user") return Response.json({ login: "example" });
        if (path.endsWith("/repos"))
          return Response.json([{ name: "demo", owner: { login: "example" } }]);
        if (path.endsWith("/commits") && new Headers(init.headers).has("authorization"))
          return Response.json({}, { status: 401 });
        return Response.json([]);
      },
    },
  );
  expect(result.outcome).toBe("accepted");
  await mounted(
    <SourceRow
      sourceKey="github"
      title="GitHub"
      githubClientId="test"
      snapshot={result.snapshot}
      actions={{}}
    />,
    undefined,
    async ({ button, root }) => {
      const content = JSON.stringify(root.toJSON());
      expect(content).toContain("공개 조회");
      expect(content).toContain("계정 인증은 정상");
      expect(content).toContain("읽기 권한");
      expect(content).not.toContain("토큰을 교체");
      expect(button("GitHub 다시 로그인")).toBeUndefined();
    },
  );
});

test("an old GitHub 401 offers re-login and a pasted approval code cannot replace the stored credential", async () => {
  const settings = {
    source: "github",
    account: "example",
    repos: [],
    realData: true,
    token: "one:sealed:v1:mock",
    lastSyncDetail: "GitHub 토큰이 유효하지 않습니다",
  };
  const snapshot = { sources: [], sourceSettings: [settings], credentials: {} };
  await mounted(
    <SourceRow
      sourceKey="github"
      title="GitHub"
      snapshot={snapshot}
      githubClientId="test"
      actions={{}}
    />,
    undefined,
    async ({ tap, button, root }) => {
      expect(button("GitHub 다시 로그인")).toBeDefined();
      await tap("설정");
      const input = root.root
        .findAllByType(TextInput)
        .find(({ props }) => props.accessibilityLabel === "GitHub 토큰 (선택)");
      expect(input.props.value).toBe("");
      await act(async () => input.props.onChangeText("TEST-1234"));
      expect(button("GitHub 실제 연결 저장").props.disabled).toBe(true);
      await act(async () => input.props.onChangeText("ghp_test"));
      expect(button("GitHub 실제 연결 저장").props.disabled).toBe(false);
    },
  );
});
