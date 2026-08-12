// OWNED BY T4 (MANA) — NP 게이지 경제 (MANA-01). 순수 헬퍼만 둔다.
// 전투 중 공격/피격 NP 획득(공격+8/피격+12)은 전투 태스크(T6/T7)가 NP_GAIN_ATTACK/
// NP_GAIN_HIT_TAKEN을 직접 소비한다 — 여기선 상수 재수출과 재생/전달 변환만 다룬다.

import {
  NP_COST,
  NP_GAIN_ATTACK,
  NP_GAIN_HIT_TAKEN,
  NP_REGEN_MANA_FLOOR,
  NP_REGEN_PER_MANA_POINT,
  TRANSFER_EFF,
  TRANSFER_EXPOSE_THRESHOLD,
  TRANSFER_STRAIN_THRESHOLD,
} from "../../data/config/mana";

export { NP_COST, NP_GAIN_ATTACK, NP_GAIN_HIT_TAKEN };

/**
 * 턴재생 (MANA-01 "자연 축적"): regen = max(0, (마력 점수 − NP_REGEN_MANA_FLOOR) × NP_REGEN_PER_MANA_POINT)
 * 마력 C(5점) → 0, 마력 A(7점) → 4.
 */
export function npRegenPerTurn(manaScore: number): number {
  return Math.max(0, (manaScore - NP_REGEN_MANA_FLOOR) * NP_REGEN_PER_MANA_POINT);
}

/** NP 게이지에 값을 더하고 0~NP_COST(100)로 클램프한다. */
export function gainNp(gauge: number, amount: number): number {
  return Math.max(0, Math.min(NP_COST, gauge + amount));
}

export type TransferDistanceTier = "same" | "adjacent" | "far";

/** 마스터 전달 마력 → NP 환산 (MANA-02 거리 3축: 동일 구역 100%/인접 70%/원거리 40%) */
export function npFromTransfer(manaSpent: number, distanceTier: TransferDistanceTier): number {
  return Math.floor(manaSpent * TRANSFER_EFF[distanceTier]);
}

export interface TransferSideEffects {
  /** 15↑ 대량 전달 — 마력 흐름 감지로 마스터 위치 노출 */
  exposes: boolean;
  /** 25↑ — 각인 부담, 다음 밤 AP −1 */
  strains: boolean;
}

/** 대량 전달 부작용 판정 (MANA-02 노출/각인 부담 임계치). */
export function transferSideEffects(manaSpent: number): TransferSideEffects {
  return {
    exposes: manaSpent >= TRANSFER_EXPOSE_THRESHOLD,
    strains: manaSpent >= TRANSFER_STRAIN_THRESHOLD,
  };
}
