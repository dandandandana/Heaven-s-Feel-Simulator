// T9 DATA — 효과 프리미티브 + validator + capMods 통합 테스트. 결정적(랜덤 없음).

import { describe, expect, it } from "vitest";

import { SKILL_MOD_SUM_CAP } from "../data/config/dice";
import { CLASS_SKILL_EFFECTS, CLASS_SKILL_IDS, CLASS_SKILL_TAGS } from "../data/skills/classSkills";

import { capMods } from "./dice";
import type { RollModifier } from "./diceTypes";
import { effectRollMods } from "./effects/apply";
import type { EffectPrimitive } from "./effects/types";
import { validateSkill, validateSkillTable } from "./effects/validate";

// ─────────────────────────── 클래스 스킬 테이블 → validator ───────────────────────────

describe("CLASS_SKILL_EFFECTS 전 항목이 validator를 통과한다", () => {
  const scores = [3, 4, 5, 6, 7, 8];

  for (const skillId of CLASS_SKILL_IDS) {
    for (const score of scores) {
      it(`${skillId} @ score=${score}`, () => {
        const effects = CLASS_SKILL_EFFECTS[skillId](score);
        const tags = CLASS_SKILL_TAGS[skillId](score);
        const result = validateSkill({
          id: `${skillId}-${score}`,
          type: "passive",
          effects,
          tags,
        });
        expect(result.ok, result.ok ? "" : JSON.stringify(result.errors)).toBe(true);
      });
    }
  }

  it("validateSkillTable — 60개(10스킬×6점수) 일괄 통과", () => {
    const defs = CLASS_SKILL_IDS.flatMap((skillId) =>
      scores.map((score) => ({
        id: `${skillId}-${score}`,
        type: "passive" as const,
        effects: CLASS_SKILL_EFFECTS[skillId](score),
        tags: CLASS_SKILL_TAGS[skillId](score),
      })),
    );
    const result = validateSkillTable(defs);
    expect(result.ok, result.ok ? "" : JSON.stringify(result.errors)).toBe(true);
    if (result.ok) expect(result.skills.length).toBe(60);
  });
});

// ─────────────────────────── validator — 리젝 케이스 ───────────────────────────

describe("validateSkill — 리젝 케이스", () => {
  it("미지 t 리젝", () => {
    const result = validateSkill({
      id: "bad-t",
      type: "passive",
      effects: [{ t: "totally_unknown_primitive", v: 1 }],
      tags: ["x"],
    });
    expect(result.ok).toBe(false);
  });

  it("roll_bonus.v 가 SKILL_MOD_CAP(±6, DICE-07) 초과면 리젝", () => {
    const result = validateSkill({
      id: "over-cap",
      type: "passive",
      effects: [{ t: "roll_bonus", v: 9, scope: "attack" }],
      tags: ["x"],
    });
    expect(result.ok).toBe(false);
  });

  it("tags 누락/빈 배열 리젝", () => {
    const missing = validateSkill({ id: "no-tags", type: "passive", effects: [] });
    expect(missing.ok).toBe(false);

    const empty = validateSkill({ id: "empty-tags", type: "passive", effects: [], tags: [] });
    expect(empty.ok).toBe(false);
  });

  it("음수 turns/stacks 리젝", () => {
    const negTurns = validateSkill({
      id: "neg-turns",
      type: "passive",
      effects: [{ t: "stun", turns: -1 }],
      tags: ["x"],
    });
    expect(negTurns.ok).toBe(false);

    const negStacks = validateSkill({
      id: "neg-stacks",
      type: "passive",
      effects: [{ t: "state_apply", id: "curse", stacks: -1, turns: 1 }],
      tags: ["x"],
    });
    expect(negStacks.ok).toBe(false);
  });

  it("state_apply/cleanse 의 알 수 없는 StatusId 리젝", () => {
    const badApply = validateSkill({
      id: "bad-status-apply",
      type: "passive",
      effects: [{ t: "state_apply", id: "not_a_real_status", stacks: 1, turns: 1 }],
      tags: ["x"],
    });
    expect(badApply.ok).toBe(false);

    const badCleanse = validateSkill({
      id: "bad-status-cleanse",
      type: "passive",
      effects: [{ t: "cleanse", ids: ["not_a_real_status"] }],
      tags: ["x"],
    });
    expect(badCleanse.ok).toBe(false);
  });

  it("cost.mana / cooldown 음수 리젝", () => {
    const result = validateSkill({
      id: "bad-cost",
      type: "active",
      cost: { mana: -1 },
      cooldown: -2,
      effects: [],
      tags: ["x"],
    });
    expect(result.ok).toBe(false);
  });

  it("유효한 스킬은 통과한다 (양성 대조군)", () => {
    const result = validateSkill({
      id: "valid-active",
      type: "active",
      cost: { mana: 2 },
      cooldown: 3,
      effects: [{ t: "roll_bonus", v: 4, scope: "attack", turns: 3 }],
      tags: ["buff", "dmg_up"],
    });
    expect(result.ok).toBe(true);
  });
});

