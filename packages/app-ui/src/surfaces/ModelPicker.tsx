import { useEffect, useState } from "react";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { Button, Input } from "../primitives/Controls";

export function ModelPicker({
  current,
  busy,
  load,
  choose,
  onFailure,
}: {
  current: string;
  busy: boolean;
  load: (signal: AbortSignal) => Promise<string[]>;
  choose: (id: string) => Promise<void> | void;
  onFailure?: () => void;
}) {
  const [choices, setChoices] = useState<string[]>();
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(8);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    load(controller.signal).then(
      (ids) => {
        if (controller.signal.aborted) return;
        if (ids.length) setChoices(ids);
        else
          setError(
            "서버가 선택할 수 있는 모델을 반환하지 않았어요. 모델 이름을 설정에서 확인하세요.",
          );
      },
      () => {
        if (controller.signal.aborted) return;
        setError("모델 목록을 불러오지 못했어요. 기존 모델을 유지합니다.");
        onFailure?.();
      },
    );
    return () => controller.abort();
  }, [attempt]);
  async function select(id: string) {
    try {
      await choose(id);
    } catch {
      setError("모델을 저장하지 못했어요. 다시 선택해 주세요.");
      onFailure?.();
    }
  }
  const matches =
    choices?.filter((id) => id.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  if (matches.includes(current)) matches.unshift(...matches.splice(matches.indexOf(current), 1));
  return (
    <View className="gap-1">
      {!choices && !error && (
        <Text className="text-sm text-muted-foreground">모델 불러오는 중…</Text>
      )}
      {choices && choices.length > 8 && (
        <Input
          accessibilityLabel="모델 검색"
          placeholder="모델 검색"
          value={query}
          {...{ autoCapitalize: "none", autoCorrect: false }}
          onChangeText={(value) => {
            setQuery(value);
            setLimit(8);
          }}
        />
      )}
      {choices && !matches.length && (
        <Text className="py-2 text-sm text-muted-foreground">일치하는 모델이 없어요.</Text>
      )}
      {choices && current && !choices.includes(current) && (
        <Text className="text-sm text-muted-foreground">
          현재 모델이 목록에 없어요. 다른 모델을 선택해 주세요.
        </Text>
      )}
      {choices?.length === 1 && choices[0] === current && (
        <Text className="text-sm text-muted-foreground">이 연결은 모델을 하나만 제공합니다.</Text>
      )}
      {matches.slice(0, limit).map((id) => (
        <Button
          key={id}
          variant={current === id ? "secondary" : "ghost"}
          className="min-h-11 justify-start rounded-xl px-3 disabled:opacity-100"
          aria-pressed={current === id}
          accessibilityLabel={current === id ? `${id} · 선택됨` : id}
          disabled={busy || current === id}
          onPress={() => select(id)}
        >
          <Text className="min-w-0 flex-1 text-sm font-medium text-foreground web:break-all">
            {id}
          </Text>
          {current === id && (
            <Text aria-hidden className="font-semibold text-chart-1">
              ✓
            </Text>
          )}
        </Button>
      ))}
      {matches.length > limit && (
        <Button variant="ghost" onPress={() => setLimit(limit + 20)}>
          모델 더 보기
        </Button>
      )}
      {!!error && (
        <Text accessibilityRole="alert" className="text-sm text-destructive">
          {error}
        </Text>
      )}
      {!!error && !choices && (
        <Button variant="outline" onPress={() => setAttempt(attempt + 1)}>
          다시 불러오기
        </Button>
      )}
    </View>
  );
}
