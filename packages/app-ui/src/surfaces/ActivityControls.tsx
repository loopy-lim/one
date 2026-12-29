import { useEffect, useRef, useState } from "react";
import { Button, Input } from "../primitives/Controls";
import { useBoardTarget } from "../primitives/boardScroll";
import { usePanelBack } from "../primitives/panelBack";
import { Reveal } from "../primitives/Reveal";
import { Text, View } from "@unikit-bridge/ui/primitives";
import {
  actionLabel,
  validAmount,
  type Activity,
  type ActivityRequest,
  type ActivityState,
} from "@one/core-client/activity";

import { primaryIndex } from "@one/core-client/toolDesign";
import { ToolFace, type FaceOptions } from "./ToolFace";

type Props = {
  face?: FaceOptions;
  spec: Activity;
  state: ActivityState;
  dispatch: (request: ActivityRequest) => Promise<boolean>;
  preview: boolean;
  shared: boolean;
};

type Panel =
  | { type: "input" | "append"; index: number }
  | { type: "edit"; id: string; text: string }
  | { type: "confirm"; question: string; request: ActivityRequest };

function Elapsed({ startedAt }: { startedAt: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);
  const seconds = Math.max(0, Math.floor((now - Date.parse(startedAt)) / 1000));
  const time = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
  return <Text className="font-medium text-foreground">진행 중 · {time}</Text>;
}

