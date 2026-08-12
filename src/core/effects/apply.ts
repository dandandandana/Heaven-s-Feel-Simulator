// OWNED BY T9 (DATA) — 효과 프리미티브 해석기. types.ts 의 어휘를 실제로 소비 가능한
// 형태(RollModifier / StatusInstance 조작 / 경제 합산 / 맵 보너스 / 전투 플래그)로 바꾼다.
//
// 이 파일은 **순수 추출**만 한다 — GameState/CombatState를 직접 스레딩하지 않는다
// (그건 T10의 몫: combatMath.buildBaseMods 안에 effectRollMods() 호출 한 줄이 얹히는 식).
// 여기 함수들은 전부 `(effects: EffectPrimitive[], ...) => 순수값` 형태다.

import type { RollModifier } from "../diceTypes";
import type { StatusId } from "../combatTypes";
import type { EffectPrimitive, RollScope } from "./types";

// ─────────────────────────── roll_bonus 스코프 매칭 매트릭스 ───────────────────────────
//
// 요청 scope(호출자가 묻는 문맥) ↔ 효과가 선언한 scope 의 매칭 규칙:
//   · 완전 일치                     → 매치
//   · 효과 scope === "all"          → 모든 요청 scope 에 매치
//   · 그 외                          → 매치 안 함 (요청 "all" 은 스스로에게만 매치 —
//                                      "요청자가 all을 묻는" 상황은 실질적으로 없다)
//
// dodge_up / crit_up 은 별도 `t` 지만 **판정 보정과 동형**으로 취급한다:
//   · dodge_up  → 요청 scope 가 "defense" 일 때만 매치 (CBT-04 회피는 combatMath의
//                 ModPurpose "evade" 이지만, RollScope 에는 별도 "evade" 문맥이 없다 —
//                 "defense"(맞고 버티기)와 "회피"는 둘 다 "안 맞기" 계열이라 dodge_up 은
//                 defense 요청에 얹힌다. T10 배선 시 evade 판정에도 별도로 물려도 무방.)
//   · crit_up   → 요청 scope 가 "attack" 일 때만 매치. d32 엔진에는 별도 크리티컬 굴림이
//                 없으므로(자연 32 = 대성공이 곧 크리티컬) crit_up 은 "치명이 뜨기 쉽게"가
//                 아니라 "명중 판정 자체를 밀어준다"는 근사치로 attack roll_bonus 에 합류한다.
export function effectRollMods(effects: readonly EffectPrimitive[], scope: RollScope): RollModifier[] {
  const mods: RollModifier[] = [];

  for (const effect of effects) {
    if (effect.t === "roll_bonus" && (effect.scope === scope || effect.scope === "all")) {
      mods.push({ key: "mod.skill.rollBonus", kind: "skill", value: effect.v });
    } else if (effect.t === "dodge_up" && scope === "defense") {
      mods.push({ key: "mod.skill.dodgeUp", kind: "skill", value: effect.v });
    } else if (effect.t === "crit_up" && scope === "attack") {
      mods.push({ key: "mod.skill.critUp", kind: "skill", value: effect.v });
    }
  }

  return mods;
}

// ─────────────────────────── 상태이상 조작 (state_apply/stun) ───────────────────────────

export interface StatusOp {
  id: StatusId;
  stacks: number;
  turns: number;
}

/**
 * state_apply → 그대로 1건. stun → StatusId "stun" 스택 1건으로 정규화한다
 * (systems/statuses.ts.applyStatus(combatant, "stun", 1, turns) 에 바로 먹인다).
 */
export function effectStatusOps(effects: readonly EffectPrimitive[]): StatusOp[] {
  const ops: StatusOp[] = [];
  for (const effect of effects) {
    if (effect.t === "state_apply") {
      ops.push({ id: effect.id, stacks: effect.stacks, turns: effect.turns });
    } else if (effect.t === "stun") {
      ops.push({ id: "stun", stacks: 1, turns: effect.turns });
    }
  }
  return ops;
}

