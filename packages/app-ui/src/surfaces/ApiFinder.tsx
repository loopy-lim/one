import { useEffect, useRef, useState, type ComponentProps } from "react";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ScrollView,
  Text,
  View,
} from "@unikit-bridge/ui/primitives";
import {
  findApis,
  metricProposal,
  operationUrl,
  parameterValue,
  publicMetrics,
  type DirectoryEntry,
} from "@one/core-client/apiDirectory";
import type { ApiProposal } from "@one/core-client/api";
import { Button, Input } from "../primitives/Controls";
import { ApiExplorer } from "./ApiExplorer";

export type AiDiscovery =
  | { kind: "proposal"; proposal: ApiProposal }
  | { kind: "findApi"; query: string }
  | { kind: "question"; message: string };

export function ApiFinder({
  query,
  onProposal,
  aiAsk,
  ...explorer
}: ComponentProps<typeof ApiExplorer> & {
  query: string;
  onProposal: (proposal: ApiProposal) => void;
  aiAsk?: (query: string) => Promise<AiDiscovery>;
}) {
  const { initial, close, subscribeBack } = explorer;
  const [address, setAddress] = useState<string | undefined>(initial || undefined);
  const [search, setSearch] = useState(query);
  const [history, setHistory] = useState<DirectoryEntry[][]>([]);
  const [operation, setOperation] = useState<Extract<DirectoryEntry, { kind: "operation" }>>();
  const [values, setValues] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(12);
  const [loading, setLoading] = useState(false);
  const [asking, setAsking] = useState(false);
  const [aiMessage, setAiMessage] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<AbortController | undefined>(undefined);
  const aiAttempt = useRef(0);
  const matches = publicMetrics(search);
  const current = history.at(-1);
  const rows = current?.filter((row) =>
    (row.kind === "provider" ? row.provider : `${row.title} ${row.url}`)
      .toLowerCase()
      .includes(filter.trim().toLowerCase()),
  );
  const url = operation && operationUrl(operation, values);
  const invalid = operation?.parameters.find(
    (name) => values[name] && !parameterValue(operation, name, values[name]),
  );

  function resetList() {
    setFilter("");
    setLimit(12);
    setError("");
    setAiMessage("");
  }
  function back() {
    if (asking) {
      aiAttempt.current += 1;
      setAsking(false);
      setError("");
    } else if (loading) {
      pending.current?.abort();
      pending.current = undefined;
      setLoading(false);
    } else if (operation) {
      setOperation(undefined);
      setValues({});
    } else if (current) {
      resetList();
      setHistory(history.slice(0, -1));
    } else close();
    return true;
  }
  useEffect(
    () => (address === undefined ? subscribeBack?.(back) : undefined),
    [address, loading, asking, operation, history, subscribeBack, close],
  );
  useEffect(
    () => () => {
      aiAttempt.current += 1;
      pending.current?.abort();
    },
    [],
  );
  async function lookup(entry?: DirectoryEntry, text = search) {
    if (pending.current) return;
    if (entry?.kind === "operation") {
      if (entry.parameters.length) {
        setOperation(entry);
        setValues({});
      } else setAddress(entry.url);
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setLoading(true);
    setError("");
    try {
      const next = await findApis(text, entry, { signal: request.signal });
      if (request.signal.aborted) return;
      resetList();
      setHistory([...history, next]);
    } catch (cause) {
      if (!request.signal.aborted)
        setError(cause instanceof Error ? cause.message : "공개 목록을 불러오지 못했어요.");
    } finally {
      if (pending.current === request) {
        pending.current = undefined;
        setLoading(false);
      }
    }
  }
  async function askAi() {
    if (!aiAsk || asking || loading || pending.current || !search.trim()) return;
    const attempt = ++aiAttempt.current;
    setAsking(true);
    setError("");
    setAiMessage("");
    try {
      const result = await aiAsk(search.trim());
      if (attempt !== aiAttempt.current) return;
      if (result.kind === "proposal") {
        onProposal(result.proposal);
        return;
      }
      if (result.kind === "findApi") {
        setSearch(result.query);
        setAsking(false);
        await lookup(undefined, result.query);
        return;
      }
      setAiMessage(result.message);
    } catch (cause) {
      if (attempt !== aiAttempt.current) return;
      setError(cause instanceof Error ? cause.message : "AI로 연결 방법을 찾지 못했어요.");
    } finally {
      if (attempt === aiAttempt.current) setAsking(false);
    }
  }
  if (address !== undefined)
    return (
      <ApiExplorer
        {...explorer}
        initial={address}
        close={initial ? close : () => setAddress(undefined)}
      />
    );
  return (
    <View className="w-full max-w-2xl min-h-0 flex-1 self-center bg-background">
      <View className="flex-row items-center gap-1 px-2 py-1">
        <Button size="icon" variant="ghost" accessibilityLabel="뒤로" onPress={back}>
          <ArrowLeftIcon className="size-5 text-foreground" />
        </Button>
        <Text accessibilityRole="heading" className="flex-1 text-lg font-semibold text-foreground">
          API 찾기
        </Text>
        <Button size="sm" variant="ghost" disabled={loading} onPress={() => setAddress("")}>
          주소 직접 입력
        </Button>
      </View>
      <ScrollView
        key={operation ? "parameters" : history.length}
        className="min-h-0 flex-1"
        keyboardShouldPersistTaps="handled"
      >
        <View className="gap-3 px-4 pb-6 pt-3">
          {!current ? (
            <>
              <Text className="text-base font-semibold text-foreground">
                어떤 데이터가 필요한가요?
              </Text>
              <Input
                accessibilityLabel="서비스 또는 지표 검색"
                placeholder="예: 원달러 환율, Spotify"
                value={search}
                editable={!loading}
                maxLength={120}
                {...{ autoCapitalize: "none", autoCorrect: false }}
                onChangeText={(value) => {
                  setSearch(value);
                  resetList();
                }}
              />
              <Text className="text-sm text-muted-foreground">
                영문 서비스 이름으로 APIs.guru의 공개 명세를 찾아요. 검색 문장은 기기에서만
                비교하고, 목록과 해당 서비스의 문서만 요청해요.
              </Text>
              <Button disabled={!search.trim() || loading || asking} onPress={() => lookup()}>
                {loading ? "명세 찾는 중…" : "공개 목록 검색"}
              </Button>
              {aiAsk && (
                <Button
                  variant="outline"
                  disabled={!search.trim() || loading || asking}
                  onPress={() => void askAi()}
                >
                  {asking ? "AI가 연결 방법 찾는 중…" : "AI로 연결 찾기"}
                </Button>
              )}
              <Text className="text-xs text-muted-foreground">
                {aiAsk
                  ? "AI로 연결 찾기는 서비스의 공개 조회 주소와 항목을 제안합니다. 조회 전 승인합니다."
                  : "AI를 연결하면 서비스 이름만으로 주소를 찾을 수 있어요. 설정 → 베타 AI 및 서버에서 연결하세요."}
              </Text>
              {!!aiMessage && <Text className="text-sm text-foreground">{aiMessage}</Text>}
              {!!error && (
                <Text accessibilityRole="alert" className="text-sm text-destructive">
                  {error}
                </Text>
              )}
              {!!matches.length && (
                <View className="gap-1 pt-2">
                  <Text className="pb-1 text-sm font-semibold text-foreground">
                    바로 연결할 수 있는 지표
                  </Text>
                  {matches.map((metric) => (
                    <Button
                      key={metric.name}
                      variant="ghost"
                      className="min-h-11 justify-start px-1"
                      disabled={loading}
                      accessibilityLabel={metric.name}
                      onPress={() => onProposal(metricProposal(metric))}
                    >
                      <Text className="min-w-0 flex-1 text-sm font-medium text-foreground">
                        {metric.name}
                      </Text>
                      <Text className="text-xs text-muted-foreground">{metric.provider}</Text>
                      <ArrowRightIcon className="size-4 text-muted-foreground" />
                    </Button>
                  ))}
                </View>
              )}
            </>
          ) : operation ? (
            <>
              <Text className="text-base font-semibold text-foreground">
                조회할 항목을 입력하세요
              </Text>
              <Text className="text-sm text-foreground web:break-all">
                GET {url ?? operation.url}
              </Text>
              <Text className="text-sm text-muted-foreground">
                주소에 들어가는 공개 값만 입력하세요. 키나 비밀번호는 넣지 마세요.
              </Text>
              {operation.parameters.map((name) => (
                <View className="gap-1" key={name}>
                  <Text className="text-sm font-medium text-foreground">{name}</Text>
                  <Input
                    accessibilityLabel={name}
                    value={values[name] ?? ""}
                    maxLength={120}
                    {...{ autoCapitalize: "none", autoCorrect: false }}
                    onChangeText={(value) => setValues({ ...values, [name]: value })}
                  />
                </View>
              ))}
              {invalid ? (
                <Text accessibilityRole="alert" className="text-sm text-destructive">
                  {invalid} 입력값을 확인하세요.{" "}
                  {operation.url.split("?")[0]!.includes(`{${invalid}}`)
                    ? "경로에는 영문, 숫자, 밑줄, 하이픈, 물결표와 첫 글자가 아닌 마침표만 쓸 수 있어요."
                    : "공백만 입력하거나 %, &, =, #, 제어 문자를 사용할 수 없어요."}
                </Text>
              ) : !url && operation.parameters.every((name) => values[name]) ? (
                <Text accessibilityRole="alert" className="text-sm text-destructive">
                  주소가 너무 길거나 지원하지 않는 형식이에요. 입력값을 줄여 보세요.
                </Text>
              ) : null}
              <Button disabled={!url} onPress={() => setAddress(url)}>
                조회 주소 확인
              </Button>
            </>
          ) : (
            <>
              <Text className="text-base font-semibold text-foreground">
                {current[0]?.kind === "provider"
                  ? "서비스 선택"
                  : current[0]?.kind === "spec"
                    ? "API 문서 선택"
                    : `${current[0]?.provider} 조회 항목`}
              </Text>
              <Text className="text-sm text-muted-foreground">
                APIs.guru의 공개 목록이에요. 서비스의 공식 주소와 필요한 권한을 확인한 뒤
                조회하세요.
              </Text>
              {current.length > 8 && (
                <Input
                  accessibilityLabel="목록 필터"
                  placeholder="이름이나 경로로 찾기"
                  value={filter}
                  onChangeText={(value) => {
                    setFilter(value);
                    setLimit(12);
                  }}
                />
              )}
              {loading && <Text className="text-sm text-muted-foreground">명세 찾는 중…</Text>}
              {!!error && (
                <Text accessibilityRole="alert" className="text-sm text-destructive">
                  {error}
                </Text>
              )}
              <View className="gap-2">
                {rows?.slice(0, limit).map((row, i) => {
                  const title = row.kind === "provider" ? row.provider : row.title;
                  const detail =
                    row.kind === "operation"
                      ? `GET ${row.url}`
                      : row.kind === "spec"
                        ? row.url.slice(row.url.indexOf("/specs/") + 7)
                        : "";
                  return (
                    <Button
                      key={i}
                      variant="secondary"
                      className="min-h-11 flex-col items-start gap-1 rounded-xl px-3"
                      disabled={loading}
                      accessibilityLabel={[title, detail].filter(Boolean).join(" · ")}
                      onPress={() => lookup(row)}
                    >
                      {!!title && (
                        <Text className="text-sm font-medium text-foreground web:break-all">
                          {title}
                        </Text>
                      )}
                      {!!detail && (
                        <Text className="text-sm text-foreground web:break-all">{detail}</Text>
                      )}
                    </Button>
                  );
                })}
                {!rows?.length && (
                  <Text className="text-sm text-muted-foreground">일치하는 항목이 없어요.</Text>
                )}
                {rows && rows.length > limit && (
                  <Button variant="ghost" onPress={() => setLimit(limit + 12)}>
                    더 보기
                  </Button>
                )}
              </View>
            </>
          )}
        </View>
      </ScrollView>
    </View>
  );
}
