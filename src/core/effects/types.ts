// OWNED BY T9 (DATA) — 스펙 §14.2 DATA-04 스킬 스키마 / §14.2 DATA-05 효과 프리미티브.
//
// 이 파일은 **어휘(vocabulary)만** 정의한다. 해석은 apply.ts, 검증은 validate.ts.
// HP/ATK가 고정값이 된 이후(CBT-01) 스킬의 기본 통화는 배율(dmg_mult)이 아니라
// **판정 보정(roll_bonus)** 이다 — DICE-07(개별 ±6 / 합계 ±9)의 적용 대상이 되는 것도
// roll_bonus 계열(및 그와 동형인 dodge_up/crit_up)뿐이다. apply.ts의 effectRollMods()가
// 만든 RollModifier는 kind: "skill" 로 나가므로, dice.ts의 capMods()를 반드시 통과한다 —
// 즉 스킬 데이터가 아무리 잘못 굴러도 "0% 구조적 금지"(DICE-07/§4.8)는 코드 레벨에서 깨지지 않는다.
//
// core 순수성 규약: React/i18next/난수 API/시각 API 금지. import type만 사용.

import type { StatusId } from "../combatTypes";
import type { ClueAxis } from "../intelTypes";

/**
 * roll_bonus 가 적용되는 판정 범주.
 * combatMath.ModPurpose("attack"|"defense"|"evade")보다 넓다 — "escape"(CBT-10 이탈),
 * "conceal"/"detect"(은폐·발견 대항), "magicDefense"(대마력 전용), "distance"(거리 대항,
 * CBT-09)까지 스킬 데이터가 말하고 싶은 문맥을 전부 담는다. "all"은 이 중 전부에 매치된다
 * (apply.ts의 scope 매칭 매트릭스 참조).
 */
export type RollScope =
  | "attack"
  | "defense"
  | "all"
  | "escape"
  | "conceal"
  | "detect"
  | "magicDefense"
  | "distance";

/** 마스터/서번트 스탯 6종. data/types.ts Servant["stats"] 키와 동일 — core는 그 타입을 import하지 않고 여기 독립 정의한다. */
export type StatKey = "strength" | "endurance" | "agility" | "mana" | "luck" | "np";

/**
 * 효과 프리미티브 26종 (DATA-05, 목표 ~20종에서 vision_bonus/move_bonus 2종 추가로 26종).
 * `t` 로 판별하는 string-union — enum 금지 규약(erasableSyntaxOnly) 그대로 따른다.
 */
export type EffectPrimitive =
  // ── 판정 보정 (DICE-07 캡 대상 — apply.ts가 kind:"skill"로 내보낸다) ──
  | { t: "roll_bonus"; v: number; scope: RollScope; turns?: number }
  // ── 즉발 수치 ──
  | { t: "flat_dmg"; v: number }
  | { t: "heal"; v: number }
  | { t: "shield"; v: number }
  // ── 지속 스탯 버프/디버프 ──
  | { t: "stat_buff"; stat: StatKey; v: number; turns: number }
  | { t: "stat_debuff"; stat: StatKey; v: number; turns: number }
  // ── 상태이상 부여/해제 (CBT-19/20) ──
  | { t: "state_apply"; id: StatusId; stacks: number; turns: number }
  | { t: "stun"; turns: number }
  | { t: "cleanse"; ids: StatusId[] }
  // ── 판정형 버프 (roll_bonus 와 동형 취급 — apply.ts 문서 참조) ──
  | { t: "dodge_up"; v: number; turns: number }
  | { t: "crit_up"; v: number; turns: number }
  // ── 전투 플래그 ──
  | { t: "pierce_def"; v: number }
  | { t: "counter"; v: number }
  // ── NP/마력 경제 (MANA-01) ──
  | { t: "np_gain"; v: number }
  | { t: "np_regen_mult"; v: number }
  | { t: "mana_gain"; v: number }
  | { t: "cost_reduce"; v: number }
  // ── 거리 (CBT-08~10) ──
  | { t: "distance_shift"; v: number }
  | { t: "distance_lock"; turns: number }
  | { t: "initiative_steal" }
  // ── 정보전 (INFO) ──
  | { t: "conceal"; v: number }
  | { t: "reveal_clue"; axis?: ClueAxis }
  | { t: "false_clue" }
  // ── 운명점류 ──
  | { t: "reroll_grant"; n: number }
  // ── 맵 (MAP-05/06, T3 시야·이동 파라미터 심 — T9가 값을 만들고 T3 훅이 소비) ──
  | { t: "vision_bonus"; v: number }
  | { t: "move_bonus"; v: number };

/** EffectPrimitive의 `t` 판별자 전체 목록 (validate.ts가 미지 `t` 리젝에 사용) */
export const EFFECT_PRIMITIVE_TYPES = [
  "roll_bonus",
  "flat_dmg",
  "heal",
  "shield",
  "stat_buff",
  "stat_debuff",
  "state_apply",
  "stun",
  "cleanse",
  "dodge_up",
  "crit_up",
  "pierce_def",
  "counter",
  "np_gain",
  "np_regen_mult",
  "mana_gain",
  "cost_reduce",
  "distance_shift",
  "distance_lock",
  "initiative_steal",
  "conceal",
  "reveal_clue",
  "false_clue",
  "reroll_grant",
  "vision_bonus",
  "move_bonus",
] as const;

/** DATA-04 스킬 스키마. */
export interface SkillDef {
  id: string;
  /** i18n 표시명 키 (지역화 문자열 금지 — 렌더는 UI 몫) */
  nameKey?: string;
  type: "passive" | "active";
  cost?: { mana?: number };
  cooldown?: number;
  effects: EffectPrimitive[];
  /** DATA-09: 밸런스 리뷰는 태그 단위로 한다. 최소 1개 필수(validate.ts) */
  tags: string[];
}
