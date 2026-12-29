import { useLayoutEffect, useState, type RefObject } from "react";
import { ArrowLeftIcon, ScrollView, Text, View } from "@unikit-bridge/ui/primitives";
import type { MetricCatalogItem } from "@one/core-client/contract";
import { rationaleLabel } from "@one/core-client/metricDisplay";
import { Button, Input } from "../primitives/Controls";
import { Reveal } from "../primitives/Reveal";
import { creationError } from "./creationError";
import { sourceLabels } from "./setup";
import { gridRecipe, separateRecipes } from "./chatSelection";
import type { recipeOf } from "./widgetChat";

export type GridForm = { keys: string[]; days: number; title: string; separate: boolean };

export function MetricGridBuilder({
  form,
  sources,
  recipe,
  locked,
  openSource,
  close,
  preview,
}: {
  form?: RefObject<GridForm | undefined>;
  sources: MetricCatalogItem[];
  recipe: ReturnType<typeof recipeOf>;
  locked: boolean;
  openSource: (source: string) => void;
  close: () => void;
  preview: (json: string, additional?: string[]) => Promise<unknown>;
}) {
  const metrics = sources.filter((m) => m.connected && m.source !== "activity");
  const [keys, setKeys] = useState(
    form?.current?.keys ?? (recipe ? [recipe.metric, ...recipe.extraMetrics!] : []),
  );
  const [days, setDays] = useState(form?.current?.days ?? recipe?.days ?? 7);
  const [title, setTitle] = useState(form?.current?.title ?? recipe?.title ?? "");
  const [busy, setBusy] = useState(false);
  const [separate, setSeparate] = useState(form?.current?.separate ?? false);
  useLayoutEffect(() => {
    if (form) form.current = { keys, days, title, separate };
  }, [form, keys, days, title, separate]);
  const [error, setError] = useState("");
  const selected = keys.flatMap((key) => metrics.filter((m) => m.key === key));
  const missing = keys.filter((key) => !selected.some((m) => m.key === key));
  const disconnected = sources.filter((m) => missing.includes(m.key));
  const connections = sourceLabels.filter(([key]) =>
    missing.length
      ? disconnected.some((m) => m.source === key)
      : key === "daily" || key === "github",
  );
  async function submit() {
    if (busy || selected.length !== keys.length || keys.length < 2) return;
    setBusy(true);
    try {
      if (separate) {
        const [first, ...others] = separateRecipes(selected, days);
        await preview(first!, others);
      } else {
        const grid = gridRecipe(selected, days, title);
        if (recipe?.metric === grid.metric) grid.aggregation = recipe.aggregation;
        await preview(JSON.stringify(grid));
      }
      close();
    } catch (e) {
      setError(creationError(e));
      setBusy(false);
    }
  }
  return (
    <>
      <ScrollView keyboardShouldPersistTaps="handled" className="min-h-0 flex-1">
        <Reveal className="w-full max-w-lg self-center gap-3 px-3 pb-3 pt-1">
          <View className="flex-row items-center">
            <Button
              size="icon"
              variant="ghost"
              accessibilityLabel="돌아가기"
              disabled={busy}
              onPress={close}
            >
              <ArrowLeftIcon className="size-5 text-foreground" />
            </Button>
            <Text className="text-lg font-semibold text-foreground">여러 지표 묶기</Text>
          </View>
          {metrics.length < 2 || missing.length > 0 ? (
            <View className="gap-3">
              <Text className="text-sm text-muted-foreground">
                {missing.length
                  ? `${disconnected.map((m) => m.displayName).join(", ") || "기존 지표"} 연결을 확인해 주세요.`
                  : "지표가 두 개 이상 필요해요. 일상 기록을 시작하면 물 마시기와 독서를 묶을 수 있어요."}
              </Text>
              {connections.map(([source, label]) => (
                <Button key={source} variant="outline" onPress={() => openSource(source)}>
                  {`${label} 설정`}
                </Button>
              ))}
              {!connections.length && (
                <Button variant="outline" onPress={() => openSource("security")}>
                  API 연결 관리
                </Button>
              )}
              {!locked && missing.length > 0 && (
                <Button variant="ghost" onPress={() => setKeys(selected.map((m) => m.key))}>
                  연결이 끊긴 지표 빼기
                </Button>
              )}
            </View>
          ) : (
            <>
              {!recipe && (
                <View className="flex-row flex-wrap gap-2">
                  <Button
                    className="grow"
                    variant={separate ? "outline" : "default"}
                    aria-pressed={!separate}
                    disabled={busy}
                    onPress={() => setSeparate(false)}
                  >
                    한 위젯에
                  </Button>
                  <Button
                    className="grow"
                    variant={separate ? "default" : "outline"}
                    aria-pressed={separate}
                    disabled={busy}
                    onPress={() => setSeparate(true)}
                  >
                    각각 만들기
                  </Button>
                </View>
              )}
              <Text className="text-sm text-muted-foreground">
                {locked
                  ? "지표 구성을 바꾸려면 새 묶음을 만들어 주세요."
                  : separate
                    ? "2~4개를 선택하세요. 고른 순서대로 하나씩 확인해요."
                    : "2~4개를 선택하세요. 누른 순서대로 한 위젯에 표시돼요."}
              </Text>
              <View className="flex-row flex-wrap gap-2">
                {metrics
                  .filter((m) => !locked || keys.includes(m.key))
                  .map((m) => {
                    const index = keys.indexOf(m.key);
                    const aggregation =
                      recipe?.metric === m.key ? recipe.aggregation : m.defaultAggregation;
                    return (
                      <Button
                        key={m.key}
                        variant={index < 0 ? "outline" : "default"}
                        aria-pressed={index >= 0}
                        disabled={busy || locked || (index < 0 && keys.length >= 4)}
                        onPress={() =>
                          setKeys(index < 0 ? [...keys, m.key] : keys.filter((k) => k !== m.key))
                        }
                      >
                        {`${index < 0 ? "" : `${index + 1}. `}${rationaleLabel(`${m.displayName} · ${aggregation}`)}`}
                      </Button>
                    );
                  })}
              </View>
              <Text className="text-sm font-medium text-foreground">조회 기간</Text>
              <View className="flex-row flex-wrap gap-2">
                {[...new Set([1, 7, 30, recipe?.days ?? 7])].map((d) => (
                  <Button
                    key={d}
                    size="sm"
                    disabled={busy}
                    variant={days === d ? "default" : "outline"}
                    aria-pressed={days === d}
                    onPress={() => setDays(d)}
                  >
                    {d === 1 ? "오늘" : `최근 ${d}일`}
                  </Button>
                ))}
              </View>
              {!separate && (
                <Input
                  accessibilityLabel="위젯 이름"
                  maxLength={40}
                  value={title}
                  onChangeText={setTitle}
                  placeholder="이름을 비워 두면 지표 이름을 사용해요"
                />
              )}
            </>
          )}
        </Reveal>
      </ScrollView>
      {metrics.length >= 2 && !missing.length && (
        <View className="w-full max-w-lg self-center gap-1 px-3 pb-2 pt-1">
          {!!error && (
            <Text accessibilityRole="alert" className="text-sm text-destructive">
              {error}
            </Text>
          )}
          <Button
            className="rounded-xl"
            disabled={busy || keys.length < 2 || selected.length !== keys.length}
            onPress={() => void submit()}
          >
            미리보기
          </Button>
        </View>
      )}
    </>
  );
}
