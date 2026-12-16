import "./global.css";
import { AppRegistry, NativeModules } from "react-native";
import App from "./App";
import { refreshWidget, WidgetRefresh } from "./homeWidget";
import { name as appName } from "./app.json";

AppRegistry.registerComponent(appName, () => App);
AppRegistry.registerComponent("OneRefresh", () => WidgetRefresh);
AppRegistry.registerHeadlessTask("OneRefresh", () => async ({ runId }) => {
  NativeModules.OneWidget.finish(runId, await refreshWidget());
});
