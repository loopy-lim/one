import { useState } from "react";
import { Button, Input } from "../primitives/Controls";
import { Field, FieldLabel, Switch } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { CredentialField } from "./Security";
import type { CompilerSettings } from "@one/core-client/contract";
import { apiScope, isProtected, OPENROUTER } from "@one/core-client/security";
import { saveUsage } from "@one/core-client/usage";
import { describeSyncedSource } from "../sourceText";
import type { Engine } from "../useEngine";
import type { SourceSyncController } from "../useSourceSync";

export function UsageSource({
  engine,
  sync,
  ai,
}: {
  engine: Engine;
  sync: SourceSyncController;
  ai?: CompilerSettings;
}) {
  const reusableKey =
    engine.snapshot?.credentials[OPENROUTER] ??
    (ai && apiScope(ai.baseUrl) === OPENROUTER && isProtected(ai.apiKey) ? ai.apiKey : undefined);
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
  const decimal = (text: string) =>
    /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text.trim()) && Number.isFinite(Number(text));
  const invalidCost = !!cost.trim() && !decimal(cost);
  const invalidRemaining = !!remaining.trim() && (!decimal(remaining) || Number(remaining) > 100);
  const valid = manual
    ? !!cost.trim() && !!remaining.trim() && !invalidCost && !invalidRemaining
    : !!token.trim();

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
    if (await mutate(() => saveUsage(client, input), "사용량을 기록했습니다.")) close();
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
            {!settings?.token && (
              <Button
                size="sm"
                variant={connected ? "outline" : "default"}
                className="h-11 rounded-xl"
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
            {
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onPress={() => {
                  setToken(settings?.token ?? "");
                  setAuto(settings?.token ? settings.autoSync : false);
                  setEditor("router");
                }}
              >
                {settings?.token ? "설정" : reusableKey ? "다른 키 입력" : "OpenRouter 연결"}
              </Button>
            }
            {!connected && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                accessibilityLabel="API 사용량 샘플 연결"
                onPress={() =>
                  mutate(
                    () => client.connectSource({ source: "usage", seedDays: 7 }),
                    "샘플을 연결했습니다.",
                  )
                }
              >
                샘플 연결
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
      {!editor && reusableKey && !settings?.token && (
        <View className="gap-2 rounded-lg bg-muted p-4">
          <Text className="font-semibold text-foreground">저장한 OpenRouter 키로 연결</Text>
          <Text className="text-sm text-muted-foreground">
            저장된 인증으로 일일 비용과 잔여 한도를 조회하고 앱과 홈 위젯에서 자동으로 갱신합니다.
            지출 한도가 있는 키가 필요합니다. 연결하면 샘플과 직접 입력한 사용량 기록을 대체합니다.
          </Text>
          <Button
            disabled={busy}
            onPress={() =>
              mutate(
                () => saveUsage(client, { token: reusableKey, autoSync: true }),
                "OpenRouter를 연결했습니다.",
              )
            }
          >
            동의하고 자동 연결
          </Button>
        </View>
      )}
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
              {(invalidCost || invalidRemaining) && (
                <Text accessibilityRole="alert" className="text-sm text-destructive">
                  {invalidCost
                    ? "비용은 0 이상의 숫자로 입력하세요."
                    : "남은 한도는 0부터 100 사이로 입력하세요."}
                </Text>
              )}
            </>
          ) : (
            <>
              <Text className="text-xs text-muted-foreground">
                지출 한도가 설정된 OpenRouter 키로 하루 비용과 키별 잔여율을 조회합니다. 키는
                기기에서 암호화해 저장하며 OpenRouter에만 보냅니다. 키를 바꾸거나 해제하면 기존 키의
                기록이 삭제됩니다.
              </Text>
              <CredentialField
                label="OpenRouter API 키"
                value={token}
                saved={settings?.token}
                onChange={setToken}
                placeholder="발급받은 API 키"
              />
              <View className="flex-row items-center justify-between gap-3">
                <Text className="min-w-0 flex-1 text-sm text-foreground">자동 동기화</Text>
                <Switch
                  className="h-6 w-10 px-1"
                  accessibilityLabel="OpenRouter 자동 동기화"
                  checked={auto}
                  onCheckedChange={setAuto}
                />
              </View>
            </>
          )}
          <View className="flex-row flex-wrap gap-2">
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
