import { useState } from "react";
import { Button, Card, CardContent, Field, FieldLabel, Input } from "@unikit-bridge/ui";
import { ChevronRightIcon, Pressable, Text, View } from "@unikit-bridge/ui/primitives";
import { connections } from "@one/core-client/connections";
import { apiScope, isProtected, unavailable } from "@one/core-client/security";
import type { AppSnapshot, CompilerSettings } from "@one/core-client/contract";
import type { Engine } from "../useEngine";

export function CredentialField({
  label,
  value,
  onChange,
  saved,
  available,
  placeholder,
  optional = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  saved?: string;
  available?: string;
  placeholder?: string;
  optional?: boolean;
}) {
  const stored = isProtected(value);
  return (
    <Field>
      <FieldLabel>
        {value === unavailable
          ? `${label} · 보안 저장소를 열 수 없습니다. 키를 다시 등록하세요.`
          : stored
            ? `${label} · 저장된 인증 사용 중`
            : label}
      </FieldLabel>
      {optional && stored && (
        <Button variant="outline" size="sm" onPress={() => onChange("")}>
          이 연결에서 키 제거
        </Button>
      )}
      <Input
        accessibilityLabel={label}
        secureTextEntry
        {...{ autoCapitalize: "none", autoCorrect: false }}
        value={stored ? "" : value}
        onChangeText={(text) => onChange(text || (optional ? "" : saved || ""))}
        placeholder={stored ? "교체할 때만 새 키를 입력하세요" : placeholder}
      />
      {!value && available && isProtected(available) && (
        <Button size="sm" variant="outline" onPress={() => onChange(available)}>
          저장된 인증 사용
        </Button>
      )}
    </Field>
  );
}

export function securityEntries(snapshot: AppSnapshot, ai?: CompilerSettings) {
  const entries = [
    { id: "ai", name: "AI 연결", credential: ai?.apiKey ?? "", scope: apiScope(ai?.baseUrl ?? "") },
  ];
  for (const [id, provider] of connections) {
    const settings = snapshot.sourceSettings.find((source) => source.source === id);
    entries.push({
      id,
      name: provider.label,
      credential: settings?.token ?? "",
      scope: provider.scope,
    });
  }
  return entries;
}

