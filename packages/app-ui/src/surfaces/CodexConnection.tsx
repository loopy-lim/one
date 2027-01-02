import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "../primitives/Controls";
import { RegistrationCode } from "../primitives/RegistrationCode";
import { ModelPicker } from "./ModelPicker";
import { toast } from "@unikit-bridge/ui";
import { Text, View } from "@unikit-bridge/ui/primitives";

type Ticket = { id: string; code: string; interval: number };
export interface CodexBridge {
  status(): Promise<{ state: "ready"; model: string } | { state: "off" | "expired" | "locked" }>;
  models(): Promise<string[]>;
  selectModel(id: string): Promise<void>;
  begin(): Promise<Ticket>;
  cancel(id: string): Promise<void>;
  poll(id: string): Promise<boolean>;
  disconnect(): Promise<void>;
  generate(prompt: string): Promise<string>;
}

function useLogin(bridge?: CodexBridge, open?: (url: string) => Promise<unknown>) {
  const [session, setSession] = useState(0);
  const [model, setModel] = useState("");
  const [savingModel, setSavingModel] = useState(false);
  const [status, setStatus] = useState<
    "loading" | "off" | "ready" | "pending" | "failed" | "expired" | "locked"
  >("loading");
  const [ticket, setTicket] = useState<Ticket>();
  const [error, setError] = useState("");
  async function check() {
    if (!bridge) return;
    try {
      const current = await bridge.status();
      setModel(current.state === "ready" ? current.model : "");
      setStatus(current.state);
    } catch {
      setStatus("failed");
    }
  }
  useEffect(() => {
    void check();
  }, [bridge]);
  useEffect(() => {
    if (!bridge || !ticket) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      if (!bridge || !ticket || !active) return;
      try {
        const done = await bridge.poll(ticket.id);
        if (!active) return;
        if (!done) {
          timer = setTimeout(poll, ticket.interval);
          return;
        }
        setSession((value) => value + 1);
        await check();
        setTicket(undefined);
        setError("");
        toast.success("Codex에 연결했습니다.");
      } catch (cause) {
        if (!active) return;
        setTicket(undefined);
        setError(String(cause));
        await bridge.cancel(ticket.id).catch(() => {});
        await check();
      }
    }
    timer = setTimeout(poll, ticket.interval);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [bridge, ticket]);
  if (!bridge || !open) return;
  async function connect() {
    if (!bridge || (status !== "off" && status !== "expired")) return;
    setStatus("pending");
    setError("");
    try {
      setTicket(await bridge.begin());
    } catch (cause) {
      await check();
      setError(String(cause));
    }
  }
  async function disconnect() {
    if (!bridge) return;
    setStatus("loading");
    setError("");
    setTicket(undefined);
    try {
      if (ticket) await bridge.cancel(ticket.id);
      await bridge.disconnect();
      setModel("");
      setStatus("off");
    } catch {
      setStatus("failed");
    }
  }
  async function selectModel(id: string) {
    if (!bridge || savingModel || status !== "ready") return;
    setSavingModel(true);
    try {
      await bridge.selectModel(id);
      setModel(id);
    } finally {
      setSavingModel(false);
    }
  }
  return {
    bridge,
    status,
    session,
    ticket,
    error,
    connect,
    disconnect,
    check,
    open,
    model,
    savingModel,
    selectModel,
  };
}
const Context = createContext<ReturnType<typeof useLogin>>(undefined);
export const useCodex = () => useContext(Context);
export function CodexProvider({
  bridge,
  open,
  children,
}: {
  bridge?: CodexBridge;
  open?: (url: string) => Promise<unknown>;
  children: ReactNode;
}) {
  const login = useLogin(bridge, open);
  return <Context.Provider value={login}>{children}</Context.Provider>;
}
export function CodexModelPicker({
  login,
  busy,
  close,
}: {
  login: NonNullable<ReturnType<typeof useLogin>>;
  busy: boolean;
  close: () => void;
}) {
  return (
    <ModelPicker
      current={login.model}
      busy={busy || login.savingModel}
      load={() => login.bridge.models()}
      onFailure={login.check}
      choose={async (id) => {
        await login.selectModel(id);
        close();
      }}
    />
  );
}

export function CodexConnection({ busy }: { busy: boolean }) {
  const login = useCodex();
  const [choosing, setChoosing] = useState(false);
  if (!login) return null;
  const { status, ticket, error } = login;
  return (
    <View className="w-full gap-2 rounded-2xl border border-border bg-card p-4">
      <Text className="text-base font-semibold text-foreground">
        Codex · ChatGPT {status === "ready" ? "연결됨" : ""}
      </Text>
      {status === "loading" ? (
        <Text>연결 확인 중…</Text>
      ) : status === "failed" ? (
        <Button onPress={() => void login.check()}>연결 다시 확인</Button>
      ) : status === "locked" ? (
        <>
          <Text>기기 인증을 열 수 없습니다.</Text>
          <Button onPress={() => void login.disconnect()}>이 기기에서 연결 해제</Button>
        </>
      ) : status === "pending" ? (
        ticket ? (
          <>
            <Text className="text-sm text-foreground">
              OpenAI에서 아래 코드를 입력하고 승인한 뒤 돌아오세요. 다른 사람에게 코드를 보내지
              마세요.
            </Text>
            <Text className="text-xs text-muted-foreground">
              https://auth.openai.com/codex/device
            </Text>
            <RegistrationCode
              key={ticket.id}
              code={ticket.code}
              open={() => login.open("https://auth.openai.com/codex/device")}
            />
            <Button variant="ghost" onPress={() => void login.disconnect()}>
              로그인 취소
            </Button>
          </>
        ) : (
          <Text>기기 코드 요청 중…</Text>
        )
      ) : (
        <>
          <Text className="text-sm text-muted-foreground">
            요청·최근 대화·지표명·위젯 설정을 OpenAI로 보냅니다. 계정의 Codex 한도를 사용합니다.
          </Text>
          {status === "expired" && (
            <>
              <Text>인증이 만료되었습니다. 다시 로그인하세요.</Text>
              <Button variant="ghost" onPress={() => void login.disconnect()}>
                Codex 사용 중지
              </Button>
            </>
          )}
          {status === "ready" ? (
            <>
              <Button
                variant="secondary"
                disabled={busy || login.savingModel}
                aria-expanded={choosing}
                onPress={() => setChoosing(!choosing)}
              >
                {choosing ? "모델 목록 닫기" : `모델 변경: ${login.model}`}
              </Button>
              {choosing && (
                <CodexModelPicker
                  key={login.session}
                  login={login}
                  busy={busy}
                  close={() => setChoosing(false)}
                />
              )}
              <Button
                disabled={busy || login.savingModel}
                variant="outline"
                onPress={() => void login.disconnect()}
              >
                이 기기에서 연결 해제
              </Button>
            </>
          ) : (
            <Button disabled={busy} onPress={() => void login.connect()}>
              ChatGPT로 로그인
            </Button>
          )}
        </>
      )}
      {!!error && <Text className="text-sm text-destructive">{error}</Text>}
    </View>
  );
}
