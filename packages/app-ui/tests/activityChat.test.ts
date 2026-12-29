import { expect, test } from "bun:test";
import { recordRequest } from "../src/surfaces/activityChat";

test("local activities use the requested subject and only the relevant controls", () => {
  for (const [request, name, kind, ops] of [
    ["장보기 할 일 목록", "장보기", "list", ["append"]],
    ["독서 메모", "독서", "text", ["append"]],
    ["배송 날짜 기록", "배송", "date", ["append"]],
    ["퇴근 완료 체크 버튼", "퇴근", "status", ["finish", "clear"]],
    ["기타 연습 타이머 시작 정지 버튼", "기타 연습", "timer", ["start", "stop"]],
  ] as const) {
    const activity = recordRequest(request)!.activity;
    expect(activity).toMatchObject({ name, kind });
    expect(activity.actions.map((a) => a.op)).toEqual([...ops]);
    if (kind === "timer") expect(activity.unit).toBe("분");
    expect(recordRequest("버튼을 위로", activity)?.activity).toEqual({
      ...activity,
      position: "top",
    });
    expect(recordRequest("+2 버튼 추가", activity)).toBeUndefined();
  }
});

test("Korean decrement verbs subtract unsigned amounts", () => {
  for (const request of ["재고를 1개씩 줄이는 버튼 만들어줘", "재고 1개씩 빼는 버튼"]) {
    expect(recordRequest(request)?.activity).toEqual({
      name: "재고",
      unit: "개",
      actions: [
        { label: "-1개", op: "add", value: -1 },
        { label: "직접 입력", op: "input" },
      ],
    });
  }
});

test("thresholds, goals and window sizes are not button amounts", () => {
  const { activity } = recordRequest("포장 2개씩 추가, 20개 이상이면 알림")!;
  expect(activity).toEqual({
    name: "포장",
    unit: "개",
    notifyAt: 20,
    actions: [
      { label: "+2개", op: "add", value: 2 },
      { label: "직접 입력", op: "input" },
    ],
  });
  expect(
    recordRequest("최근 4시간 목표 30개, 25개 이상이면 알림, 버튼을 아래로", activity),
  ).toEqual({
    activity: { ...activity, hours: 4, notifyAt: 25, position: "bottom" },
    goal: 30,
  });
  expect(recordRequest("20분 이상이면 알림", activity)).toBeUndefined();
  expect(recordRequest("최근 169시간", activity)).toBeUndefined();
});

test("named edits leave other buttons, labels, settings and the original intact", () => {
  const initial = recordRequest(
    '최근 3시간 유약 배합 목표 100g, "스푼 2" +12.5g, "덜기" -3g 버튼을 위로, 80g 이상이면 알림',
  )!;
  expect(initial.goal).toBe(100);
  const original = { ...initial.activity, kind: "number" as const };
  expect(original).toMatchObject({
    name: "유약 배합",
    hours: 3,
    position: "top",
    notifyAt: 80,
    unit: "g",
  });
  const updated = recordRequest("스푼 2 버튼만 +15g으로 바꿔줘", original)!.activity;
  expect(updated).toEqual({
    ...original,
    actions: [
      { label: "스푼 2", op: "add", value: 15 },
      { label: "덜기", op: "add", value: -3 },
      { label: "직접 입력", op: "input" },
    ],
  });
  expect(original.actions[0]).toMatchObject({ value: 12.5 });
  expect(recordRequest("덜기 버튼 삭제", updated)?.activity).toEqual({
    ...updated,
    actions: [updated.actions[0], updated.actions[2]],
  });
  expect(recordRequest("목표를 80으로 바꿔줘", updated)).toEqual({ activity: updated, goal: 80 });
});

test("numeric defaults, reset, set and manual input remain composable", () => {
  const activity = recordRequest('반죽 "완료" +15g, "기준" 30g으로 설정, 초기화 버튼')!.activity;
  expect(activity.actions).toEqual([
    { label: "완료", op: "add", value: 15 },
    { label: "기준", op: "set", value: 30 },
    { label: "초기화", op: "set", value: 0 },
    { label: "직접 입력", op: "input" },
  ]);
  expect(recordRequest('"한 방울" +0.1g 버튼 추가', activity)?.activity.actions.at(-2)).toEqual({
    label: "한 방울",
    op: "add",
    value: 0.1,
  });
  expect(recordRequest("최근 14일 합계", activity)).toBeUndefined();
  expect(recordRequest("왼쪽에 링 오른쪽에 숫자 아래에 날짜", activity)).toBeUndefined();
});

test("do not turn unsupported automation or conflicting units into local buttons", () => {
  for (const request of [
    "최근 5시간 AI 사용량",
    "실시간 데이터를 가져와 기록",
    "버튼을 누르면 사이트 열어줘",
    "주문 3개와 4만원 버튼",
    "재고 2개씩 기록, 10개 미만이면 알림",
    "업무 완료 시 메시지 전송 버튼",
  ])
    expect(recordRequest(request)).toBeUndefined();
});
