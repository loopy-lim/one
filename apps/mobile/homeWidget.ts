import { useEffect } from "react";
import { AppState, NativeModules } from "react-native";
import { refreshHomeWidget, type HomeWidget } from "@one/core-client/homeWidget";
import { createReactNativeOneClient } from "@one/core-client/react-native";

const native: HomeWidget = NativeModules.OneWidget;

export const homeWidget: HomeWidget = {
  selected: () => native.selected(),
  refresh: refreshWidget,
  select: (id, card) => native.select(id, card),
  publish: (id, card) => native.publish(id, card),
  onResume(listener) {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") listener();
    });
    return () => subscription.remove();
  },
};

export async function refreshWidget(id?: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    return await refreshHomeWidget(
      createReactNativeOneClient(NativeModules.OneSecurity),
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
