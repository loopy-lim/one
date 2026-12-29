import { validAmount, type Activity, type RecordAction } from "@one/core-client/activity";
import { activityModes } from "./activityChat";

export const kinds = {
  number: "숫자",
  list: "목록",
  text: "메모",
  date: "날짜",
  status: "완료 체크",
  timer: "타이머",
} as const;
export type ManualKind = keyof typeof kinds;
export type ManualButton = { label: string; amount: string };

export function manualRecipe(
  name: string,
  kind: ManualKind,
  unit: string,
  goalText: string,
  buttons: ManualButton[],
) {
  const title = name.trim();
  if (!title || title.length > 40) throw Error("위젯 이름을 40자 이내로 입력하세요.");
  const mode = activityModes.find((m) => m.kind === kind);
  const goal = kind === "number" && goalText.trim() ? Number(goalText) : undefined;
  if (goal !== undefined && goal <= 0) throw Error("목표는 0보다 크게 적거나 비워 두세요. 예: 100");
  if (
    goal !== undefined &&
    (!(goal > 0) ||
      !validAmount(goal) ||
      !/^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(goalText.trim()))
  )
    throw Error("목표는 0보다 크고 10억 이하인 숫자로, 소수 둘째 자리까지만 적어 주세요. 예: 2.5");
  const suffix = mode?.unit ?? (unit.trim() || "회");
  const actions: RecordAction[] = mode
    ? mode.actions.map((a) => ({ ...a }))
    : buttons.map(({ amount, label }, index) => {
        const value = Number(amount);
        if (!amount.trim() || value === 0)
          throw Error(
            `${index + 1}번째 버튼에 더하거나 뺄 값을 적어 주세요. 0은 쓸 수 없어요. 예: 5, -1`,
          );
        if (!/^[+-]?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(amount.trim()) || !validAmount(value))
          throw Error(
            `${index + 1}번째 버튼은 0을 제외한 ±10억 이내 숫자로, 소수 둘째 자리까지 적어 주세요. 예: 5, -0.25`,
          );
        return {
          op: "add",
          value,
          label: label.trim() || `${value > 0 ? "+" : ""}${value}${suffix}`,
        };
      });
  if (!mode) actions.push({ op: "input", label: "직접 입력" });
  if (actions.length > 6 || actions.some((a) => a.label.length > 24) || suffix.length > 12)
    throw Error("단위는 12자, 버튼은 5개까지 각각 24자 이내로 입력하세요.");
  const activity: Activity = { name: title, unit: suffix, kind, actions };
  return {
    title,
    metric: "$new",
    activity,
    aggregation: "latest",
    days: 7,
    chart: goal ? "ring" : "stat",
    goal,
  };
}
