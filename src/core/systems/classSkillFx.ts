// OWNED BY T9 (DATA) — 클래스 스킬 탐지 + 효과 프리미티브 조회. 스펙 §14.4 / 플랜 §8.
//
// 탐지 방식은 구 engine(FROZEN: src/engine/combat.ts findClassSkillRank, src/i18n/skillKeys.ts)
// 그대로 유지한다 — "스킬명이 접두사(예: '대 마력 A')로 시작하는지" 매칭. core는 engine을
// import할 수 없으므로(engine은 R1 전체 동결) 여기서 순수 재구현한다. 로직은 1:1 동일.
//
// SkillPrefixes 는 engine/types.ts 의 것을 import하지 않고 **구조적으로 동일한 타입을
// 로컬 정의**한다 — 필드명이 src/i18n/skillKeys.ts SKILL_PREFIXES 와 같으므로, UI는
// `getSkillPrefixes(lang)` 결과를 그대로 이 함수들에 넘기면 된다(타입 호환, import 불필요).

import type { Servant } from "../../data/types";
import { statRankToScore } from "../../data/types";
import type { ClassSkillId } from "../../data/skills/classSkills";
import { CLASS_SKILL_EFFECTS, CLASS_SKILL_IDS } from "../../data/skills/classSkills";
import { NP_SPECIAL_ATTACKS } from "../../data/specialAttacks";
import { SERVANT_TRAITS } from "../../data/traits";
import type { RollModifier } from "../diceTypes";
import type { EffectPrimitive, RollScope } from "../effects/types";
import { effectMapBonuses, effectRollMods } from "../effects/apply";
import type { EffectMapBonuses } from "../effects/apply";

/**
 * 클래스 스킬 10종의 지역화된 표시 접두사. src/i18n/skillKeys.ts `SkillPrefixes`(engine,
 * frozen)와 필드명이 완전히 같다 — UI가 `getSkillPrefixes(i18n.language)`(엔진 프리즈 대상이
 * 아닌 i18n 레이어 함수)의 반환값을 그대로 여기 넘겨 쓸 수 있도록 의도적으로 맞췄다.
 */
export interface SkillPrefixes {
  presenceConcealment: string;
  magicResistance: string;
  itemConstruction: string;
  territoryCreation: string;
  riding: string;
  independentAction: string;
  independentManifestation: string;
  presenceDetection: string;
  madEnhancement: string;
  divinity: string;
}

/**
 * SOURCE: src/engine/combat.ts findClassSkillRank() — engine은 frozen이라 순수 재구현한다.
 * 서번트 classSkills[] 중 이름이 `prefix` 로 시작하는 항목을 찾아 나머지(랭크 문자열)를
 * statRankToScore() 로 점수화한다.
 */
export function findClassSkillRank(
  servant: Servant,
  prefix: string,
): { rank: string; score: number } | null {
  for (const skill of servant.classSkills) {
    if (skill.name.startsWith(prefix)) {
      const rank = skill.name.replace(prefix, "").trim();
      const score = statRankToScore(rank);
      if (score !== null) return { rank: rank || "?", score };
    }
  }
  return null;
}

export interface ClassSkillEffectEntry {
  skillId: ClassSkillId;
  score: number;
  effects: EffectPrimitive[];
}

/** 서번트가 보유한 클래스 스킬 10종 전체를 훑어 각각의 효과 프리미티브를 뽑는다. */
export function servantClassSkillEffects(
  servant: Servant,
  prefixes: SkillPrefixes,
): ClassSkillEffectEntry[] {
  const entries: ClassSkillEffectEntry[] = [];

  for (const skillId of CLASS_SKILL_IDS) {
    const found = findClassSkillRank(servant, prefixes[skillId]);
    if (!found) continue;
    entries.push({ skillId, score: found.score, effects: CLASS_SKILL_EFFECTS[skillId](found.score) });
  }

  return entries;
}

function allEffectsOf(servant: Servant, prefixes: SkillPrefixes): EffectPrimitive[] {
  const entries = servantClassSkillEffects(servant, prefixes);
  const effects: EffectPrimitive[] = [];
  for (const entry of entries) effects.push(...entry.effects);
  return effects;
}

/** T10 배선용 — 서번트의 클래스 스킬이 주는 판정 보정(kind:"skill")을 요청 scope 로 뽑는다. */
export function combatSkillMods(
  servant: Servant,
  prefixes: SkillPrefixes,
  scope: RollScope,
): RollModifier[] {
  return effectRollMods(allEffectsOf(servant, prefixes), scope);
}

/** T3 vision.ts/movement.ts 파라미터 심(conceal/detect/vision/move) — 클래스 스킬 합산치. */
export function mapSkillBonuses(servant: Servant, prefixes: SkillPrefixes): EffectMapBonuses {
  return effectMapBonuses(allEffectsOf(servant, prefixes));
}

// ─────────────────────────── 특공 (NP_SPECIAL_ATTACKS ∩ SERVANT_TRAITS) ───────────────────────────

/**
 * 구 specialAttack.ts(배율 기반)를 폐지하고 roll_bonus +3 으로 대체한다(플랜 §8:
 * "specialAttack 20기는 NP roll_bonus +3으로 전환"). NP_SPECIAL_ATTACKS[attackerId] 의
 * targetTraits 중 하나라도 defender의 SERVANT_TRAITS 에 있으면 성립.
 */
export function specialAttackRollBonus(attackerId: number, defenderId: number): RollModifier | null {
  const attack = NP_SPECIAL_ATTACKS[attackerId];
  if (!attack) return null;

  const defenderTraits = SERVANT_TRAITS[defenderId] ?? [];
  const matches = attack.targetTraits.some((trait) => defenderTraits.includes(trait));
  if (!matches) return null;

  return { key: "mod.skill.specialAttack", kind: "skill", value: 3 };
}
