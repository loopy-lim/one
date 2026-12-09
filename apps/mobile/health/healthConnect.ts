import type { HealthConnectConnector, HealthDailyPoint } from "@one/core-client/sources";
import NativeOneHealthConnect from "./NativeOneHealthConnect";

interface DailyRecord {
  day?: string;
  steps?: number;
  sleepHours?: number | null;
}

function point(record: DailyRecord): HealthDailyPoint {
  return {
    day: String(record.day ?? ""),
    steps: Number(record.steps ?? 0),
    sleepHours: record.sleepHours == null ? null : Number(record.sleepHours),
  };
}

export const healthConnectConnector: HealthConnectConnector = {
  status: async () => {
    const status = await NativeOneHealthConnect.getStatus();
    return status === "available" || status === "needs_update" ? status : "unavailable";
  },
  hasAccess: () => NativeOneHealthConnect.hasAccess(),
  requestAccess: () => NativeOneHealthConnect.requestAccess(),
  readDaily: async (today, days) => {
    const records = (await NativeOneHealthConnect.readDaily(today, days)) as DailyRecord[];
    return (Array.isArray(records) ? records : []).map(point);
  },
};
