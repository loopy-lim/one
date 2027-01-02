import { useEffect, useRef, useState } from "react";
import { ArrowLeftIcon, ScrollView, Text, View } from "@unikit-bridge/ui/primitives";
import {
  apiAddress,
  discoverApi,
  type Discovery,
  type DiscoveryAuth,
} from "@one/core-client/discovery";
import { parsePlan } from "@one/core-client/api";
import type { HydratedArtifact } from "@one/core-client/contract";
import { Button, Input } from "../primitives/Controls";
import type { Engine } from "../useEngine";
import { RefreshInterval, reductions, type ApiDraft } from "./ApiPermission";
import { CredentialField } from "./Security";

const authorizations = [
  ["none", "없음"],
  ["bearer", "Bearer"],
  ["x-api-key", "x-api-key"],
] as const;
type Data = Extract<Discovery, { kind: "data" }>;

export function ApiExplorer({
  engine,
  initial,
  close,
  subscribeBack,
  onPreview,
}: {
  engine: Engine;
  initial: string;
  close: () => void;
  subscribeBack?: (handler: () => boolean) => () => void;
  onPreview: (item: HydratedArtifact, api: ApiDraft) => void;
}) {
  const [url, setUrl] = useState(initial);
  const [auth, setAuth] = useState<DiscoveryAuth>("none");
  const [key, setKey] = useState("");
  const [result, setResult] = useState<Discovery>();
  const [catalog, setCatalog] = useState<{
    document: Extract<Discovery, { kind: "document" }>;
    url: string;
    search: string;
    limit: number;
  }>();
  const [reading, setReading] = useState<Data["readings"][number]>();
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [minutes, setMinutes] = useState(0);
  const [search, setSearch] = useState("");
  const [limit, setLimit] = useState(16);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | undefined>(undefined);
  const address = apiAddress(url);
  const saved = address && engine.snapshot?.credentials[address.baseUrl];
  const busy = loading || engine.busy;
  function changeAddress(next: string) {
    setUrl(next);
    setKey("");
    setError("");
    setResult(undefined);
    setSearch("");
    setLimit(16);
  }
  function back() {
    request.current?.abort();
    setError("");
    if (reading) setReading(undefined);
    else if (result) changeAddress(url);
    else if (catalog) {
      setUrl(catalog.url);
      setKey("");
      setAuth("none");
      setResult(catalog.document);
      setSearch(catalog.search);
      setLimit(catalog.limit);
      setCatalog(undefined);
    } else close();
    return true;
  }
  useEffect(() => subscribeBack?.(back), [subscribeBack, reading, result, url, close, catalog]);
  useEffect(() => () => request.current?.abort(), []);
  async function inspect() {
    if (request.current || busy || !address) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    setLoading(true);
    try {
      const next = await discoverApi(url, auth, key, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setKey("");
      setResult(next);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(cause instanceof Error ? cause.message : "API 주소와 인증을 확인하세요.");
    } finally {
      request.current = undefined;
      setLoading(false);
    }
  }
  async function preview() {
    if (result?.kind !== "data" || !reading || busy || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setError("");
    try {
      const plan = parsePlan({
        ...result.plan,
        field: reading.field,
        reduce: reading.reduce,
        name,
        unit: unit.trim(),
        intervalMinutes: minutes,
      });
      const recipeJson = JSON.stringify({
        title: plan.name,
        metric: "$api",
        aggregation: "latest",
        days: 7,
        chart: "stat",
      });
      const draft = {
        recipeJson,
        planJson: JSON.stringify(plan),
        value: reading.value,
        credential: result.credential,
      };
      await engine.run(
        () => engine.client.apiWidget({ ...draft, apply: false }),
        (item) => {
          if (!controller.signal.aborted) onPreview(item, draft);
        },
        true,
      );
    } catch {
      setError("이름과 단위를 확인하세요.");
    } finally {
      request.current = undefined;
    }
  }
  const query = search.trim().toLowerCase();
  const rows =
    result?.kind === "document"
      ? result.endpoints.filter((row) => row.url.toLowerCase().includes(query))
      : (result?.readings.filter((row) => row.field.toLowerCase().includes(query)) ?? []);
  return (
    <View className="w-full max-w-2xl min-h-0 flex-1 self-center bg-background">
      <View className="flex-row items-center gap-1 px-2 py-1">
        <Button size="icon" variant="ghost" accessibilityLabel="뒤로" onPress={back}>
          <ArrowLeftIcon className="size-5 text-foreground" />
        </Button>
        <Text accessibilityRole="heading" className="flex-1 text-lg font-semibold text-foreground">
          API 연결
        </Text>
        {(result || catalog) && (
          <Button variant="ghost" onPress={close} size="sm">
            취소
          </Button>
        )}
      </View>
      <ScrollView
        key={reading ? "selected" : (result?.kind ?? "start")}
        className="min-h-0 flex-1"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-4 px-4 pb-6 pt-3">
          {!result ? (
            <>
              <View className="gap-2">
                <Text className="text-base font-semibold text-foreground">
                  JSON 또는 OpenAPI 주소
                </Text>
                <Input
                  accessibilityLabel="API 주소"
                  placeholder="https://api.example.com/data"
                  value={url}
                  inputMode="url"
                  {...{ autoCapitalize: "none", autoCorrect: false }}
                  onChangeText={changeAddress}
                  editable={!loading}
                />
                <Text className="text-sm text-muted-foreground">
                  키는 주소에서 빼고 아래에 입력하세요. 주소와 응답은 AI에 보내지 않아요.
                </Text>
              </View>
              <View className="gap-2">
                <Text className="text-sm font-medium text-foreground">인증 방식</Text>
                <View className="flex-row flex-wrap gap-2">
                  {authorizations.map(([id, label]) => (
                    <Button
                      key={id}
                      disabled={busy}
                      variant={auth === id ? "default" : "outline"}
                      aria-pressed={auth === id}
                      onPress={() => {
                        setAuth(id);
                        setKey("");
                        setError("");
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </View>
                {auth !== "none" &&
                  (saved ? (
                    <Button
                      variant="outline"
                      disabled={busy}
                      onPress={() => setKey(key ? "" : saved)}
                    >
                      {key ? "저장된 인증 선택됨" : "저장된 인증 사용"}
                    </Button>
                  ) : (
                    <CredentialField
                      label="읽기 전용 API 키"
                      value={key}
                      onChange={setKey}
                      placeholder="키 입력"
                    />
                  ))}
              </View>
              <Text className="text-sm text-muted-foreground web:break-all">
                {address
                  ? `GET ${address.baseUrl}${address.path}`
                  : url
                    ? "공개 HTTPS 주소와 쿼리를 확인하세요."
                    : "조회할 주소를 입력하세요."}
              </Text>
              <Button
                disabled={busy || !address || (auth !== "none" && !key.trim())}
                onPress={inspect}
              >
                {loading ? "조회 중…" : "한 번 조회"}
              </Button>
            </>
          ) : reading ? (
            <>
              <View className="gap-1 rounded-xl bg-muted p-4">
                <Text className="text-xs text-muted-foreground web:break-all">{url}</Text>
                <Text className="text-sm text-foreground web:break-all">
                  {reading.field}
                  {reading.reduce !== "single" ? ` · ${reductions[reading.reduce]}` : ""}
                </Text>
                <Text className="text-2xl font-semibold text-foreground">
                  {reading.value} {unit}
                </Text>
              </View>
              {reading.reduce !== "single" && (
                <View className="flex-row flex-wrap gap-2">
                  {(["sum", "avg", "min", "max"] as const).map((reduce) => {
                    const value = reading.options[reduce];
                    return (
                      value !== undefined && (
                        <Button
                          key={reduce}
                          variant={reading.reduce === reduce ? "default" : "outline"}
                          size="sm"
                          aria-pressed={reading.reduce === reduce}
                          onPress={() => setReading({ ...reading, reduce, value })}
                        >
                          {reductions[reduce]}
                        </Button>
                      )
                    );
                  })}
                </View>
              )}
              <View className="gap-1">
                <Text className="text-sm font-medium text-foreground">위젯 이름</Text>
                <Input
                  accessibilityLabel="위젯 이름"
                  value={name}
                  maxLength={40}
                  onChangeText={setName}
                />
              </View>
              <View className="gap-1">
                <Text className="text-sm font-medium text-foreground">단위 (선택)</Text>
                <Input
                  accessibilityLabel="단위"
                  value={unit}
                  maxLength={16}
                  placeholder="예: kWh, 원, %"
                  onChangeText={setUnit}
                />
              </View>
              <RefreshInterval minutes={minutes} setMinutes={setMinutes} busy={busy} />
              <Text className="text-xs text-muted-foreground">
                보드에 추가하면 연결과 선택한 값을 저장해요.
                {auth !== "none" ? " 키는 기기에 암호화해요." : ""}
                {minutes ? " 앱 실행과 홈 위젯 갱신 시 조회하며 API 비용이 발생할 수 있어요." : ""}
              </Text>
              <Button disabled={!name.trim() || busy} onPress={preview}>
                위젯 미리보기
              </Button>
            </>
          ) : (
            <>
              <View className="gap-1">
                <Text className="text-base font-semibold text-foreground">
                  {result.kind === "document" ? "어떤 주소를 조회할까요?" : "어떤 값을 표시할까요?"}
                </Text>
                <Text className="text-sm text-muted-foreground web:break-all">
                  {result.kind === "document"
                    ? "주소를 선택한 뒤 인증과 조회를 따로 승인하세요."
                    : url}
                </Text>
              </View>
              {(result.kind === "data" ? result.readings : result.endpoints).length > 8 && (
                <Input
                  accessibilityLabel="항목 검색"
                  placeholder="항목 검색"
                  value={search}
                  onChangeText={(text) => {
                    setSearch(text);
                    setLimit(16);
                  }}
                />
              )}
              <View className="gap-1">
                {rows.slice(0, limit).map((row) =>
                  "url" in row ? (
                    <Button
                      key={row.path}
                      variant="secondary"
                      accessibilityLabel={`GET ${row.path}`}
                      className="items-start flex-col gap-1 rounded-xl"
                      onPress={() => {
                        if (result.kind === "document")
                          setCatalog({ document: result, url, search, limit });
                        changeAddress(row.url);
                        setAuth("none");
                      }}
                    >
                      <Text className="text-xs text-muted-foreground web:break-all">
                        GET {row.url.slice(0, -row.path.length)}
                      </Text>
                      <Text className="text-sm font-medium text-foreground web:break-all">
                        {row.path}
                      </Text>
                    </Button>
                  ) : (
                    <Button
                      key={row.field}
                      variant="secondary"
                      className="justify-between gap-2 rounded-xl"
                      accessibilityLabel={row.field}
                      onPress={() => {
                        setReading(row);
                        setName(
                          row.field
                            .split(".")
                            .filter((part) => part !== "*")
                            .at(-1)
                            ?.slice(0, 40) || "합계",
                        );
                        setUnit("");
                        setMinutes(0);
                      }}
                    >
                      <Text className="min-w-0 flex-1 text-sm text-foreground web:break-all">
                        {row.field}
                      </Text>
                      <Text className="text-sm font-semibold text-foreground">
                        {reductions[row.reduce]} {row.value}
                      </Text>
                    </Button>
                  ),
                )}
                {!rows.length && (
                  <Text className="text-sm text-muted-foreground">일치하는 항목이 없어요.</Text>
                )}
                {rows.length > limit && (
                  <Button variant="ghost" onPress={() => setLimit(limit + 16)}>
                    더 보기
                  </Button>
                )}
              </View>
            </>
          )}
          {!!error && (
            <Text accessibilityRole="alert" className="text-sm text-destructive">
              {error}
            </Text>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