// ─────────────────────────── effectRollMods scope 매칭 매트릭스 ───────────────────────────

describe("effectRollMods — scope 매칭 매트릭스", () => {
  const effects: EffectPrimitive[] = [
    { t: "roll_bonus", v: 3, scope: "attack" },
    { t: "roll_bonus", v: 2, scope: "all" },
    { t: "dodge_up", v: 4, turns: 2 },
    { t: "crit_up", v: 1, turns: 1 },
    { t: "roll_bonus", v: 5, scope: "detect" },
  ];

  const sum = (mods: RollModifier[]) => mods.reduce((s, m) => s + m.value, 0);

  it('"attack" 요청 — attack + all + crit_up 매치 (dodge_up/detect 제외)', () => {
    const mods = effectRollMods(effects, "attack");
    expect(mods.every((m) => m.kind === "skill")).toBe(true);
    expect(sum(mods)).toBe(3 + 2 + 1);
  });

  it('"defense" 요청 — all + dodge_up 매치 (attack 전용/crit_up/detect 제외)', () => {
    const mods = effectRollMods(effects, "defense");
    expect(sum(mods)).toBe(2 + 4);
  });

  it('"detect" 요청 — all + detect 매치', () => {
    const mods = effectRollMods(effects, "detect");
    expect(sum(mods)).toBe(2 + 5);
  });

  it('"escape" 요청 — all 만 매치 (다른 전부 제외)', () => {
    const mods = effectRollMods(effects, "escape");
    expect(sum(mods)).toBe(2);
  });

  it("빈 효과 배열 → 빈 결과", () => {
    expect(effectRollMods([], "attack")).toEqual([]);
  });
});

// ─────────────────────────── DICE-07 캡 통합 ───────────────────────────

describe("DICE-07 캡 통합 — validator와 capMods가 이중으로 0% 금지를 지킨다", () => {
  it("v=+9 roll_bonus 는 validator가 리젝하므로 애초에 capMods 에 도달할 데이터가 못 된다", () => {
    const result = validateSkill({
      id: "never-reaches-capmods",
      type: "passive",
      effects: [{ t: "roll_bonus", v: 9, scope: "attack" }],
      tags: ["x"],
    });
    expect(result.ok).toBe(false);
    // 검증에 실패했으므로 이 정의로부터 RollModifier를 만들어 capMods에 넘기는 코드 경로 자체가 없다.
  });

  it("유효한 +6 스킬 모드 두 개가 겹치면 capMods가 합계를 ±9(SKILL_MOD_SUM_CAP)로 축소한다", () => {
    const skillCapOk = validateSkill({
      id: "skill-cap-ok",
      type: "passive",
      effects: [{ t: "roll_bonus", v: 6, scope: "attack" }],
      tags: ["x"],
    });
    expect(skillCapOk.ok).toBe(true);

    const mods: RollModifier[] = [
      { key: "mod.skill.a", kind: "skill", value: 6 },
      { key: "mod.skill.b", kind: "skill", value: 6 },
    ];
    const capped = capMods(mods);
    const total = capped.mods.reduce((s, m) => s + m.value, 0);
    expect(total).toBeCloseTo(SKILL_MOD_SUM_CAP);
    expect(capped.skillCapApplied).toBe(true);
  });
});