function validDate(text: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

function ActionPanel({
  panel,
  spec,
  dispatch,
  shared,
  preview,
  draft,
  setDraft,
  close,
}: Omit<Props, "state"> & {
  draft: string;
  setDraft: (text: string) => void;
  panel: Panel;
  close: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const text = draft.trim();
  const numeric = panel.type === "input";
  const date = spec.kind === "date";
  const hint = numeric
    ? `${spec.hours ? "추가할 값" : "오늘 합계"}${spec.unit ? ` (${spec.unit})` : ""}`
    : date
      ? "날짜 (YYYY-MM-DD)"
      : spec.kind === "list"
        ? "할 일"
        : "내용";
  const submitting = useRef(false);
  const valid = (value: string) =>
    panel.type === "confirm" ||
    (numeric
      ? /^[-+]?(?:\d+\.?\d{0,2}|\.\d{1,2})$/.test(value) && validAmount(Number(value))
      : date
        ? validDate(value)
        : !!value);

  async function submit(input = draft) {
    const text = input.trim();
    if (!valid(text) || submitting.current) return;
    submitting.current = true;
    const request: ActivityRequest =
      panel.type === "confirm"
        ? panel.request
        : panel.type === "edit"
          ? { op: "edit", id: panel.id, text }
          : panel.type === "input"
            ? { op: "press", index: panel.index, value: Number(text) }
            : { op: "press", index: panel.index, text };
    setSaving(true);
    try {
      if (await dispatch(request)) close();
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <Reveal className="gap-2 rounded-xl border border-border bg-card p-2.5">
      {panel.type === "confirm" ? (
        <Text className="text-sm text-foreground">
          {shared && !preview ? "같은 기록을 쓰는 다른 위젯도 바뀝니다. " : ""}
          {panel.question}
        </Text>
      ) : (
        <>
          <View className="flex-row items-center gap-1">
            <Input
              autoFocus
              className="min-w-0 flex-1"
              disabled={saving}
              onSubmitText={submit}
              accessibilityLabel={`${spec.name} ${hint}`}
              placeholder={hint}
              maxLength={240}
              value={draft}
              onChangeText={setDraft}
            />
            <Button size="sm" variant="ghost" disabled={saving} onPress={close}>
              취소
            </Button>
            <Button size="sm" disabled={!valid(text) || saving} onPress={() => void submit()}>
              {preview ? "적용" : "저장"}
            </Button>
          </View>
          {!!text && !valid(text) && (
            <Text className="text-xs text-destructive">
              {date
                ? "실제 날짜를 YYYY-MM-DD로 입력하세요."
                : "10억 이내, 소수 둘째 자리까지 입력하세요."}
            </Text>
          )}
        </>
      )}
      {panel.type === "confirm" && (
        <View className="flex-row justify-end gap-2">
          <Button size="sm" variant="ghost" disabled={saving} onPress={close}>
            취소
          </Button>
          <Button size="sm" disabled={saving} onPress={() => void submit()}>
            확인
          </Button>
        </View>
      )}
    </Reveal>
  );
}

export function ActivityControls({ spec, state, dispatch, preview, shared, face }: Props) {
  const [details, setDetails] = useState(false);
  const primary = face ? primaryIndex(spec) : -1;
  const [panel, setPanel] = useState<Panel>();
  const [drafts, setDrafts] = useState<Record<string, string | undefined>>({});
  const pageSize = face ? 8 : 3;
  const [limit, setLimit] = useState(pageSize);
  const [historyOpen, setHistoryOpen] = useState(false);
  const target = useBoardTarget(details || historyOpen);
  usePanelBack(details, () => setDetails(false));
  usePanelBack(historyOpen, () => setHistoryOpen(false));
  usePanelBack(!!panel, () => setPanel(undefined));
  const { entries, history, startedAt } = state;
  const historyOnly = !!face && spec.actions.length === 1 && !entries.length;
  const showHistory = historyOnly ? details : historyOpen;
  const status = spec.kind === "status";
  const labels = [
    preview && "여기서 누른 값은 저장되지 않아요.",
    shared && "다른 위젯과 기록 공유",
    spec.hours && `최근 ${spec.hours}시간`,
    status && (state.value === 1 ? "완료" : "미완료"),
  ].filter(Boolean);

  function press(index: number) {
    const action = spec.actions[index];
    if (!action) return;
    if (action.op === "input" || action.op === "append") {
      setPanel({ type: action.op, index });
    } else if (action.op === "set" || action.op === "clear") {
      setPanel({
        type: "confirm",
        question:
          action.op === "set"
            ? `오늘 합계를 ${action.value}${spec.unit}로 바꿀까요?`
            : status
              ? "미완료로 바꿀까요?"
              : "기록을 초기화할까요?",
        request: { op: "press", index },
      });
    } else {
      setPanel(undefined);
      void dispatch({ op: "press", index });
    }
  }

  function renderPanel(current: Panel) {
    const key = JSON.stringify(current);
    const draft = drafts[key] ?? (current.type === "edit" ? current.text : "");
    return (
      <ActionPanel
        key={key}
        draft={draft}
        setDraft={(value) => setDrafts((old) => ({ ...old, [key]: value }))}
        panel={current}
        spec={spec}
        dispatch={dispatch}
        preview={preview}
        shared={shared}
        close={() => {
          setDrafts((old) => ({ ...old, [key]: undefined }));
          setPanel((open) => (open === current ? undefined : open));
        }}
      />
    );
  }

  const rowId =
    panel?.type === "edit"
      ? panel.id
      : panel?.type === "confirm" && panel.request.op === "delete"
        ? panel.request.id
        : undefined;
  return (
    <View ref={target} className="gap-2">
      {labels.length > 0 && (
        <Text className="text-xs text-muted-foreground">{labels.join(" · ")}</Text>
      )}
      {face && (
        <ToolFace
          face={face}
          spec={spec}
          state={state}
          dispatch={dispatch}
          press={press}
          details={details}
          toggle={() => {
            setPanel(undefined);
            setHistoryOpen(false);
            setLimit(pageSize);
            setDetails(!details);
          }}
        />
      )}
      {!!startedAt && <Elapsed startedAt={startedAt} />}
      {(!face || details) &&
        (spec.actions.length > (primary < 0 ? 0 : 1) ||
          (face && !historyOnly && history.length > 0)) && (
          <Reveal trigger={details} className="flex-row flex-wrap gap-2">
            {spec.actions.map((action, index) =>
              index === primary ? null : (
                <Button
                  key={index}
                  className="max-w-full rounded-xl"
                  variant={face ? "outline" : index === 0 ? "default" : "secondary"}
                  accessibilityLabel={`${spec.name} ${actionLabel(action, spec.unit)}`}
                  disabled={
                    (action.op === "start" && !!startedAt) ||
                    (action.op === "stop" && !startedAt) ||
                    (status &&
                      ((action.op === "finish" && state.value === 1) ||
                        (action.op === "clear" && state.value === 0)))
                  }
                  onPress={() => press(index)}
                >
                  {actionLabel(action, spec.unit)}
                </Button>
              ),
            )}
            {face && history.length > 0 && (
              <Button size="sm" variant="outline" onPress={() => setHistoryOpen(!historyOpen)}>
                {historyOpen ? "기록 접기" : "최근 기록"}
              </Button>
            )}
          </Reveal>
        )}
      {panel && rowId === undefined && renderPanel(panel)}
      {(!face || details) && (
        <>
          {entries.slice(0, limit).map((entry) => (
            <View key={entry.id} className="gap-1">
              <View className="flex-row flex-wrap items-center gap-1">
                {spec.kind === "list" && (
                  <Button
                    size="sm"
                    variant={entry.done ? "secondary" : "outline"}
                    accessibilityLabel={`${entry.text} ${entry.done ? "완료 취소" : "완료"}`}
                    onPress={() => void dispatch({ op: "toggle", id: entry.id })}
                  >
                    {entry.done ? "완료" : "미완료"}
                  </Button>
                )}
                <Text
                  numberOfLines={3}
                  className={
                    entry.done
                      ? "min-w-0 flex-1 text-muted-foreground line-through"
                      : "min-w-0 flex-1 text-foreground"
                  }
                >
                  {entry.text}
                </Text>
                <Button
                  size="sm"
                  variant="ghost"
                  accessibilityLabel={`${entry.text} 수정`}
                  onPress={() => setPanel({ type: "edit", id: entry.id, text: entry.text })}
                >
                  수정
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  accessibilityLabel={`${entry.text} 삭제`}
                  onPress={() =>
                    setPanel({
                      type: "confirm",
                      question: "이 항목을 삭제할까요?",
                      request: { op: "delete", id: entry.id },
                    })
                  }
                >
                  삭제
                </Button>
              </View>
              {panel && rowId === entry.id && renderPanel(panel)}
            </View>
          ))}
          {entries.length > pageSize && (
            <Button
              size="sm"
              variant="ghost"
              onPress={() => setLimit(limit < entries.length ? limit + 5 : pageSize)}
            >
              {limit < entries.length ? `더 보기 (${entries.length - limit}개 남음)` : "접기"}
            </Button>
          )}
          {history.length > 0 && (!face || showHistory) && (
            <View className="gap-1">
              {!face && (
                <View className="flex-row flex-wrap gap-1">
                  <Button size="sm" variant="outline" onPress={() => void dispatch({ op: "undo" })}>
                    마지막 기록 취소
                  </Button>
                  <Button size="sm" variant="outline" onPress={() => setHistoryOpen(!historyOpen)}>
                    {historyOpen ? "기록 접기" : "최근 기록"}
                  </Button>
                </View>
              )}
              {showHistory &&
                [...history]
                  .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
                  .slice(0, 5)
                  .map((record) => (
                    <Text
                      key={record.id}
                      numberOfLines={2}
                      className="text-xs text-muted-foreground"
                    >
                      {new Date(record.at).toLocaleString("ko-KR", {
                        month: "numeric",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}{" "}
                      · {record.label} → {record.value}
                      {spec.unit}
                    </Text>
                  ))}
            </View>
          )}
        </>
      )}
    </View>
  );
}
