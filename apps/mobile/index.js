import "./global.css";
import { AppRegistry, NativeModules } from "react-native";
import App from "./App";
import { logWidget, refreshWidget, WidgetRefresh } from "./homeWidget";
import { name as appName } from "./app.json";

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent("OneRefresh", () => WidgetRefresh);
AppRegistry.registerHeadlessTask("OneRefresh", () => async ({ runId, widgetId, tappedAt, quick }) => {
  const success = widgetId ? await logWidget(widgetId, tappedAt, quick) : await refreshWidget();
  NativeModules.OneWidget.finish(runId, success);
});
