import type { HydratedQueryResult } from "./contract";

const units: Record<string, string> = { commits: "커밋", prs: "PR", hours: "시간", steps: "걸음" };
const amounts = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 2 });
const dollars = new Intl.NumberFormat("ko-KR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function unitLabel(unit: string) {
  return Object.hasOwn(units, unit) ? units[unit]! : unit;
}

export function amount(value: number, unit: string) {
  return (unit === "USD" ? dollars : amounts).format(value);
}

export function measurement(value: number, unit: string) {
  return `${amount(value, unit)}${unit === "%" || !unit ? "" : " "}${unitLabel(unit)}`;
}

type Reading = Pick<
  HydratedQueryResult,
  "unit" | "currentValue" | "previousValue" | "deltaPct" | "hasComparison"
>;
export function changeLabel(q: Reading) {
  const points = q.unit === "%";
  if (q.hasComparison === false || (!points && q.previousValue === 0)) return "비교 불가";
  const delta = Number((points ? q.currentValue - q.previousValue : q.deltaPct).toFixed(1));
  return `${delta > 0 ? "+" : ""}${delta}${points ? "%p" : "%"}`;
}

export function rationaleLabel(text: string) {
  const labels: Record<string, string> = {
    latest: "최근값",
    sum: "합계",
    avg: "평균",
    min: "최솟값",
    max: "최댓값",
  };
  return text.replace(/ · (latest|sum|avg|min|max)$/, (_, key: string) => ` · ${labels[key]}`);
}