// ─────────────────────────── NP/마력 경제 (MANA-01) ───────────────────────────

export interface EffectEconomy {
  /** np_gain 합산 (즉발 게이지 증가) */
  npGain: number;
  /** np_regen_mult 누적 곱 (없으면 1 — 곱연산이므로 항등원) */
  npRegenMult: number;
  manaGain: number;
  costReduce: number;
}

export function effectEconomy(effects: readonly EffectPrimitive[]): EffectEconomy {
  let npGain = 0;
  let npRegenMult = 1;
  let manaGain = 0;
  let costReduce = 0;

  for (const effect of effects) {
    if (effect.t === "np_gain") npGain += effect.v;
    else if (effect.t === "np_regen_mult") npRegenMult *= effect.v;
    else if (effect.t === "mana_gain") manaGain += effect.v;
    else if (effect.t === "cost_reduce") costReduce += effect.v;
  }

  return { npGain, npRegenMult, manaGain, costReduce };
}

// ─────────────────────────── 맵 보너스 (T3 vision.ts/movement.ts 파라미터 심) ───────────────────────────

export interface EffectMapBonuses {
  /** conceal 프리미티브 합산 (은폐 대항 보정) */
  conceal: number;
  /** roll_bonus{scope:"detect"} 합산 (발견 대항 보정) — effectRollMods("detect") 재사용 */
  detect: number;
  vision: number;
  move: number;
}

export function effectMapBonuses(effects: readonly EffectPrimitive[]): EffectMapBonuses {
  let conceal = 0;
  let vision = 0;
  let move = 0;

  for (const effect of effects) {
    if (effect.t === "conceal") conceal += effect.v;
    else if (effect.t === "vision_bonus") vision += effect.v;
    else if (effect.t === "move_bonus") move += effect.v;
  }

  const detect = effectRollMods(effects, "detect").reduce((sum, mod) => sum + mod.value, 0);

  return { conceal, detect, vision, move };
}

// ─────────────────────────── 전투 플래그 (T10 전투 와이어링 대상 — 여긴 순수 추출만) ───────────────────────────

export interface EffectCombatFlags {
  /** distance_shift 합산 — CBT-08 거리 즉시 이동량 */
  distanceShift: number;
  /** distance_lock.turns 최댓값 — 여러 락이 겹치면 가장 긴 것이 남는다 */
  distanceLockTurns: number;
  /** initiative_steal 이 하나라도 있으면 true (CBT-04 선공권 강탈) */
  initiativeSteal: boolean;
  /** pierce_def 합산 — 상대 피해 감소 판정 무효화량 */
  pierceDef: number;
  /** counter 합산 — 반격 피해 가산치 */
  counter: number;
  /** shield 합산 — 피해 흡수량 */
  shield: number;
  /** heal 합산 — 즉발 회복량 ("healing"으로 명명, heal 프리미티브와 이름 충돌 회피) */
  healing: number;
}

export function effectCombatFlags(effects: readonly EffectPrimitive[]): EffectCombatFlags {
  let distanceShift = 0;
  let distanceLockTurns = 0;
  let initiativeSteal = false;
  let pierceDef = 0;
  let counter = 0;
  let shield = 0;
  let healing = 0;

  for (const effect of effects) {
    if (effect.t === "distance_shift") distanceShift += effect.v;
    else if (effect.t === "distance_lock") distanceLockTurns = Math.max(distanceLockTurns, effect.turns);
    else if (effect.t === "initiative_steal") initiativeSteal = true;
    else if (effect.t === "pierce_def") pierceDef += effect.v;
    else if (effect.t === "counter") counter += effect.v;
    else if (effect.t === "shield") shield += effect.v;
    else if (effect.t === "heal") healing += effect.v;
  }

  return { distanceShift, distanceLockTurns, initiativeSteal, pierceDef, counter, shield, healing };
}
