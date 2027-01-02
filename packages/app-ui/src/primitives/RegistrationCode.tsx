import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Text, View } from "@unikit-bridge/ui/primitives";
import { Button } from "./Controls";

export type CopyRegistration = (value: string) => Promise<void>;
export const RegistrationClipboard = createContext<CopyRegistration | undefined>(undefined);

type Registration =
  | { code: string; open?: () => Promise<unknown>; address?: never }
  | { address: string; code?: never; open?: never };

export function RegistrationCode({ code, address, open }: Registration) {
  const copy = useContext(RegistrationClipboard);
  const [notice, setNotice] = useState("");
  const [copyFailed, setCopyFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  async function transfer(launch: boolean) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      if (copy && !(launch && copyFailed)) {
        try {
          await copy(code ?? address);
        } catch {
          setCopyFailed(true);
          setNotice("복사하지 못했어요. 표시된 값을 직접 입력해 주세요.");
          return;
        }
        if (!active.current) return;
        setCopyFailed(false);
        setNotice(code ? "코드를 복사했어요." : "주소를 복사했어요.");
      }
      if (launch && open) await open();
    } catch {
      setNotice("브라우저를 열 수 없어요. 표시된 주소를 직접 열어 주세요.");
    } finally {
      if (active.current) setBusy(false);
    }
  }
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap items-center gap-2">
        <Text
          accessibilityLabel={code?.split("").join(" ")}
          className={
            code
              ? "max-w-full text-xl font-bold text-foreground"
              : "max-w-full text-sm text-foreground"
          }
        >
          {code ?? address}
        </Text>
        {copy && (
          <Button size="sm" variant="outline" disabled={busy} onPress={() => transfer(false)}>
            {code ? "코드 복사" : "주소 복사"}
          </Button>
        )}
      </View>
      {open && (
        <Button disabled={busy} onPress={() => transfer(true)}>
          {copy && !copyFailed ? "코드 복사 후 열기" : "승인 페이지 열기"}
        </Button>
      )}
      {!!notice && (
        <Text accessibilityRole="alert" className="text-sm text-foreground">
          {notice}
        </Text>
      )}
    </View>
  );
}
