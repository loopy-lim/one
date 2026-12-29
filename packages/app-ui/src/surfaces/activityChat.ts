import type { Activity, RecordAction } from "@one/core-client/activity";

const quantity = /([+-]?\d+(?:\.\d+)?)\s*([가-힣a-zA-Z%₩$]+)?/g;
const threshold =
  /(\d+(?:\.\d+)?)\s*([가-힣a-zA-Z%₩$]*?)\s*(?:이상(?:이면|일\s*때|이\s*되면)?|도달(?:하면|시))\s*(?:알림|알려)/;
export const activityModes = [
  {
    kind: "list",
    marker: /할\s*일(?:\s*목록)?|체크\s*리스트|목록|리스트/,
    unit: "개",
    actions: [{ label: "항목 추가", op: "append" }],
  },
  {
    kind: "text",
    marker: /메모|텍스트|한\s*줄\s*기록/,
    unit: "건",
    actions: [{ label: "메모 추가", op: "append" }],
  },
  {
    kind: "date",
    marker: /날짜(?=\s*(?:기록|입력|저장|버튼))/,
    unit: "건",
    actions: [{ label: "날짜 입력", op: "append" }],
  },
  {
    kind: "status",
    marker: /완료(?:\s*체크)?|체크\s*버튼/,
    unit: "회",
    actions: [
      { label: "완료", op: "finish" },
      { label: "취소", op: "clear" },
    ],
  },
  {
    kind: "timer",
    marker: /타이머|시작\s*(?:과|및|\/|,)?\s*(?:정지|중지|종료)/,
    unit: "분",
    actions: [
      { label: "시작", op: "start" },
      { label: "정지", op: "stop" },
    ],
  },
] satisfies {
  kind: NonNullable<Activity["kind"]>;
  marker: RegExp;
  unit: string;
  actions: RecordAction[];
}[];
const quoted = /[“"‘']([^”"’']{1,24})[”"’']\s*(?:버튼)?\s*[:：]?\s*$/;
const unitOf = (text: string) =>
  text
    .replace(/(?:씩|만큼|으로|짜리|까지|마다|에서|하고|을|를|와|과|로|은|는|에)+$/, "")
    .replace(/^(?:목표|버튼|추가|기록|더하기|빼기|빼|줄이|누르면|초기화|차감|감소|설정|입력)$/, "");

function maskLabels(text: string) {
  return text.replace(/[“"‘'][^”"’']*[”"’']/g, (label) => " ".repeat(label.length));
}

function amounts(text: string) {
  const masked = maskLabels(text);
  return Array.from(masked.matchAll(quantity), (m) => {
    const before = text.slice(0, m.index);
    const after = text.slice(m.index + m[0].length);
    const unit = unitOf(m[2] ?? "");
    const signed = /^[+-]/.test(m[1]!);
    const label = before.match(quoted)?.[1];
    const subtract =
      /(?:빼기|차감|감소|줄이기)\s*$/.test(before) ||
      /^\s*(?:빼|줄이|줄여|차감|감소)/.test(after) ||
      /^(?:빼|줄이|줄여|차감|감소)/.test(m[2] ?? "");
    const set = /(?:으로|로)?\s*(?:지정|설정)/.test(after.slice(0, 5));
    const goal =
      !signed &&
      !label &&
      !/씩|마다/.test(m[0]) &&
      (/(?:목표|목표량)(?:는|를)?\s*[:：]?\s*$/.test(before) ||
        /^\s*(?:목표(?!\s*\d)|달성)/.test(after) ||
        m[2] === "목표");
    return {
      value: (subtract && !signed ? -1 : 1) * Number(m[1]),
      unit,
      label,
      set,
      goal,
      index: m.index,
    };
  });
}

