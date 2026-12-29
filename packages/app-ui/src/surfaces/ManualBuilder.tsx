import { useLayoutEffect, useState, type RefObject } from "react";
import { ArrowLeftIcon, ScrollView, Text, View } from "@unikit-bridge/ui/primitives";
import { Button, Input } from "../primitives/Controls";
import { Reveal } from "../primitives/Reveal";
import { creationError } from "./creationError";
import { kinds, manualRecipe, type ManualButton, type ManualKind } from "./manualRecipe";

export type ManualForm = {
  title: string;
  kind: ManualKind;
  unit: string;
  goal: string;
  rows: ManualButton[];
};

export function ManualBuilder({
  form,
  initial,
  create,
  close,
}: {
  form: RefObject<ManualForm | undefined>;
  initial: string;
  create: (json: string) => Promise<void>;
  close: () => void;
}) {
  const [title, setTitle] = useState(form.current?.title ?? initial);
  const [kind, setKind] = useState<ManualKind>(form.current?.kind ?? "number");
  const [unit, setUnit] = useState(form.current?.unit ?? "");
  const [goal, setGoal] = useState(form.current?.goal ?? "");
  const [rows, setRows] = useState<ManualButton[]>(
    form.current?.rows ?? [{ label: "", amount: "1" }],
  );
  useLayoutEffect(() => {
    form.current = { title, kind, unit, goal, rows };
  }, [form, title, kind, unit, goal, rows]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checked, setChecked] = useState(false);
  let json = "";
  let problem = "";
  try {
    json = JSON.stringify(manualRecipe(title, kind, unit, goal, rows));
  } catch (e) {
    problem = e instanceof Error ? e.message : "입력값을 확인해 주세요.";
  }
  async function submit() {
    if (busy) return;
    setChecked(true);
    setError("");
    if (!json) return;
    setBusy(true);
    try {
      await create(json);
    } catch (e) {
      setError(creationError(e));
      setBusy(false);
    }
  }
  function change(index: number, field: keyof ManualButton, value: string) {
    setRows((old) => old.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
  }
  return (
    <>
      <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
        <Reveal className="w-full max-w-lg self-center gap-3 px-3 pb-3 pt-1">
          <View className="flex-row items-center">
            <Button
              size="icon"
              variant="ghost"
              accessibilityLabel="채팅으로"
              disabled={busy}
              onPress={close}
            >
              <ArrowLeftIcon className="size-5 text-foreground" />
            </Button>
            <Text className="text-lg font-semibold text-foreground">직접 만들기</Text>
          </View>
          <Input
            autoFocus
            accessibilityLabel="위젯 이름"
            value={title}
            onChangeText={setTitle}
            maxLength={40}
            placeholder="위젯 이름 · 예: 줄넘기"
          />
          <View className="flex-row flex-wrap gap-2">
            {(Object.keys(kinds) as ManualKind[]).map((k) => (
              <Button
                key={k}
                size="sm"
                className="min-w-20 grow basis-1/4 px-1"
                variant={kind === k ? "default" : "outline"}
                aria-pressed={kind === k}
                onPress={() => {
                  setKind(k);
                  setError("");
                }}
              >
                {kinds[k]}
              </Button>
            ))}
          </View>
          <Text className="text-sm text-muted-foreground">
            {
              {
                number: "줄넘기 100회라면 단위는 회, 목표는 100이에요.",
                list: "할 일을 하나씩 추가하고 끝낸 항목에 체크해요.",
                text: "짧은 메모를 하나씩 남겨요.",
                date: "기억할 날짜를 추가해요.",
                status: "완료 버튼으로 체크하고 다시 해제할 수 있어요.",
                timer: "시작과 정지 버튼으로 시간을 재요.",
              }[kind]
            }
          </Text>
          {kind === "number" && (
            <>
              <View className="flex-row gap-2">
                <Input
                  className="min-w-0 flex-1"
                  accessibilityLabel="단위"
                  maxLength={12}
                  placeholder="단위 · 회"
                  value={unit}
                  onChangeText={setUnit}
                />
                <Input
                  className="min-w-0 flex-1"
                  accessibilityLabel="목표"
                  inputMode="decimal"
                  placeholder="목표 (선택)"
                  value={goal}
                  onChangeText={setGoal}
                />
              </View>
              <View className="gap-2">
                <Text className="text-sm font-semibold text-foreground">
                  버튼을 누를 때 바뀌는 값
                </Text>
                <Text className="text-xs text-muted-foreground">
                  10을 적으면 10씩 늘고, -1은 1씩 줄어요.
                </Text>
                {rows.map((row, i) => (
                  <View key={i} className="flex-row items-center gap-2">
                    <Input
                      className="min-w-0 flex-1"
                      accessibilityLabel={`버튼 ${i + 1} 이름`}
                      placeholder="이름(선택)"
                      maxLength={24}
                      value={row.label}
                      onChangeText={(v) => change(i, "label", v)}
                    />
                    <Input
                      className="w-20"
                      accessibilityLabel={`버튼 ${i + 1} 변화량`}
                      placeholder="±값"
                      value={row.amount}
                      onChangeText={(v) => change(i, "amount", v)}
                    />
                    <Button
                      size="icon"
                      variant="ghost"
                      accessibilityLabel={`버튼 ${i + 1} 삭제`}
                      onPress={() => setRows(rows.filter((_, j) => i !== j))}
                    >
                      ×
                    </Button>
                  </View>
                ))}
                {!rows.length && (
                  <Text className="text-sm text-muted-foreground">
                    직접 입력만 사용해요. 계수기나 티켓을 쓰려면 버튼을 추가하세요.
                  </Text>
                )}
                {rows.length < 5 && (
                  <Button
                    variant="outline"
                    onPress={() => setRows([...rows, { label: "", amount: "1" }])}
                  >
                    + 버튼 추가
                  </Button>
                )}
              </View>
            </>
          )}
        </Reveal>
      </ScrollView>
      <View className="w-full max-w-lg self-center gap-1 px-3 pb-2 pt-1">
        {((checked && problem) || error) && (
          <Text accessibilityRole="alert" className="text-sm text-destructive">
            {problem || error}
          </Text>
        )}
        <Button
          disabled={!title.trim() || busy}
          className="rounded-xl"
          onPress={() => void submit()}
        >
          {busy ? "만드는 중…" : "미리보기"}
        </Button>
      </View>
    </>
  );
}
