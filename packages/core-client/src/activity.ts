import type { HydratedArtifact, OneEngineClient } from "./contract";

export type RecordAction =
  | { label: string; op: "input" | "append" | "start" | "stop" | "finish" | "clear" }
  | { label: string; op: "add" | "set"; value: number };

export interface Activity {
  name: string;
  unit: string;
  hours?: number;
  kind?: "number" | "list" | "text" | "date" | "status" | "timer";
  position?: "top" | "bottom";
  notifyAt?: number;
  actions: RecordAction[];
}

export interface ActivityState {
  value: number;
  entries: { id: string; text: string; done: boolean }[];
  history: { id: string; label: string; at: string; value: number }[];
  startedAt?: string | null;
}

export type ActivityRequest =
  | { op: "press"; index: number; value?: number; text?: string }
  | { op: "undo"; id?: string }
  | { op: "edit" | "delete" | "toggle"; id: string; text?: string };

export function validAmount(value: number) {
  return (
    Number.isFinite(value) && Math.abs(value) <= 1e9 && Math.round(value * 100) / 100 === value
  );
}

export function activityOf(item: HydratedArtifact): Activity | undefined {
  const raw = item.artifact.view.props?.activity;
  if (
    !raw ||
    item.artifact.queries.length !== 1 ||
    !item.artifact.queries[0]?.metricKey.startsWith("activity-")
  )
    return;
  try {
    const spec: Activity = JSON.parse(raw);
    if (
      !Array.isArray(spec.actions) ||
      !spec.actions.length ||
      spec.actions.length > 6 ||
      typeof spec.name !== "string" ||
      typeof spec.unit !== "string"
    )
      return;
    if (
      !spec.actions.every(
        (a) =>
          typeof a.label === "string" &&
          (a.op === "add" || a.op === "set"
            ? validAmount(a.value)
            : ["input", "append", "start", "stop", "finish", "clear"].includes(a.op)),
      )
    )
      return;
    return spec;
  } catch {
    return;
  }
}

export function activityState(item: HydratedArtifact): ActivityState | undefined {
  return item.activityStateJson ? JSON.parse(item.activityStateJson) : undefined;
}

export function actionLabel(action: RecordAction, unit: string) {
  if (!("value" in action)) return action.label;
  const delta = `${action.op === "set" ? "=" : action.value > 0 ? "+" : ""}${action.value}${unit}`;
  return action.label.replace(/\s/g, "") === delta ? delta : `${action.label} ${delta}`;
}

export function compatibleData(a: Activity, b: Activity) {
  return (
    a.name === b.name &&
    a.unit === b.unit &&
    (a.kind ?? "number") === (b.kind ?? "number") &&
    !!a.hours === !!b.hours
  );
}

const comparisons = { gte: "이상", lte: "이하", gt: "초과", lt: "미만", eq: "일 때" };
export interface Condition {
  op: keyof typeof comparisons;
  value: number;
  color: string;
  notify: boolean;
}

export function conditionOf(item: HydratedArtifact): Condition | undefined {
  const raw = item.artifact.view.props?.condition;
  if (!raw) return;
  try {
    const rule: Condition = JSON.parse(raw);
    if (
      Object.hasOwn(comparisons, rule.op) &&
      Number.isFinite(rule.value) &&
      /^#[0-9a-f]{6}$/i.test(rule.color) &&
      typeof rule.notify === "boolean"
    )
      return rule;
  } catch {
    return;
  }
}

export function signalOf(item: HydratedArtifact) {
  const rule = conditionOf(item);
  const at = activityOf(item)?.notifyAt;
  const check = rule ?? (at && { op: "gte" as const, value: at, color: "#2563eb", notify: true });
  const primary = item.artifact.queries[0];
  const query = primary && item.hydratedQueries[primary.id];
  if (!check || !query) return;
  const n = query.currentValue;
  const { op, value } = check;
  const matched = {
    gte: n >= value,
    lte: n <= value,
    gt: n > value,
    lt: n < value,
    eq: n === value,
  }[op];
  return {
    ...check,
    matched,
    label: `${value}${query.unit} ${comparisons[op]}`,
    current: `${n}${query.unit}`,
  };
}

export function executeActivity(
  client: OneEngineClient,
  artifactId: string,
  request: ActivityRequest,
) {
  return client.activityAction({ artifactId, requestJson: JSON.stringify(request) });
}
