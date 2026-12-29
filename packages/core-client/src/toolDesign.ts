import { activityOf, type Activity } from "./activity";
import type { HydratedArtifact, HydratedQueryResult } from "./contract";
import { designOf, type Design } from "./design";

export const toolNames = { counter: "계수기", ticket: "펀치 티켓", note: "메모지" };
export type ToolKind = keyof typeof toolNames;
export type Tool = { kind: ToolKind; color: number };
export const toolColors = [
  { name: "파랑", counter: "#2857DB", edge: "#17388C", ticket: "#A7C7FF", note: "#D1E5FF" },
  { name: "먹색", counter: "#313438", edge: "#16181B", ticket: "#D9D4CC", note: "#F1ECE2" },
  { name: "초록", counter: "#217363", edge: "#13493F", ticket: "#A5DBB4", note: "#CEF2D3" },
  { name: "주황", counter: "#B83D1C", edge: "#752609", ticket: "#FF895F", note: "#FFF0A6" },
] as const;

export function toolKinds(activity?: Activity): ToolKind[] {
  if (!activity) return [];
  if (activity.kind === "list" || activity.kind === "text" || activity.kind === "date")
    return ["note"];
  if (
    (!activity.kind || activity.kind === "number") &&
    activity.actions?.some((a) => a.op === "add")
  )
    return ["counter", "ticket"];
  return [];
}

export function defaultTool(kind: ToolKind): Tool {
  return { kind, color: kind === "counter" ? 0 : 3 };
}

export function toolDesign({ kind, color }: Tool): Design {
  const background = toolColors[color]![kind];
  const ink = "#212328";
  const counter = kind === "counter";
  const accent = counter ? "#FFFFFF" : ink;
  const layers: Design["layers"] = [
    { kind: "date", x: 22, y: 15, w: 205, h: 22, color: accent },
    {
      kind: "rect",
      x: 18,
      y: 49,
      w: 324,
      h: 99,
      radius: counter ? 14 : 2,
      color: counter ? "#15171B" : ink,
    },
    {
      kind: "rect",
      x: counter ? 25 : 18,
      y: counter ? 56 : 51,
      w: counter ? 310 : 324,
      h: counter ? 85 : 95,
      radius: counter ? 8 : 0,
      color: counter ? "#FAF8ED" : background,
    },
    { kind: "value", x: 32, y: 67, w: 232, h: 62, bold: true, color: ink },
    { kind: "unit", x: 268, y: 91, w: 58, h: 24, color: ink },
  ];
  if (kind === "note") layers.push({ kind: "rect", x: 130, y: 0, w: 100, h: 15, color: "#CEBF95" });
  else
    for (let i = 0; i < 12; i++)
      layers.push({
        kind: "rect",
        x: 24 + 26 * i,
        y: 165,
        w: kind === "ticket" ? 15 : 4,
        h: 15,
        radius: kind === "ticket" ? 8 : 1,
        color: accent,
      });
  return { background, layers };
}

export function primaryIndex(activity: Activity) {
  return activity.actions.findIndex(
    (a) => a.op === ((activity.kind ?? "number") === "number" ? "add" : "append"),
  );
}

export function progressMarks(kind: ToolKind, value: number, goal?: number | null) {
  if (!goal || goal <= 0 || kind === "note") return [];
  const count = Math.min(kind === "ticket" ? 8 : 24, Math.ceil(goal));
  const progress = Math.max(0, Math.min(1, value / goal)) * count;
  return Array.from({ length: count }, (_, i) => Math.min(1, Math.max(0, progress - i)));
}

export function displayDesign(
  item: HydratedArtifact,
  query: HydratedQueryResult,
): Design | undefined {
  const design = designOf(item);
  const tool = toolOf(item, design);
  if (!tool || !design) return design;
  const { kind } = tool;
  const ink = kind === "counter" ? "#FFFFFF" : "#212328";
  const goal = query.targetValue;
  const activity = activityOf(item)!;
  const layers = design.layers.slice(0, kind === "note" ? 6 : 5);
  const caption =
    activity.kind === "list" ? "남은 항목" : goal ? `목표 ${goal}${activity.unit}` : "현재 기록";
  layers[0] = { kind: "text", text: caption, x: 20, y: 18, w: 320, h: 22, color: ink, bold: true };
  const marks = progressMarks(kind, query.currentValue, goal);
  const step = 315 / Math.max(1, marks.length);
  marks.forEach((fraction, i) => {
    const w = kind === "ticket" ? 16 : step - 3;
    const base = {
      kind: "rect" as const,
      x: 180 - w / 2 + (i - (marks.length - 1) / 2) * ((312 - w) / Math.max(1, marks.length - 1)),
      y: 165,
      w,
      h: 16,
      radius: kind === "ticket" ? 8 : 1,
    };
    layers.push({ ...base, color: kind === "ticket" ? "#FFFFFF" : "#16243D" });
    if (kind === "ticket" && fraction > 0 && fraction < 1) {
      const width = Math.max(1, Math.round(w * fraction));
      for (let column = 0; column < width; column++) {
        const half = Math.sqrt(64 - (column + 0.5 - 8) ** 2);
        layers.push({
          ...base,
          x: base.x + column,
          y: base.y + 8 - half,
          w: 1,
          h: 2 * half,
          radius: 0,
          color: ink,
        });
      }
    } else if (fraction > 0) layers.push({ ...base, w: Math.max(1, w * fraction), color: ink });
  });
  return { background: design.background, layers };
}

export function toolOf(item: HydratedArtifact, design = designOf(item)): Tool | undefined {
  if (!design) return;
  for (const kind of toolKinds(activityOf(item))) {
    const color = toolColors.findIndex((p) => p[kind] === design.background);
    if (color < 0) continue;
    const tool = { kind, color };
    const { layers } = toolDesign(tool);
    if (
      layers.length === design.layers.length &&
      layers.every((l, i) => {
        const a = design.layers[i]!;
        return (
          a.kind === l.kind &&
          a.x === l.x &&
          a.y === l.y &&
          a.w === l.w &&
          a.h === l.h &&
          a.color === l.color &&
          a.radius === (l.radius ?? 0) &&
          a.bold === (l.bold ?? false)
        );
      })
    )
      return tool;
  }
}