export function recordRequest(
  text: string,
  previous?: Activity,
): { activity: Activity; goal?: number } | undefined {
  if (
    text.length > 1000 ||
    /https?:|로그인|연동|실시간|불러와|가져와|조회|api\b|열어|열기|실행|전송|보내|발송|자동으로|웹훅|호출|접속|결제|링크|사이트|이동해/i.test(
      text,
    )
  )
    return;
  const raw = text.replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1").trim();
  const alert = raw.match(threshold);
  const placement = raw.match(/버튼(?:을|은|들)?\s*(위|아래|상단|하단)(?:로|으로|에)/);
  const position: Activity["position"] = placement
    ? /위|상단/.test(placement[1])
      ? "top"
      : "bottom"
    : previous?.position;
  const window = raw.match(/(?:최근|지난|직전)\s*(\d+)\s*시간/);
  const hours = window ? Number(window[1]) : previous?.hours;
  if (hours !== undefined && (hours < 1 || hours > 168)) return;
  const body = raw
    .replace(alert?.[0] ?? "", "")
    .replace(window?.[0] ?? "", "")
    .replace(
      /(?:최근|지난)?\s*\d+\s*일(?=\s*(?:동안|평균|합계|총합|최대|최소))\s*(?:동안)?\s*(?:평균|합계|총합|최대|최소)?|(?:최근|지난)\s*\d+\s*일|(?:하루에?|매일|오늘|일일)\s*/g,
      "",
    )
    .trim();
  if (/알림|알려/.test(body)) return;
  const unquoted = maskLabels(body);
  const mode = activityModes.find((m) => m.marker.test(unquoted));
  const explicitAction =
    /버튼|누르|누를|탭하면|추가할|씩|더하|빼기|초기화|리셋|직접\s*입력|[+-]\d/.test(body);
  if (previous && !explicitAction && !window && !alert && !/목표/.test(body)) return;
  if (!previous && !mode && !explicitAction && !/기록|체크|카운터|카운트|목표|누적|달성/.test(body))
    return;
  if (!previous && /(?:자동|서비스|계정|사용량|잔여|한도)/.test(body) && !explicitAction) return;
  const subjectFirst = body
    .replace(/^(?:직접\s*기록|목표\s*정하기)\s*[:：]?\s*/, "")
    .replace(/^(?:버튼(?:을)?\s*)?(?:누를\s*때마다|누르면|탭하면)\s*/, "")
    .replace(/^(?:기록|카운터|목표)\s*[:：]\s*/, "");
  const target = previous?.actions.filter((a) => body.includes(a.label)) ?? [];
  const editing = /바꿔|수정|변경|교체/.test(body);
  const quantities = amounts(
    editing && target.length === 1 ? subjectFirst.replace(target[0].label, "") : subjectFirst,
  );
  const goal = quantities.find((q) => q.goal);
  if (
    quantities.some((q) => !Number.isFinite(q.value)) ||
    (alert && !Number.isFinite(Number(alert[1])))
  )
    return;
  const modeIndex = mode && maskLabels(subjectFirst).match(mode.marker)?.index;
  const subject = subjectFirst
    .slice(0, Math.min(quantities[0]?.index ?? Infinity, modeIndex ?? Infinity))
    .replace(quoted, "")
    .split(/목표|누를 때|누르면|한 번|한번|버튼|직접\s*입력|체크|기록|카운터|카운트|위젯|누적/)[0]!;
  const name =
    previous?.name ??
    subject
      .trim()
      .replace(/^(?:내 |나의 |새 )/, "")
      .replace(/(?:을|를|은|는|에|할 때마다|하면|할 때|마다|[,·:])$/, "")
      .trim();
  if (!name || name.length > 40 || /원하|자유롭|아무거나|임의의/.test(name)) return;
  const unit =
    previous?.unit ??
    (mode?.unit || goal?.unit || quantities.find((q) => q.unit)?.unit || alert?.[2] || "회");
  if (quantities.some((q) => q.unit && q.unit !== unit) || (alert?.[2] && alert[2] !== unit))
    return;
  const fields = {
    ...previous,
    name,
    unit,
    ...(hours !== undefined && { hours }),
    ...(position && { position }),
    ...(alert && { notifyAt: Number(alert[1]) }),
  };
  const kind = previous ? previous.kind : mode?.kind;
  if (kind && kind !== "number") {
    if (hours || quantities.some((q) => !q.goal)) return;
    if (previous && !placement && !goal && !alert) return;
    const actions = previous?.actions ?? mode!.actions.map((a) => ({ ...a }));
    return { activity: { ...fields, kind, actions }, goal: goal?.value };
  }
  function numericResult(actions: RecordAction[]) {
    if (!actions.length || actions.length > 6 || (hours && actions.some((a) => a.op === "set")))
      return;
    return { activity: { ...fields, actions }, goal: goal?.value };
  }
  const actions: RecordAction[] = [];
  for (const q of quantities) {
    if (q.goal) continue;
    const op = q.set || q.value === 0 ? "set" : "add";
    const label = q.label ?? `${op === "set" ? "=" : q.value > 0 ? "+" : ""}${q.value}${unit}`;
    actions.push({ label, op, value: q.value });
  }
  if (!actions.length && !previous && !/직접\s*입력/.test(body))
    actions.push({ label: `+1${unit}`, op: "add", value: 1 });
  if (previous && (!actions.length || !/전부|모두|전체/.test(body))) {
    const existing = [...previous.actions];
    if (
      !actions.length &&
      !placement &&
      !window &&
      !alert &&
      !goal &&
      !/삭제|없애|제거|초기화|리셋|직접\s*입력/.test(body)
    )
      return;
    if (/삭제|없애|제거/.test(body)) {
      if (target.length !== 1) return;
      return numericResult(existing.filter((a) => a !== target[0]));
    }
    if (actions.length && editing) {
      const change = actions.at(-1)!;
      const matches = target.length ? target : existing.filter((a) => a.op === change.op);
      if (matches.length !== 1 || matches[0]!.op === "input") return;
      const old = matches[0]!;
      const label = /^[+=-]\d/.test(old.label) ? change.label : old.label;
      existing[existing.indexOf(old)] = { ...change, label };
      return numericResult(existing);
    }
    const input = existing.findIndex((a) => a.op === "input");
    existing.splice(input === -1 ? existing.length : input, 0, ...actions);
    actions.splice(0, actions.length, ...existing);
  }
  if (hours && /초기화|리셋/.test(unquoted)) return;
  if (
    !hours &&
    /초기화|리셋/.test(unquoted) &&
    !actions.some((a) => a.op === "set" && a.value === 0)
  )
    actions.push({ label: "초기화", op: "set", value: 0 });
  if (
    (!previous || /직접\s*입력/.test(body)) &&
    actions.length < 6 &&
    !actions.some((a) => a.op === "input")
  )
    actions.push({ label: "직접 입력", op: "input" });
  return numericResult(actions);
}
