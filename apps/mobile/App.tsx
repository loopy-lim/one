import { useEffect, useMemo, useState } from "react";
import {
  BackHandler,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  NativeModules,
  Platform,
  Share,
  StatusBar,
  useColorScheme,
} from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import type { UnikitColorScheme } from "@unikit-bridge/ui";
import { View } from "@unikit-bridge/ui/primitives";
import { browserOAuth } from "./browserOAuth";
import { OneApp } from "@one/app-ui";
import { createReactNativeOneClient } from "@one/core-client/react-native";
import { healthConnectConnector } from "./health/healthConnect";
import { homeWidget } from "./homeWidget";
import { ScreenFrame, useReducedMotion } from "./ScreenFrame";
import { githubClientId } from "./appConfig";

function subscribeBack(handler: () => boolean) {
  const subscription = BackHandler.addEventListener("hardwareBackPress", handler);
  return () => subscription.remove();
}

function MobileShell() {
  const client = useMemo(
    () =>
      Object.assign(createReactNativeOneClient(NativeModules.OneSecurity, Platform.OS), {
        browserOAuth,
      }),
    [],
  );
  const [keyboardOpen, setKeyboardOpen] = useState(() => Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardOpen(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const insets = useSafeAreaInsets();
  const reducedMotion = useReducedMotion();
  const systemScheme = useColorScheme();
  const initialScheme: UnikitColorScheme = systemScheme === "dark" ? "dark" : "light";
  const [scheme, setScheme] = useState<UnikitColorScheme>(initialScheme);

  return (
    <View
      className="flex-1 bg-background"
      style={{
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <StatusBar barStyle={scheme === "dark" ? "light-content" : "dark-content"} />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <OneApp
          client={client}
          platformKind="mobile"
          keyboardOpen={keyboardOpen}
          codex={NativeModules.OneCodex}
          subscribeBack={subscribeBack}
          screenFrame={ScreenFrame}
          reducedMotion={reducedMotion}
          homeWidget={homeWidget}
          openVerification={(url) => Linking.openURL(url)}
          sharePrompt={(message) => Share.share({ message })}
          defaultColorScheme={initialScheme}
          onColorSchemeChange={setScheme}
          healthConnect={healthConnectConnector}
          githubClientId={githubClientId}
        />
      </KeyboardAvoidingView>
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <MobileShell />
    </SafeAreaProvider>
  );
}
