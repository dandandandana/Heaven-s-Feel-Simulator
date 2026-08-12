// OWNED BY T9 (DATA) — 스펙 §14.3 DATA-08 Validator. **Validator를 먼저 만든다** 원칙대로
// 이 파일이 apply.ts/classSkills.ts보다 먼저 작성됐다.
//
// zod 등 신규 의존성 없이(레포 규약) 구조적 검사만으로 리젝한다:
//   · 미지 `t` 리젝
//   · roll_bonus.v 가 ±SKILL_MOD_CAP(DICE-07, 6) 을 벗어나면 리젝
//     — capMods()가 어차피 클램프하지만, "스킬 데이터 자체가 24를 넘는 격차를 노리고
//        설계되는 것"을 원천에서 막는 것이 DATA-08의 요점이다(사후 클램프는 안전망일 뿐).
//   · tags 누락/빈 배열 리젝 (DATA-09: 태그 단위 밸런스 리뷰가 성립하려면 필수)
//   · turns/stacks 음수 리젝
//   · state_apply/cleanse 의 StatusId 가 7종(CBT-19) 밖이면 리젝
//   · cost.mana / cooldown 음수 리젝
//
// core 순수성 규약: import type만, 신규 런타임 의존 없음.

import { SKILL_MOD_CAP } from "../../data/config/dice";
import type { EffectPrimitive, SkillDef } from "./types";
import { EFFECT_PRIMITIVE_TYPES } from "./types";
import type { StatusId } from "../combatTypes";
import type { ClueAxis } from "../intelTypes";

const STATUS_IDS: readonly StatusId[] = [
  "curse",
  "fear",
  "stun",
  "skillSeal",
  "npSeal",
  "bleed",
  "daze",
];

const CLUE_AXES: readonly ClueAxis[] = ["weapon", "origin", "gender", "trait"];

const ROLL_SCOPES = [
  "attack",
  "defense",
  "all",
  "escape",
  "conceal",
  "detect",
  "magicDefense",
  "distance",
] as const;

const STAT_KEYS = ["strength", "endurance", "agility", "mana", "luck", "np"] as const;

