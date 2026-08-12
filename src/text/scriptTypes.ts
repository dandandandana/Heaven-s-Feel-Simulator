// 스크립트/대사 시스템 타입. NarrativeLine 계약은 src/text/narrativeTypes.ts 가 소유한다
// (T10b 에서 구 engine/narrativeFormatter 로부터 이주).
import type { NarrativeLine } from "./narrativeTypes";

export type ScriptMode = "adv" | "nvl" | "log";

export interface ScriptSpeaker {
  nameKey?: string;
  name?: string;
  portraitUrl?: string;
}

export interface ScriptEvent {
  id: string;
  mode: ScriptMode;
  speaker?: ScriptSpeaker;
  lines: NarrativeLine[];
  fx?: "shake" | "flashGold" | "flashCrimson" | "dim" | null;
  diceRef?: number;
  sticky?: boolean;
}
