import { useState } from "react";
import { Button, Field, FieldLabel, Input, Switch } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { saveUsage } from "@one/core-client/usage";
import { describeSyncedSource } from "../sourceText";
import type { Engine } from "../useEngine";
import type { SourceSyncController } from "../useSourceSync";

export function UsageSource({ engine, sync }: { engine: Engine; sync: SourceSyncController }) {
  const { client, snapshot, mutate } = engine;
  const settings = snapshot?.sourceSettings.find((s) => s.source === "usage");
  const connected = snapshot?.sources.some((m) => m.source === "usage" && m.connected);
  const mode = !connected
    ? "연결 안 됨"
    : !settings?.realData
      ? "샘플"
      : settings.token
        ? "OpenRouter"
        : "직접 입력";
  const [editor, setEditor] = useState<"manual" | "router">();
  const [cost, setCost] = useState("");
  const [remaining, setRemaining] = useState("");
  const [token, setToken] = useState("");
  const [auto, setAuto] = useState(false);
  const busy = engine.busy || !!sync.syncing;
  const manual = editor === "manual";
  const valid = manual ? !!cost.trim() && !!remaining.trim() : !!token.trim();

  function close() {
    setEditor(undefined);
    setToken("");
    setCost("");
    setRemaining("");
  }

  async function save() {
    const input = manual
      ? { cost: Number(cost.trim()), remaining: Number(remaining.trim()) }
      : { token, autoSync: auto };
    if (
      await mutate(
        () => saveUsage(client, input),
        "사용량을 기록했습니다. 인박스와 보드에서 확인하세요.",
      )
    )
      close();
  }

  async function disconnect() {
    await client.updateSourceSettings({
      source: "usage",
      realData: false,
      account: "",
      repos: [],
      token: "",
      autoSync: false,
      syncDays: 1,
    });
    return client.disconnectSource({ source: "usage" });
  }

  return (
    <View className="gap-2.5">
      <View className="flex-row flex-wrap items-center justify-between gap-3">
        <View className="gap-0.5">
          <Text className="text-sm font-semibold text-foreground">API 비용 · AI 잔여 한도</Text>
          <Text className="text-xs text-muted-foreground">{mode}</Text>
        </View>
        {!editor && (
          <View className="flex-row flex-wrap gap-2">
            {!connected && (
              <Button
                size="sm"
                disabled={busy}
                accessibilityLabel="API 사용량 샘플 연결"
                onPress={() =>
                  mutate(
                    () => client.connectSource({ source: "usage", seedDays: 7 }),
                    "사용량 샘플을 연결했습니다. 인박스에서 두 카드를 확인하세요.",
                  )
                }
              >
                샘플 연결
              </Button>
            )}
            {!settings?.token && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onPress={() => setEditor("manual")}
              >
                직접 입력
              </Button>
            )}
            {settings?.token && (
              <Button size="sm" disabled={busy} onPress={() => sync.sync("usage")}>
                동기화
              </Button>
            )}
            {(!settings?.realData || settings.token) && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onPress={() => {
                  setToken(settings?.token ?? "");
                  setAuto(!!settings?.token && settings.autoSync);
                  setEditor("router");
                }}
              >
                {settings?.token ? "설정" : "OpenRouter 연결"}
              </Button>
            )}
            {connected && (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onPress={() => mutate(disconnect, "사용량 연결을 해제했습니다.")}
              >
                연결 해제
              </Button>
            )}
          </View>
        )}
      </View>
      {settings?.lastSyncAt && (
        <Text className="text-xs text-muted-foreground">{describeSyncedSource(settings)}</Text>
      )}
      {editor && (
        <View className="gap-3 rounded-lg border border-border bg-muted p-3">
          {manual ? (
            <>
              <Text className="text-xs text-muted-foreground">
                서비스 사용량 화면에서 확인한 두 값을 입력하세요. 같은 날(UTC) 다시 저장하면 이전
                값을 교체합니다.
              </Text>
              <Field>
                <FieldLabel>하루 API 비용 (USD)</FieldLabel>
                <Input
                  accessibilityLabel="하루 API 비용"
                  inputMode="decimal"
                  placeholder="3.42"
                  value={cost}
                  onChangeText={setCost}
                />
              </Field>
              <Field>
                <FieldLabel>남은 AI 한도 (%)</FieldLabel>
                <Input
                  accessibilityLabel="남은 AI 한도"
                  inputMode="decimal"
                  placeholder="68"
                  value={remaining}
                  onChangeText={setRemaining}
                />
              </Field>
            </>
          ) : (
            <>
              <Text className="text-xs text-muted-foreground">
                지출 한도가 설정된 OpenRouter 키로 하루 비용과 키별 잔여율을 조회합니다. 키는 기기
                DB에 저장하며 OpenRouter에만 보냅니다. 키를 바꾸거나 해제하면 기존 키의 기록이
                삭제됩니다.
              </Text>
              <Field>
                <FieldLabel>OpenRouter API 키</FieldLabel>
                <Input
                  accessibilityLabel="OpenRouter API 키"
                  value={token}
                  secureTextEntry
                  onChangeText={setToken}
                />
              </Field>
              <View className="flex-row items-center justify-between gap-3">
                <Text className="text-sm text-foreground">앱과 홈 위젯에서 자동 동기화</Text>
                <Switch
                  accessibilityLabel="OpenRouter 자동 동기화"
                  checked={auto}
                  onCheckedChange={setAuto}
                />
              </View>
            </>
          )}
          <View className="flex-row gap-2">
            <Button size="sm" disabled={busy || !valid} onPress={save}>
              {manual ? "기록 저장" : "조회하고 연결"}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onPress={close}>
              취소
            </Button>
          </View>
        </View>
      )}
    </View>
  );
}
