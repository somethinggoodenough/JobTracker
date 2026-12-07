/** Why a job was hidden (optional). Stored for statistics; never used to delete anything. */
export const hiddenReasons = {
  irrelevant: "不相关",
  level: "级别不符",
  location: "地点不符",
  company: "不考虑这家公司",
  other: "其他",
} as const;
export type HiddenReason = keyof typeof hiddenReasons;
export const isHiddenReason = (value: unknown): value is HiddenReason => typeof value === "string" && Object.hasOwn(hiddenReasons, value);
