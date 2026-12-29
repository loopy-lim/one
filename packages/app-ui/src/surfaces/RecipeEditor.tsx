import { useLayoutEffect, useState, type RefObject } from "react";
import { Button, Input } from "../primitives/Controls";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { validAmount } from "@one/core-client/activity";
import type { recipeOf } from "./widgetChat";

type Recipe = NonNullable<ReturnType<typeof recipeOf>>;

export type EditForm = {
  title: string;
  goal: string;
  rows: { label: string; amount?: string }[];
};

export function RecipeEditor({
  form,
  renameRecord,
  recipe,
  preview,
  close,
}: {
  recipe: Recipe;
  form: RefObject<EditForm | undefined>;
  renameRecord?: boolean;
  preview: (json: string) => Promise<unknown>;
  close: () => void;
}) {
  const [title, setTitle] = useState(form.current?.title ?? recipe.title);
  const [goal, setGoal] = useState(form.current?.goal ?? String(recipe.goal ?? ""));
  const [rows, setRows] = useState(
    () =>
      form.current?.rows ??
      recipe.activity?.actions.map((action) => ({
        label: action.label,
        amount: "value" in action ? String(action.value) : undefined,
      })) ??
      [],
  );
  useLayoutEffect(() => {
    form.current = { title, goal, rows };
  }, [form, title, goal, rows]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function update() {
    if (saving) return;
    setError("");
    setSaving(true);
    try {
      if (!title.trim()) throw Error("제목을 입력하세요.");
      if (
        recipe.chart === "ring" &&
        !(
          Number(goal) > 0 &&
          validAmount(Number(goal)) &&
          /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(goal.trim())
        )
      )
        throw Error("목표는 0보다 크고 10억 이하인 숫자로, 소수 둘째 자리까지 입력하세요.");
      const activity = recipe.activity;
      const actions = activity?.actions.map((action, i) => {
        const row = rows[i]!;
        const label = row.label.trim();
        if (!label) throw Error("버튼 이름을 입력하세요.");
        if (!("value" in action)) return { ...action, label };
        const raw = row.amount?.trim() ?? "";
        const value = Number(raw);
        if (
          !/^[+-]?(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(raw) ||
          !validAmount(value) ||
          (value === 0 && action.op === "add")
        )
          throw Error("변화량은 0이 아닌 숫자로, 소수 둘째 자리까지 입력하세요.");
        const auto =
          action.label ===
          `${action.op === "set" ? "=" : action.value > 0 ? "+" : ""}${action.value}${activity.unit}`;
        const next =
          auto && label === action.label
            ? `${action.op === "set" ? "=" : value > 0 ? "+" : ""}${value}${activity.unit}`
            : label;
        return { ...action, label: next, value };
      });
      await preview(
        JSON.stringify({
          ...recipe,
          title: title.trim(),
          goal: recipe.chart === "ring" ? Number(goal) : undefined,
          activity: activity && {
            ...activity,
            actions,
            name: renameRecord ? title.trim() : activity.name,
          },
        }),
      );
      close();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  }
  return (
    <View className="gap-2 rounded-xl bg-muted p-3">
      <Text className="text-sm font-semibold text-foreground">제목</Text>
      <Input
        autoFocus
        accessibilityLabel="위젯 제목"
        maxLength={40}
        value={title}
        onChangeText={setTitle}
      />
      {recipe.chart === "ring" && recipe.metric === "usage.ai.quota.remaining" && (
        <Text className="text-sm text-muted-foreground">잔여율 기준은 100%로 고정됩니다.</Text>
      )}
      {recipe.chart === "ring" && recipe.metric !== "usage.ai.quota.remaining" && (
        <>
          <Text className="text-sm text-foreground">목표 {recipe.activity?.unit}</Text>
          <Input
            accessibilityLabel="목표"
            inputMode="decimal"
            value={goal}
            onChangeText={setGoal}
          />
        </>
      )}
      {rows.map((row, i) => {
        const action = recipe.activity!.actions[i]!;
        const hint = action.op === "set" ? "지정할 값" : "변화량 (차감은 −)";
        return (
          <View key={i} className="gap-1">
            <Text className="text-xs text-muted-foreground">
              버튼 {i + 1}
              {row.amount !== undefined ? ` · ${hint}` : ""}
            </Text>
            <View className="flex-row gap-2">
              <Input
                className="min-w-0 flex-1"
                accessibilityLabel={`버튼 ${i + 1} 이름`}
                value={row.label}
                maxLength={24}
                onChangeText={(label) =>
                  setRows((old) => old.map((r, j) => (i === j ? { ...r, label } : r)))
                }
              />
              {row.amount !== undefined && (
                <Input
                  className="w-24"
                  accessibilityLabel={`버튼 ${i + 1} ${hint}`}
                  value={row.amount}
                  onChangeText={(amount) =>
                    setRows((old) => old.map((r, j) => (i === j ? { ...r, amount } : r)))
                  }
                />
              )}
            </View>
          </View>
        );
      })}
      {!!error && (
        <Text accessibilityRole="alert" className="text-sm text-destructive">
          {error}
        </Text>
      )}
      <Button disabled={saving} onPress={() => void update()}>
        미리보기에 반영
      </Button>
      <Button
        disabled={saving}
        variant="ghost"
        onPress={() => {
          form.current = undefined;
          close();
        }}
      >
        수정 취소
      </Button>
    </View>
  );
}
