import { expect, test } from "bun:test";
import { creationError } from "../src/surfaces/creationError";
import { manualRecipe } from "../src/surfaces/manualRecipe";
import { localReply } from "../src/surfaces/widgetChat";

test("creation failures suggest recovery without echoing remote details", () => {
  for (const [message, hint] of [
    ["모델 서버 오류 HTTP 429", "한도"],
    ["모델 서버 오류 HTTP 401", "로그인"],
    ["요청 시간을 초과했습니다", "다시 보내"],
    ["Network request failed", "인터넷"],
    ["모델 응답에 JSON 객체가 없습니다", "한 문장"],
    ["unknown exception", "미리보기"],
  ] as const) {
    const result = creationError(new Error(`${message}: private-value`));
    expect(result).toContain(hint);
    expect(result).not.toContain("private-value");
  }
  expect(creationError(Error("invalid JSON"), true)).toContain("복사");
});

test("Codex HTTP failures retain their status without exposing details or suggesting a new login", () => {
  for (const status of [400, 403, 404, 422, 500, 503]) {
    const failure = Object.assign(new Error("계정의 Codex 이용 권한을 확인하세요. private-value"), {
      code: `codex_http_${status}`,
    });
    const message = creationError(failure);
    expect(message).toContain(`HTTP ${status}`);
    expect(message).not.toMatch(/로그인|private-value/);
  }
  expect(creationError(Error("Codex 인증이 만료되었습니다. 다시 로그인하세요."))).toContain(
    "로그인",
  );
  expect(creationError(Error("Codex 요청 한도에 도달했습니다."))).toContain("한도");
});

test("manual errors identify the field and the chat hint works locally", () => {
  expect(() => manualRecipe("운동", "number", "회", "0", [])).toThrow("비워 두세요");
  expect(() =>
    manualRecipe("운동", "number", "회", "30", [
      { label: "", amount: "5" },
      { label: "", amount: "0" },
    ]),
  ).toThrow("2번째 버튼");
  const recipe = localReply([], undefined, "스쿼트 목표 30회, +5회 버튼");
  expect(JSON.parse(recipe.recipeJson!)).toMatchObject({ title: "스쿼트", goal: 30 });
});
