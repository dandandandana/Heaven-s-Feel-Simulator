// OWNED BY T6 (전투 셸) — 스탠스(§7.4) + 태세 붕괴(OPEN-03) 의 굴림 보정.
//
// 순수 함수만. 상태를 만지지 않고 RollModifier[] 만 만든다.
// T7(combatMath) 은 명중/방어 보정 조립 시 여기서 나온 배열을 그대로 concat 하면 된다.

import { POSTURE_BREAK_DEFENSE_PENALTY, STANCE_MODS, OBSERVE_FORGOES_ATTACK } from "../../data/config/combat";
import type { RollModifier } from "../diceTypes";
import type { CombatantState, Stance } from "../combatTypes";

/** 스탠스 보정이 적용되는 판정 맥락 */
export type StanceContext = "attack" | "defense" | "distance";

/**
 * 스탠스 보정 (kind "stance" — DICE-07 스킬 캡 대상이 **아니다**).
 * 값이 0이면 빈 배열을 돌려 DiceRollCard 에 의미 없는 줄이 뜨지 않게 한다.
 */
export function stanceMods(stance: Stance, context: StanceContext): RollModifier[] {
  const value = STANCE_MODS[stance][context];
  if (value === 0) return [];
  return [{ key: `mod.stance.${stance}.${context}`, kind: "stance", value }];
}

/**
 * 관측 스탠스는 딜을 포기한다 (§7.4).
 * "공격 보정 0"이 아니라 **공격 행동 자체가 불가** — 그래서 별도 술어로 뽑는다.
 */
export function stanceAllowsAttack(stance: Stance): boolean {
  if (stance === "observe") return !OBSERVE_FORGOES_ATTACK;
  return true;
}

/**
 * OPEN-03 태세 붕괴 — 1턴 무행동 + 방어 −6.
 * 방어 판정과 거리 대항(자세가 무너진 채로는 간합을 잡을 수 없다) 양쪽에 먹인다.
 */
export function postureBreakMods(combatant: CombatantState): RollModifier[] {
  if (combatant.postureBrokenTurns <= 0) return [];
  return [
    {
      key: "mod.status.postureBreak",
      kind: "status",
      value: POSTURE_BREAK_DEFENSE_PENALTY,
    },
  ];
}

/** 태세 붕괴 중인가 (무행동 판정용) */
export function isPostureBroken(combatant: CombatantState): boolean {
  return combatant.postureBrokenTurns > 0;
}
