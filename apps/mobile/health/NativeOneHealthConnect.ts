import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";

export interface Spec extends TurboModule {
  getStatus(): Promise<string>;
  hasAccess(): Promise<boolean>;
  requestAccess(): Promise<boolean>;
  readDaily(today: string, days: number): Promise<Object>;
}

export default TurboModuleRegistry.getEnforcing<Spec>("OneHealthConnect");
