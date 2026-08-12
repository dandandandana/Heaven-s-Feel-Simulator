// T9 DATA — 클래스 스킬 탐지(findClassSkillRank/servantClassSkillEffects) + 특공 +
// 맵 보너스 집계 테스트. 결정적(랜덤 없음). ko 접두사는 실제 프로덕션 값(src/i18n/skillKeys.ts)을
// 그대로 써서 "UI가 getSkillPrefixes(lang) 결과를 직접 넘길 수 있다"를 검증한다.

import { describe, expect, it } from "vitest";

import type { Servant, ServantClass } from "../data/types";
import { NP_SPECIAL_ATTACKS } from "../data/specialAttacks";
import { SERVANT_TRAITS } from "../data/traits";
import { SKILL_PREFIXES } from "../i18n/skillKeys";

import {
  combatSkillMods,
  findClassSkillRank,
  mapSkillBonuses,
  servantClassSkillEffects,
  specialAttackRollBonus,
} from "./systems/classSkillFx";
import type { SkillPrefixes } from "./systems/classSkillFx";

// SKILL_PREFIXES.ko 는 engine 의 SkillPrefixes 타입이지만 필드명이 완전히 같으므로
// 구조적으로 core의 로컬 SkillPrefixes 타입에 그대로 대입된다(문서화된 설계 의도).
const KO: SkillPrefixes = SKILL_PREFIXES.ko;

function mkServant(id: number, cls: ServantClass, skillNames: string[]): Servant {
  return {
    id,
    name: `fx-test-${id}`,
    class: cls,
    stats: { strength: "B", endurance: "B", agility: "B", mana: "B", luck: "B", np: "B" },
    classSkills: skillNames.map((name) => ({ name, detail: "" })),
    personalSkills: [],
    noblePhantasm: { name: "np", ruby: "np", rank: "B", type: "대인보구", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

// ─────────────────────────── findClassSkillRank ───────────────────────────

describe("findClassSkillRank — 접두사 매칭 (engine/combat.ts 재구현)", () => {
  it('"대 마력 A" → magicResistance rank A, score 7', () => {
    const servant = mkServant(1, "Saber", ["대 마력 A"]);
    const found = findClassSkillRank(servant, KO.magicResistance);
    expect(found).toEqual({ rank: "A", score: 7 });
  });

  it('"기승 C" → riding rank C, score 5', () => {
    const servant = mkServant(2, "Rider", ["기승 C"]);
    const found = findClassSkillRank(servant, KO.riding);
    expect(found).toEqual({ rank: "C", score: 5 });
  });

  it('"광화 EX" → madEnhancement rank EX, score 8', () => {
    const servant = mkServant(3, "Berserker", ["광화 EX"]);
    const found = findClassSkillRank(servant, KO.madEnhancement);
    expect(found).toEqual({ rank: "EX", score: 8 });
  });

  it("접두사가 매칭되지 않으면 null", () => {
    const servant = mkServant(4, "Saber", ["직감 A"]);
    expect(findClassSkillRank(servant, KO.magicResistance)).toBeNull();
  });
});

// ─────────────────────────── servantClassSkillEffects ───────────────────────────

describe("servantClassSkillEffects — 전체 스윕", () => {
  it("보유한 클래스 스킬 각각의 효과를 뽑는다 (대마력 A + 기승 C)", () => {
    const servant = mkServant(10, "Rider", ["대 마력 A", `${KO.riding} C`]);
    const entries = servantClassSkillEffects(servant, KO);

    expect(entries).toHaveLength(2);

    const magic = entries.find((e) => e.skillId === "magicResistance");
    expect(magic).toBeDefined();
    expect(magic?.score).toBe(7);
    expect(magic?.effects).toEqual([{ t: "roll_bonus", v: 4, scope: "magicDefense" }]);

    const riding = entries.find((e) => e.skillId === "riding");
    expect(riding).toBeDefined();
    expect(riding?.score).toBe(5);
    // score=5 → move_bonus 임계 충족(≥5) + distance ceil(rb(5)/2)=1 + escape rb(5)=2
    expect(riding?.effects).toEqual([
      { t: "move_bonus", v: 1 },
      { t: "roll_bonus", v: 1, scope: "distance" },
      { t: "roll_bonus", v: 2, scope: "escape" },
    ]);
  });

  it("보유 스킬이 없으면 빈 배열", () => {
    const servant = mkServant(11, "Saber", ["직감 A"]);
    expect(servantClassSkillEffects(servant, KO)).toEqual([]);
  });
});

// ─────────────────────────── combatSkillMods ───────────────────────────

describe("combatSkillMods — T10 배선용 판정 보정 조회", () => {
  it("대마력 A 서번트의 magicDefense 보정은 kind:skill, value: rb(7)=4", () => {
    const servant = mkServant(20, "Saber", ["대 마력 A"]);
    const mods = combatSkillMods(servant, KO, "magicDefense");
    expect(mods).toEqual([{ key: "mod.skill.rollBonus", kind: "skill", value: 4 }]);
  });

  it("무관한 scope 를 물으면 빈 배열", () => {
    const servant = mkServant(21, "Saber", ["대 마력 A"]);
    expect(combatSkillMods(servant, KO, "attack")).toEqual([]);
  });
});

// ─────────────────────────── mapSkillBonuses ───────────────────────────

describe("mapSkillBonuses — T3 vision/movement 파라미터 심 집계", () => {
  it("기척감지 B + 기척 차단 A → conceal/detect/vision 집계", () => {
    const servant = mkServant(30, "Assassin", [`${KO.presenceDetection} B`, `${KO.presenceConcealment} A`]);
    const bonuses = mapSkillBonuses(servant, KO);
    // presenceDetection score=6(B) → vision_bonus 1, roll_bonus{detect, rb(6)=3}
    // presenceConcealment score=7(A) → conceal rb(7)=4 (+ crit_up, 맵 보너스에는 미반영)
    expect(bonuses).toEqual({ conceal: 4, detect: 3, vision: 1, move: 0 });
  });

  it("클래스 스킬이 없으면 전부 0", () => {
    const servant = mkServant(31, "Saber", []);
    expect(mapSkillBonuses(servant, KO)).toEqual({ conceal: 0, detect: 0, vision: 0, move: 0 });
  });
});

// ─────────────────────────── specialAttackRollBonus ───────────────────────────

describe("specialAttackRollBonus — NP_SPECIAL_ATTACKS ∩ SERVANT_TRAITS", () => {
  it("실제 데이터 쌍(지크프리트 6 → dragon 특공, 모드레드 76 → dragon 보유)에서 +3 성립", () => {
    // 사전 조건 확인 — 데이터 드리프트 시 이 테스트가 먼저 깨져서 알려준다.
    expect(NP_SPECIAL_ATTACKS[6]?.targetTraits).toContain("dragon");
    expect(SERVANT_TRAITS[76]).toContain("dragon");

    const mod = specialAttackRollBonus(6, 76);
    expect(mod).toEqual({ key: "mod.skill.specialAttack", kind: "skill", value: 3 });
  });

  it("특공 대상이 아니면 null (특공 데이터 없는 공격자)", () => {
    expect(specialAttackRollBonus(999999, 76)).toBeNull();
  });

  it("특공은 있으나 방어자가 해당 특성이 없으면 null", () => {
    // id 9 (male/servant/humanoid만) 는 dragon 특성이 없다.
    expect(SERVANT_TRAITS[9]).not.toContain("dragon");
    expect(specialAttackRollBonus(6, 9)).toBeNull();
  });
});
