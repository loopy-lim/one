import type { HydratedArtifact } from "@one/core-client/contract";
import { actionLabel, activityOf, signalOf } from "@one/core-client/activity";
import { toolNames, toolOf, toolColors } from "@one/core-client/toolDesign";
import { designOf } from "@one/core-client/design";
import { widgetLayout } from "@one/core-client/homeWidget";
import { formatRunTime } from "../compilerText";
import { resolveQuery } from "../renderer/bindings";
import { primitiveLabel } from "../renderer/layout";

export interface VersionDiffItem {
  label: string;
  currentValue: string;
  selectedValue: string;
}

export function formatVersionDate(value: string): string {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (dateOnly) {
    return `${dateOnly[1]}.${dateOnly[2]}.${dateOnly[3]}`;
  }
  return formatRunTime(value);
}

export function defaultSelectedVersion(
  versions: readonly HydratedArtifact[],
): HydratedArtifact | undefined {
  return versions.length > 1 ? versions[1] : versions[0];
}

export function isHistoricalVersion(
  current: HydratedArtifact,
  selected: HydratedArtifact,
): boolean {
  return selected.artifact.id !== current.artifact.id;
}

function designSummary(item: HydratedArtifact): string {
  const tool = toolOf(item);
  if (tool) return `${toolNames[tool.kind]} · ${toolColors[tool.color]!.name}`;
  const design = designOf(item);
  if (design) {
    return "커스텀 디자인";
  }
  if (widgetLayout(item)) {
    return "사용자 지정 배치";
  }
  return "기본 카드";
}

function periodSummary(item: HydratedArtifact): string {
  const days = item.artifact.queries.map((q) => `${q.rangeDays}일`);
  return days.length ? `최근 ${[...new Set(days)].join(" · ")}` : "기본";
}

function metricSummary(item: HydratedArtifact): string {
  const activity = activityOf(item);
  if (activity) return `${activity.name} (${activity.unit})`;
  const keys = [...new Set(item.artifact.queries.map((q) => q.metricKey))];
  return keys.length ? keys.join(", ") : "없음";
}

function targetSummary(item: HydratedArtifact): string {
  const queryTarget = resolveQuery(item.artifact.view, item)?.targetValue;
  const propTarget = item.artifact.view.props?.target;
  const raw = queryTarget ?? (propTarget ? Number(propTarget) : undefined);
  return typeof raw === "number" && Number.isFinite(raw) ? String(raw) : "없음";
}

export function describeVersionDiff(
  current: HydratedArtifact,
  selected: HydratedArtifact,
): VersionDiffItem[] {
  const diffs: VersionDiffItem[] = [];

  if (current.artifact.title !== selected.artifact.title) {
    diffs.push({
      label: "제목",
      currentValue: current.artifact.title,
      selectedValue: selected.artifact.title,
    });
  }

  if (current.artifact.view.component !== selected.artifact.view.component) {
    diffs.push({
      label: "차트 형태",
      currentValue: primitiveLabel(current.artifact.view.component),
      selectedValue: primitiveLabel(selected.artifact.view.component),
    });
  }

  const currentMetric = metricSummary(current);
  const selectedMetric = metricSummary(selected);
  if (currentMetric !== selectedMetric) {
    diffs.push({
      label: "데이터 지표",
      currentValue: currentMetric,
      selectedValue: selectedMetric,
    });
  }

  const currentPeriod = periodSummary(current);
  const selectedPeriod = periodSummary(selected);
  if (currentPeriod !== selectedPeriod) {
    diffs.push({
      label: "조회 기간",
      currentValue: currentPeriod,
      selectedValue: selectedPeriod,
    });
  }

  function conditionSummary(item: HydratedArtifact) {
    const signal = signalOf(item);
    return signal ? `${signal.label} · ${signal.color}${signal.notify ? " · 알림" : ""}` : "없음";
  }
  if (conditionSummary(current) !== conditionSummary(selected))
    diffs.push({
      label: "강조 조건",
      currentValue: conditionSummary(current),
      selectedValue: conditionSummary(selected),
    });
  const active = activityOf(current);
  const older = activityOf(selected);
  if (active || older) {
    const buttons = (spec: typeof active) =>
      spec?.actions.map((action) => actionLabel(action, spec.unit)).join(" · ") ?? "없음";
    const change = (label: string, currentValue: string, selectedValue: string) => {
      if (currentValue !== selectedValue) diffs.push({ label, currentValue, selectedValue });
    };
    change("기록 버튼", buttons(active), buttons(older));
    change(
      "버튼 위치",
      active?.position === "top" ? "위쪽" : "아래쪽",
      older?.position === "top" ? "위쪽" : "아래쪽",
    );
    change(
      "집계 범위",
      active?.hours ? `최근 ${active.hours}시간` : "일별",
      older?.hours ? `최근 ${older.hours}시간` : "일별",
    );
  }
  const currentStyle = designSummary(current);
  const selectedStyle = designSummary(selected);
  const canvasChanged =
    (current.artifact.view.props?.canvas ?? "") !== (selected.artifact.view.props?.canvas ?? "");
  const layoutChanged =
    (current.artifact.view.props?.layout ?? "") !== (selected.artifact.view.props?.layout ?? "");
  if (currentStyle !== selectedStyle) {
    diffs.push({
      label: "디자인 · 배치",
      currentValue: currentStyle,
      selectedValue: selectedStyle,
    });
  } else if (canvasChanged || layoutChanged) {
    diffs.push({
      label: "디자인 · 배치",
      currentValue: `v${current.artifact.version} ${currentStyle}`,
      selectedValue: `v${selected.artifact.version} ${selectedStyle}`,
    });
  }

  const currentTarget = targetSummary(current);
  const selectedTarget = targetSummary(selected);
  if (currentTarget !== selectedTarget) {
    diffs.push({
      label: "목표값",
      currentValue: currentTarget,
      selectedValue: selectedTarget,
    });
  }

  if (current.artifact.view.children.length !== selected.artifact.view.children.length) {
    diffs.push({
      label: "구성 항목",
      currentValue: `${current.artifact.view.children.length}개`,
      selectedValue: `${selected.artifact.view.children.length}개`,
    });
  }

  return diffs;
}