export type ValidateResult<T> = { ok: true; skill: T } | { ok: false; errors: string[] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isNonNegative(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0;
}

/** 단일 효과 프리미티브 검증. 에러 문자열을 errors 배열에 push한다(리젝 사유 누적). */
function validateEffect(effect: unknown, index: number, errors: string[]): effect is EffectPrimitive {
  const path = `effects[${index}]`;
  if (!isPlainObject(effect)) {
    errors.push(`${path}: 객체가 아님`);
    return false;
  }
  const t = effect.t;
  if (typeof t !== "string" || !(EFFECT_PRIMITIVE_TYPES as readonly string[]).includes(t)) {
    errors.push(`${path}: 알 수 없는 t="${String(t)}"`);
    return false;
  }

  let ok = true;
  const fail = (msg: string) => {
    errors.push(`${path}(${t}): ${msg}`);
    ok = false;
  };

  const checkV = (required = true) => {
    if (effect.v === undefined) {
      if (required) fail("v 누락");
      return;
    }
    if (!isFiniteNumber(effect.v)) fail("v 는 유한한 숫자여야 함");
  };

  const checkTurns = (required: boolean) => {
    if (effect.turns === undefined) {
      if (required) fail("turns 누락");
      return;
    }
    if (!isNonNegative(effect.turns)) fail("turns 는 0 이상이어야 함 (음수 지속시간 금지)");
  };

  const checkSkillCap = () => {
    if (isFiniteNumber(effect.v) && Math.abs(effect.v) > SKILL_MOD_CAP) {
      fail(`v=${effect.v} 가 SKILL_MOD_CAP(±${SKILL_MOD_CAP}, DICE-07) 초과`);
    }
  };

  switch (t) {
    case "roll_bonus":
      checkV();
      checkSkillCap();
      if (typeof effect.scope !== "string" || !(ROLL_SCOPES as readonly string[]).includes(effect.scope)) {
        fail(`알 수 없는 scope="${String(effect.scope)}"`);
      }
      checkTurns(false);
      break;

    case "dodge_up":
    case "crit_up":
      checkV();
      checkSkillCap();
      checkTurns(true);
      break;

    case "flat_dmg":
    case "heal":
    case "shield":
    case "pierce_def":
    case "counter":
    case "np_gain":
    case "np_regen_mult":
    case "mana_gain":
    case "cost_reduce":
    case "distance_shift":
    case "conceal":
    case "vision_bonus":
    case "move_bonus":
      checkV();
      break;

    case "stat_buff":
    case "stat_debuff":
      checkV();
      checkTurns(true);
      if (typeof effect.stat !== "string" || !(STAT_KEYS as readonly string[]).includes(effect.stat)) {
        fail(`알 수 없는 stat="${String(effect.stat)}"`);
      }
      break;

    case "state_apply":
      if (typeof effect.id !== "string" || !(STATUS_IDS as readonly string[]).includes(effect.id)) {
        fail(`알 수 없는 StatusId="${String(effect.id)}"`);
      }
      if (!isNonNegative(effect.stacks)) fail("stacks 는 0 이상이어야 함 (음수 스택 금지)");
      checkTurns(true);
      break;

    case "stun":
    case "distance_lock":
      checkTurns(true);
      break;

    case "cleanse":
      if (!Array.isArray(effect.ids) || effect.ids.length === 0) {
        fail("ids 는 비어있지 않은 배열이어야 함");
      } else {
        for (const id of effect.ids) {
          if (typeof id !== "string" || !(STATUS_IDS as readonly string[]).includes(id)) {
            fail(`알 수 없는 StatusId="${String(id)}"`);
            break;
          }
        }
      }
      break;

    case "reveal_clue":
      if (effect.axis !== undefined) {
        if (typeof effect.axis !== "string" || !(CLUE_AXES as readonly string[]).includes(effect.axis)) {
          fail(`알 수 없는 axis="${String(effect.axis)}"`);
        }
      }
      break;

    case "reroll_grant":
      if (!isNonNegative(effect.n) || !Number.isInteger(effect.n)) {
        fail("n 은 0 이상의 정수여야 함");
      }
      break;

    case "initiative_steal":
    case "false_clue":
      // 필드 없음
      break;

    default:
      // EFFECT_PRIMITIVE_TYPES 밖은 위에서 이미 걸렀다 — 여기 도달하면 신규 t 추가 시
      // switch 케이스 갱신을 잊은 것 (타입 체커가 exhaustiveness 로 잡아준다).
      fail("검증 케이스 누락(구현 오류)");
  }

  return ok;
}

/** SkillDef 하나를 구조적으로 검증한다. zod 없이 순수 함수로 (레포 신규 의존 금지 규약). */
export function validateSkill(def: unknown): ValidateResult<SkillDef> {
  const errors: string[] = [];

  if (!isPlainObject(def)) {
    return { ok: false, errors: ["skill: 객체가 아님"] };
  }

  if (typeof def.id !== "string" || def.id.length === 0) {
    errors.push("id: 비어있지 않은 문자열이어야 함");
  }

  if (def.type !== "passive" && def.type !== "active") {
    errors.push(`type: "passive"|"active" 가 아님 (got ${String(def.type)})`);
  }

  if (def.nameKey !== undefined && typeof def.nameKey !== "string") {
    errors.push("nameKey: 문자열이어야 함");
  }

  if (def.cost !== undefined) {
    if (!isPlainObject(def.cost)) {
      errors.push("cost: 객체여야 함");
    } else if (def.cost.mana !== undefined && !isNonNegative(def.cost.mana)) {
      errors.push("cost.mana: 0 이상이어야 함");
    }
  }

  if (def.cooldown !== undefined && !isNonNegative(def.cooldown)) {
    errors.push("cooldown: 0 이상이어야 함");
  }

  if (!Array.isArray(def.effects)) {
    errors.push("effects: 배열이어야 함");
  } else {
    def.effects.forEach((effect, i) => validateEffect(effect, i, errors));
  }

  if (!Array.isArray(def.tags) || def.tags.length === 0) {
    errors.push("tags: 비어있지 않은 배열이어야 함 (DATA-09 태그 단위 밸런스 리뷰 전제조건)");
  } else if (def.tags.some((tag) => typeof tag !== "string" || tag.length === 0)) {
    errors.push("tags: 모든 원소가 비어있지 않은 문자열이어야 함");
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, skill: def as unknown as SkillDef };
}

/** 스킬 목록 일괄 검증. 인덱스를 붙여 에러를 취합한다 — 60기/300기 배치 변환의 1차 게이트. */
export function validateSkillTable(
  defs: unknown[],
): { ok: true; skills: SkillDef[] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const skills: SkillDef[] = [];

  defs.forEach((def, i) => {
    const result = validateSkill(def);
    if (result.ok) {
      skills.push(result.skill);
    } else {
      for (const err of result.errors) errors.push(`[${i}] ${err}`);
    }
  });

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, skills };
}
