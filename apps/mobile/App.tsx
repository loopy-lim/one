import { useMemo, useState } from "react";
import { Share, StatusBar, useColorScheme } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import type { UnikitColorScheme } from "@unikit-bridge/ui";
import { View } from "@unikit-bridge/ui/primitives";
import { OneApp } from "@one/app-ui";
import { createReactNativeOneClient } from "@one/core-client/react-native";
import { healthConnectConnector } from "./health/healthConnect";
import { homeWidget } from "./homeWidget";
import { githubClientId } from "./appConfig";

function MobileShell() {
  const client = useMemo(() => createReactNativeOneClient(), []);
  const insets = useSafeAreaInsets();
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
      <OneApp
        client={client}
        platformKind="mobile"
        homeWidget={homeWidget}
        sharePrompt={(message) => Share.share({ message })}
        defaultColorScheme={initialScheme}
        onColorSchemeChange={setScheme}
        healthConnect={healthConnectConnector}
        githubClientId={githubClientId}
      />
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