export function Security({
  engine,
  entries,
  open,
}: {
  engine: Engine;
  entries: ReturnType<typeof securityEntries>;
  open: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [address, setAddress] = useState("");
  const [secret, setSecret] = useState("");
  const [remove, setRemove] = useState("");
  const saved = engine.snapshot?.credentials ?? {};
  const scope = apiScope(address);
  const presets = new Map(
    [...connections.values()].map((provider) => [provider.scope, provider.label]),
  );
  presets.set("https://api.openai.com/v1", "OpenAI");
  function close() {
    setSecret("");
    setAddress("");
    setEditing(false);
    setRemove("");
  }
  async function save(target: string, credential: string) {
    const result = await engine.mutate(
      () => engine.client.setCredential({ scope: target, credential }),
      credential ? "인증을 암호화해 저장했습니다." : "인증을 삭제했습니다.",
    );
    if (result) close();
  }
  return (
    <View className="gap-4">
      <View className="flex-row items-center justify-between gap-2">
        <Text className="text-xl font-semibold text-foreground">보안</Text>
        {!editing && (
          <Button
            size="sm"
            onPress={() => {
              close();
              setEditing(true);
            }}
          >
            API 키 등록
          </Button>
        )}
      </View>
      <Text className="text-sm text-muted-foreground">
        키는 기기에서 암호화하며, 등록한 API 주소와 일치하는 연결에서만 사용할 수 있습니다.
        등록만으로 요청을 보내지 않습니다.
      </Text>
      {editing && (
        <Card>
          <CardContent className="gap-3">
            <View className="flex-row flex-wrap gap-2">
              {[...presets].map(([url, label]) => (
                <Button
                  key={url}
                  size="sm"
                  variant={scope === url ? "default" : "outline"}
                  onPress={() => {
                    if (scope !== url) setSecret("");
                    setAddress(url);
                  }}
                >
                  {label}
                </Button>
              ))}
            </View>
            <Field>
              <FieldLabel>API 기본 주소</FieldLabel>
              <Input
                accessibilityLabel="API 기본 주소"
                value={address}
                onChangeText={(text) => {
                  setAddress(text);
                  setSecret("");
                }}
                placeholder="https://api.example.com/v1"
              />
            </Field>
            <CredentialField
              label="API 키"
              value={secret}
              onChange={setSecret}
              placeholder="발급받은 키를 입력하세요"
            />
            {saved[scope] && (
              <Text className="text-sm text-muted-foreground">
                기존 인증을 교체합니다. 사용 중인 인증은 연결을 먼저 해제하세요.
              </Text>
            )}
            <View className="flex-row gap-2">
              <Button
                disabled={engine.busy || !scope || !secret.trim()}
                onPress={() => save(scope, secret)}
              >
                {saved[scope] ? "인증 교체" : "암호화해 저장"}
              </Button>
              <Button variant="outline" onPress={close}>
                취소
              </Button>
            </View>
          </CardContent>
        </Card>
      )}
      {Object.entries(saved).map(([url, credential]) => {
        const used = entries.filter((entry) => entry.credential === credential);
        if (
          Object.values(engine.snapshot?.apiConnections ?? {}).some(
            (record) =>
              record.credentialScope === url ||
              (record.sealedInputs && JSON.parse(record.sealedInputs).includes(credential)),
          )
        )
          used.push({ id: "api", name: "API 위젯", credential, scope: url });
        return (
          <Card key={url} className="py-4">
            <CardContent className="gap-2">
              <Text className="font-semibold text-foreground">
                {presets.get(url) ?? "사용자 지정 API"}
              </Text>
              <Text className="text-xs text-muted-foreground">{url}</Text>
              {used.length ? (
                <Text className="text-sm text-muted-foreground">
                  {used.map((entry) => entry.name).join(" · ")}에서 사용 중 · 연결 해제 후 삭제 가능
                </Text>
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {remove === url ? (
                    <>
                      <Button size="sm" disabled={engine.busy} onPress={() => save(url, "")}>
                        인증 삭제 확인
                      </Button>
                      <Button size="sm" variant="outline" onPress={() => setRemove("")}>
                        취소
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onPress={() => {
                          close();
                          setAddress(url);
                          setEditing(true);
                        }}
                      >
                        교체
                      </Button>
                      <Button size="sm" variant="ghost" onPress={() => setRemove(url)}>
                        삭제
                      </Button>
                    </>
                  )}
                </View>
              )}
            </CardContent>
          </Card>
        );
      })}
      <Text className="text-sm font-semibold text-foreground">연결 관리</Text>
      <Card className="py-1">
        <CardContent className="px-0">
          {entries.map(({ id, name, credential, scope }) => (
            <Pressable
              key={id}
              accessibilityRole="button"
              accessibilityLabel={`${name} 인증 관리`}
              onPress={() => open(id)}
              className="flex-row items-center gap-3 px-4 py-4"
            >
              <Text className="min-w-0 flex-1 text-sm font-semibold text-foreground">{name}</Text>
              <Text className="text-xs text-muted-foreground">
                {credential ? "인증 사용 중" : saved[scope] ? "저장된 인증 사용 가능" : "연결하기"}
              </Text>
              <ChevronRightIcon className="size-4 text-muted-foreground" />
            </Pressable>
          ))}
        </CardContent>
      </Card>
      <Text className="text-xs text-muted-foreground">
        사용자 지정 주소는 해당 API를 지원하는 연결에서 사용하세요. 위젯에는 키를 전달하지 않습니다.
      </Text>
    </View>
  );
}
