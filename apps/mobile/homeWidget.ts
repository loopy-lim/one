import { useEffect } from "react";
import { AppState, Linking, NativeModules, ToastAndroid, Platform } from "react-native";
import { quickLog, refreshHomeWidget, type HomeWidget } from "@one/core-client/homeWidget";
import { localTodayIso } from "@one/core-client/daily";
import { createReactNativeOneClient } from "@one/core-client/react-native";

const native: HomeWidget = NativeModules.OneWidget;
const changed = new Set<() => void>();

export const homeWidget: HomeWidget = {
  onDisplayError() {
    if (Platform.OS === "android")
      ToastAndroid.show("기록은 저장됐어요. 홈 화면만 새로고침해 주세요.", ToastAndroid.LONG);
  },
  selected: () => native.selected(),
  refresh: refreshWidget,
  setStale: (id, stale) => native.setStale!(id, stale),
  select: (id, card) => native.select(id, card),
  publish: (id, card) => native.publish(id, card),
  onOpen(listener) {
    let active = true;
    const open = (url?: string | null) => {
      const match = url?.match(/^kr\.ll3\.one:\/\/widget\/([^/?#]*)$/);
      if (!active || !match) return;
      try {
        listener(decodeURIComponent(match[1]!));
      } catch {
        listener("");
      }
    };
    let received = false;
    const sub = Linking.addEventListener("url", ({ url }) => {
      received = true;
      open(url);
    });
    void Linking.getInitialURL()
      .then((url) => {
        if (!received) open(url);
      })
      .catch(() => {});
    return () => {
      active = false;
      sub.remove();
    };
  },
  onResume(listener) {
    changed.add(listener);
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") listener();
    });
    return () => {
      changed.delete(listener);
      subscription.remove();
    };
  },
};

export async function logWidget(id: string, tappedAt: number, quick: string) {
  if (
    !quick ||
    Date.now() - tappedAt > 60_000 ||
    localTodayIso(new Date(tappedAt)) !== localTodayIso()
  )
    return false;
  try {
    await quickLog(
      createReactNativeOneClient(NativeModules.OneSecurity, Platform.OS),
      id,
      0,
      homeWidget,
      undefined,
      quick,
    );
    return true;
  } catch {
    return false;
  } finally {
    changed.forEach((listener) => listener());
  }
}

export async function refreshWidget(id?: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    return await refreshHomeWidget(
      createReactNativeOneClient(NativeModules.OneSecurity, Platform.OS, NativeModules.OneCodex),
      homeWidget,
      {
        signal: controller.signal,
      },
      id,
    );
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function WidgetRefresh() {
  useEffect(() => {
    void refreshWidget().then((success) => NativeModules.OneWidget.finish(success));
  }, []);
  return null;
}
