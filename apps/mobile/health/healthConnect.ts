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

function native() {
  if (!NativeOneHealthConnect) throw new Error("이 기기에서는 Health Connect를 쓸 수 없습니다");
  return NativeOneHealthConnect;
}

export const healthConnectConnector: HealthConnectConnector = {
  status: async () => {
    const status = await native().getStatus();
    return status === "available" || status === "needs_update" ? status : "unavailable";
  },
  hasAccess: () => native().hasAccess(),
  requestAccess: () => native().requestAccess(),
  readDaily: async (today, days) => {
    const records = (await native().readDaily(today, days)) as DailyRecord[];
    return (Array.isArray(records) ? records : []).map(point);
  },
};
