// OWNED BY T1 (core foundation)
// 구 engine/types.ts MasterState 대체. 마스터 + 서번트를 한 진영(faction)으로 묶는다.
// MAP-08: 마스터/서번트 위치 분리 운용.

import type { NodeId } from "./base";

/** 마스터 마술 적성. R1은 전 진영 "B" 고정 스텁, R2에서 해제. */
export type MasterAptitude = "E" | "D" | "C" | "B" | "A" | "EX";

/** 광역(오버월드) 의도 — 구 엔진에서 유지. */
export type Intent = "hunt" | "guard" | "hide";

export interface FactionState {
  /** factions 배열 인덱스와 동일 (안정 id) */
  id: number;
  servantId: number;
  isPlayer: boolean;

  servantAlive: boolean;
  masterAlive: boolean;

  /** 영주 잔여 (시작 3) */
  commandSeals: number;
  /** 마스터 HP (MASTER_HP=30). R1에선 전투 굴림 없음, 참수/역류로만 감소 */
  masterHp: number;

  /** 마력풀 — R1 스텁: 40 / 40 / 4 (+영맥 보너스는 T3~T4) */
  mana: number;
  manaMax: number;
  manaRegen: number;
  /** R1 스텁 "B" */
  aptitude: MasterAptitude;

  /** MAP-08: 마스터/서번트 위치 분리 (분리 시 조사 ×2, 대가는 참수 위험) */
  masterNode: NodeId;
  servantNode: NodeId;

  /** 0~100. 기존 affection.ts 티어 체계를 그대로 먹인다 */
  affection: number;
  /** 마력공급 대성공 시 +3 — 다음 전투 1회에서 소비 */
  nextCombatBuff: number;
  /** 0~100, 전투 사이에도 유지 (MANA-01) */
  npGauge: number;

  escapePenaltyDaysLeft: number;
  independentActionDays: number;

  intent: Intent;
}
