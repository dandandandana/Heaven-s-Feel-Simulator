// T7 CBT-B — combatMath 순수 계산부 테스트.
// 굴림이 필요한 경로는 RollRecord 를 직접 조립해 먹여 결과를 못 박는다(완전 결정적).

import { describe, it, expect } from "vitest";

import type { Servant, ServantClass } from "../data/types";
import { CLASS_RANGE } from "../data/config/classes";
import {
  AFFECTION_ROLL_MOD,
  ATK_BASE,
  CRIT_BONUS_DMG,
  DMG_REDUCE,
  DMG_REDUCE_CRIT,
  ESCAPE_PENALTY_DAYS,
  HP_MAX,
  LUCK_SURVIVE_HP,
  MIN_DAMAGE,
  NP_BASE_DMG,
  NP_GAUGE_FULL,
  NP_RANK_MULT,
  OVERWHELM_BONUS_DMG,
} from "../data/config/combat";
import { DC_STANDARD, LUCK_SAVE_DC, LUCK_SAVE_SITUATION } from "../data/config/dice";

import type { RollOutcome, RollRecord } from "./diceTypes";
import { statBonus } from "./dice";
import type { GameState } from "./state";
import { createInitialState, updateFaction } from "./state";
import { addClue, grantTrueName, initIntelMatrix } from "./systems/intel";
import { initCombat, startCombatActions } from "./reducer/combatReducer";
import { gameReducer } from "./reducer";
import {
  affectionRollMod,
  affectionTier,
  applyDamage,
  applyEscapePenalty,
  applyLuckSaveResult,
  applyReduction,
  attackRollSpec,
  availableNpResponses,
  buildBaseMods,
  computeAttackOutcome,
  computeStrikeDamage,
  consumeCombatBuff,
  endOfTurnRegen,
  initiativeBySpeed,
  luckSaveSpec,
  npDamageOf,
  npRankMultiplier,
  readAttackRecord,
  reductionAmount,
  statusMods,
  turnOrder,
} from "./systems/combatMath";

// ─────────────────────────── 픽스처 ───────────────────────────

const SEED = "t7-combatmath-seed";
const PLAYER_ID = 9101;
const ENEMY_ID = 9102;

type Stats = Servant["stats"];
const B_STATS: Stats = {
  strength: "B",
  endurance: "B",
  agility: "B",
  mana: "B",
  luck: "B",
  np: "B",
};

function mkServant(id: number, cls: ServantClass, stats: Partial<Stats> = {}): Servant {
  return {
    id,
    name: `test-${cls}-${id}`,
    class: cls,
    stats: { ...B_STATS, ...stats },
    classSkills: [],
    personalSkills: [],
    noblePhantasm: { name: "np", ruby: "np", rank: "B", type: "대인보구", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

interface SetupOpts {
  playerClass?: ServantClass;
  enemyClass?: ServantClass;
  playerStats?: Partial<Stats>;
  enemyStats?: Partial<Stats>;
  distance?: 0 | 1 | 2 | 3 | 4;
  withIntel?: boolean;
}

function setup(opts: SetupOpts = {}): GameState {
  let state = createInitialState({
    seed: SEED,
    participants: [
      mkServant(PLAYER_ID, opts.playerClass ?? "Saber", opts.playerStats),
      mkServant(ENEMY_ID, opts.enemyClass ?? "Saber", opts.enemyStats),
    ],
    playerServantId: PLAYER_ID,
    fateSetting: 3,
  });
  if (opts.withIntel !== false) state = { ...state, intel: initIntelMatrix([0, 1]) };
  state = initCombat(state, {
    enemyFactionId: 1,
    initialDistance: opts.distance ?? 1,
    chooser: "player",
  });
  return startCombatActions(state);
}

function mkCheckRecord(outcome: RollOutcome, natural = 16): RollRecord {
  return {
    id: 1,
    day: 1,
    actorFactionId: 0,
    purposeKey: "roll.purpose.luckSave",
    result: {
      natural,
      mods: [],
      modTotal: 0,
      total: natural,
      dc: DC_STANDARD,
      outcome,
      margin: natural - DC_STANDARD,
      capsApplied: { skillCap: false, gapCap: false },
    },
    rerollCount: 0,
  };
}

/** a측 = 첫 인자. 대항 판정 RollRecord 조립 */
function mkOpposedRecord(
  aNatural: number,
  bNatural: number,
  aWon: boolean,
  margin: number,
): RollRecord {
  return {
    id: 1,
    day: 1,
    actorFactionId: 0,
    purposeKey: "roll.purpose.attack",
    result: {
      natural: aNatural,
      mods: [],
      modTotal: 0,
      total: aNatural,
      outcome: aWon ? "success" : "failure",
      margin: aWon ? margin : -margin,
      capsApplied: { skillCap: false, gapCap: false },
    },
    opposed: {
      vsFactionId: 1,
      result: {
        natural: bNatural,
        mods: [],
        modTotal: 0,
        total: bNatural,
        outcome: aWon ? "failure" : "success",
        margin: aWon ? -margin : margin,
        capsApplied: { skillCap: false, gapCap: false },
      },
      won: aWon,
    },
    rerollCount: 0,
  };
}

// ─────────────────────── 친밀도 보정 ───────────────────────

describe("affection roll modifier", () => {
  it("maps the six tiers onto the ±1.5 roll band", () => {
    expect(affectionTier(0)).toBe("hostile");
    expect(affectionTier(19.9)).toBe("hostile");
    expect(affectionTier(20)).toBe("wary");
    expect(affectionTier(40)).toBe("neutral");
    expect(affectionTier(65)).toBe("trusting");
    expect(affectionTier(80)).toBe("intimate");
    expect(affectionTier(90)).toBe("devoted");
    expect(affectionTier(100)).toBe("devoted");

    expect(affectionRollMod(95)).toBe(1.5);
    expect(affectionRollMod(50)).toBe(0);
    expect(affectionRollMod(5)).toBe(-1.5);
    expect(AFFECTION_ROLL_MOD.devoted).toBeGreaterThan(AFFECTION_ROLL_MOD.hostile);
  });
});

// ─────────────────────── 피해식 (CBT-01) ───────────────────────

describe("strike damage (CBT-01)", () => {
  it("is flat inside the optimal range", () => {
    expect(computeStrikeDamage(CLASS_RANGE.Saber, 1, false, false)).toBe(ATK_BASE);
    expect(computeStrikeDamage(CLASS_RANGE.Archer, 2, false, false)).toBe(ATK_BASE);
  });

  it("applies the class range multiplier (Archer at 0 → 0.4×)", () => {
    expect(computeStrikeDamage(CLASS_RANGE.Archer, 0, false, false)).toBe(Math.round(ATK_BASE * 0.4));
    expect(computeStrikeDamage(CLASS_RANGE.Archer, 0, false, false)).toBe(7);
    expect(computeStrikeDamage(CLASS_RANGE.Saber, 2, false, false)).toBe(9); // 0.5×
    expect(computeStrikeDamage(CLASS_RANGE.Caster, 1, false, false)).toBe(5); // 0.3× → round(5.4)
  });

  it("adds the crit and overwhelm bonuses on top of the multiplier", () => {
    expect(computeStrikeDamage(CLASS_RANGE.Saber, 1, true, false)).toBe(ATK_BASE + CRIT_BONUS_DMG);
    expect(computeStrikeDamage(CLASS_RANGE.Saber, 1, false, true)).toBe(ATK_BASE + OVERWHELM_BONUS_DMG);
    expect(computeStrikeDamage(CLASS_RANGE.Saber, 1, true, true)).toBe(
      ATK_BASE + CRIT_BONUS_DMG + OVERWHELM_BONUS_DMG,
    );
    expect(computeStrikeDamage(CLASS_RANGE.Archer, 0, true, false)).toBe(7 + CRIT_BONUS_DMG);
  });
});

describe("attack outcome", () => {
  const roll = (aNat: number, won: boolean, margin: number) =>
    readAttackRecord(mkOpposedRecord(aNat, 10, won, margin), true);

  it("natural 1 is a fumble and never hits", () => {
    const outcome = computeAttackOutcome(roll(1, true, 20), CLASS_RANGE.Saber, 1);
    expect(outcome.fumble).toBe(true);
    expect(outcome.hit).toBe(false);
    expect(outcome.rawDamage).toBe(0);
  });

  it("natural 32 is a crit and adds damage when it lands", () => {
    const outcome = computeAttackOutcome(roll(32, true, 4), CLASS_RANGE.Saber, 1);
    expect(outcome.crit).toBe(true);
    expect(outcome.overwhelm).toBe(false);
    expect(outcome.rawDamage).toBe(ATK_BASE + CRIT_BONUS_DMG);
  });

  it("margin ≥ 10 is overwhelming", () => {
    expect(computeAttackOutcome(roll(20, true, 10), CLASS_RANGE.Saber, 1).overwhelm).toBe(true);
    expect(computeAttackOutcome(roll(20, true, 9.5), CLASS_RANGE.Saber, 1).overwhelm).toBe(false);
  });

  it("losing the contest deals nothing", () => {
    const outcome = computeAttackOutcome(roll(20, false, 12), CLASS_RANGE.Saber, 1);
    expect(outcome.hit).toBe(false);
    expect(outcome.rawDamage).toBe(0);
  });

  it("normalizes the record regardless of which side rolled as 'a'", () => {
    // 플레이어가 방어측(a)일 때: a가 이기면 = 공격측이 빗나간 것
    const asDefender = readAttackRecord(mkOpposedRecord(28, 3, true, 11), false);
    expect(asDefender.attackerNatural).toBe(3);
    expect(asDefender.defenderNatural).toBe(28);
    expect(asDefender.attackerWon).toBe(false);
    expect(asDefender.margin).toBe(11);
  });
});

// ─────────────────────── 피해 감소 (CBT-03) ───────────────────────

describe("damage reduction (CBT-03)", () => {
  it("reduces by 6 on success and 12 on crit", () => {
    expect(reductionAmount("success")).toBe(DMG_REDUCE);
    expect(reductionAmount("critSuccess")).toBe(DMG_REDUCE_CRIT);
    expect(reductionAmount("failure")).toBe(0);
    expect(reductionAmount("critFailure")).toBe(0);
  });

  it("guard scale trades up one step (진명 특정 시에만 열린다)", () => {
    expect(reductionAmount("success", "guard")).toBe(DMG_REDUCE_CRIT);
    expect(reductionAmount("critSuccess", "guard")).toBe(DMG_REDUCE_CRIT + DMG_REDUCE);
    expect(reductionAmount("failure", "guard")).toBe(0);
  });

  it("floors damage at 1 — never 0 (DICE-07 정신)", () => {
    expect(applyReduction(ATK_BASE, DMG_REDUCE)).toBe(12);
    expect(applyReduction(ATK_BASE, DMG_REDUCE_CRIT)).toBe(6);
    expect(applyReduction(5, DMG_REDUCE_CRIT)).toBe(MIN_DAMAGE);
    expect(applyReduction(0, 0)).toBe(MIN_DAMAGE);
  });
});

// ─────────────────────── 보구 배율 (CBT-07) ───────────────────────

describe("noble phantasm rank multiplier (CBT-07)", () => {
  it("follows the config table for plain ranks", () => {
    expect(npRankMultiplier("E")).toBe(NP_RANK_MULT.E);
    expect(npRankMultiplier("C")).toBe(NP_RANK_MULT.C);
    expect(npRankMultiplier("A")).toBe(NP_RANK_MULT.A);
    expect(npRankMultiplier("EX")).toBe(NP_RANK_MULT.EX);
  });

  it("interpolates ± ranks", () => {
    expect(npRankMultiplier("A+")).toBeCloseTo(1.35, 5);
    expect(npRankMultiplier("A++")).toBeCloseTo(1.4, 5);
    expect(npRankMultiplier("B-")).toBeCloseTo(1.1, 5);
    expect(npRankMultiplier("A++")).toBeLessThan(NP_RANK_MULT.EX);
    expect(npRankMultiplier("A++")).toBeGreaterThan(NP_RANK_MULT.A);
  });

  it("falls back to C for unknown / missing ranks", () => {
    expect(npRankMultiplier("?")).toBe(NP_RANK_MULT.C);
    expect(npRankMultiplier("None")).toBe(NP_RANK_MULT.C);
    expect(npRankMultiplier("")).toBe(NP_RANK_MULT.C);
    expect(npRankMultiplier(undefined)).toBe(NP_RANK_MULT.C);
    expect(npRankMultiplier(null)).toBe(NP_RANK_MULT.C);
    expect(npRankMultiplier("???")).toBe(NP_RANK_MULT.C);
  });

  it("resolves range notation by its first rank (E~A++ → E)", () => {
    expect(npRankMultiplier("E~A++")).toBe(NP_RANK_MULT.E);
  });

  it("scales NP damage off the base value only", () => {
    const c = mkServant(1, "Saber", { np: "C" });
    const ex = mkServant(2, "Saber", { np: "EX" });
    expect(npDamageOf(c)).toBe(NP_BASE_DMG);
    expect(npDamageOf(ex)).toBe(Math.round(NP_BASE_DMG * NP_RANK_MULT.EX));
    expect(npDamageOf(null)).toBe(NP_BASE_DMG);
  });
});

// ─────────────────────── 보정 조립 (단일 진입점) ───────────────────────

describe("buildBaseMods — the single assembly point", () => {
  const sum = (mods: { value: number }[]): number => mods.reduce((a, m) => a + m.value, 0);

  it("picks the stat by purpose (근력 명중 / 내구 버티기 / 민첩 회피)", () => {
    const state = setup({
      playerStats: { strength: "A", endurance: "E", agility: "EX" },
    });
    const ref = { state, combat: state.combat!, side: "player" as const };

    const attack = buildBaseMods(ref, "attack").find((m) => m.kind === "stat");
    const defense = buildBaseMods(ref, "defense").find((m) => m.kind === "stat");
    const evade = buildBaseMods(ref, "evade").find((m) => m.kind === "stat");

    expect(attack?.key).toBe("mod.stat.strength");
    expect(attack?.value).toBe(statBonus(7));
    expect(defense?.key).toBe("mod.stat.endurance");
    expect(defense?.value).toBe(statBonus(3));
    expect(evade?.key).toBe("mod.stat.agility");
    expect(evade?.value).toBe(statBonus(8));
  });

  it("carries stance mods (공세 +2공/−2방)", () => {
    const state = setup();
    const ref = { state, combat: state.combat!, side: "player" as const };
    expect(buildBaseMods(ref, "attack").some((m) => m.kind === "stance" && m.value === 2)).toBe(true);
    expect(buildBaseMods(ref, "defense").some((m) => m.kind === "stance" && m.value === -2)).toBe(true);
  });

  it("carries the class range roll penalty on attacks only (CBT-11)", () => {
    const state = setup({ playerClass: "Caster", distance: 0 });
    const ref = { state, combat: state.combat!, side: "player" as const };
    const attack = buildBaseMods(ref, "attack").find((m) => m.key === "mod.range.penalty");
    expect(attack?.value).toBe(-4);
    expect(buildBaseMods(ref, "defense").some((m) => m.key === "mod.range.penalty")).toBe(false);
  });

  it("folds the affection tier in as a situation mod", () => {
    const base = setup();
    const devoted = updateFaction(base, 0, { affection: 95 });
    const hostile = updateFaction(base, 0, { affection: 5 });

    const mod = (s: GameState) =>
      buildBaseMods({ state: s, combat: s.combat!, side: "player" }, "attack").find((m) =>
        m.key.startsWith("mod.affection."),
      );
    expect(mod(devoted)?.value).toBe(1.5);
    expect(mod(hostile)?.value).toBe(-1.5);
    // 중립(기본 50)이면 0 보정은 아예 실리지 않는다
    expect(mod(base)).toBeUndefined();
  });

  it("folds nextCombatBuff in exactly once (MANA-04 대성공 +3)", () => {
    const state = updateFaction(setup(), 0, { nextCombatBuff: 3 });
    const mods = buildBaseMods({ state, combat: state.combat!, side: "player" }, "attack");
    const buffs = mods.filter((m) => m.key === "mod.buff.manaSupply");
    expect(buffs.length).toBe(1);
    expect(buffs[0].value).toBe(3);
    expect(buffs[0].kind).toBe("situation");

    // 소모 후에는 사라진다
    const spent = consumeCombatBuff(state, 0);
    expect(spent.factions[0].nextCombatBuff).toBe(0);
    expect(
      buildBaseMods({ state: spent, combat: spent.combat!, side: "player" }, "attack").some(
        (m) => m.key === "mod.buff.manaSupply",
      ),
    ).toBe(false);
  });

  it("applies the INFO cap asymmetrically — player ≤ +6, AI ≤ +2 (INFO-06)", () => {
    let state = setup();
    let matrix = state.intel!;
    for (const axis of ["weapon", "origin", "gender", "trait"] as const) {
      matrix = addClue(matrix, 0, 1, axis).matrix; // 플레이어가 적을 완전 특정
      matrix = addClue(matrix, 1, 0, axis).matrix; // 적도 플레이어를 완전 특정
    }
    matrix = grantTrueName(matrix, 0, 1);
    matrix = grantTrueName(matrix, 1, 0);
    state = { ...state, intel: matrix };

    const playerInfo = buildBaseMods(
      { state, combat: state.combat!, side: "player" },
      "attack",
    ).find((m) => m.kind === "info");
    const enemyInfo = buildBaseMods(
      { state, combat: state.combat!, side: "enemy" },
      "attack",
    ).find((m) => m.kind === "info");

    expect(playerInfo?.value).toBe(6);
    expect(enemyInfo?.value).toBe(2);
  });

  // DICE-01 은 정보보정을 판정 일반의 항으로 규정한다 — 명중 전용이 아니다.
  // 명중에만 얹으면 약캐가 정보로 살 수 있는 건 피해 레이스의 절반뿐이라
  // §8.1 "약캐 역전 계산"이 성립하지 않는다 (T17 측정에서 드러난 결함).
  it("applies the info mod to every judgment purpose (DICE-01)", () => {
    let state = setup();
    state = { ...state, intel: addClue(state.intel!, 0, 1, "weapon").matrix };
    for (const purpose of ["attack", "defense", "evade"] as const) {
      const mods = buildBaseMods({ state, combat: state.combat!, side: "player" }, purpose);
      const info = mods.find((m) => m.kind === "info");
      expect(info?.value, `${purpose} 판정에 정보 보정이 없다`).toBe(1);
    }
  });

  it("leaves the T8 status seam empty for now", () => {
    const state = setup();
    expect(statusMods(state.combat!.player, "attack")).toEqual([]);
  });

  it("never emits zero-valued noise", () => {
    const state = setup();
    for (const purpose of ["attack", "defense", "evade"] as const) {
      const mods = buildBaseMods({ state, combat: state.combat!, side: "player" }, purpose);
      expect(mods.every((m) => m.value !== 0)).toBe(true);
    }
  });

  it("puts the player's die on side a in both attack and defense specs", () => {
    const state = setup();
    const combat = state.combat!;
    const attacking = attackRollSpec(state, combat, "player", false, "player");
    const defending = attackRollSpec(state, combat, "enemy", false, "player");

    // 공격 스펙: a = 근력 / 방어 스펙: a = 내구
    expect(attacking.mods.some((m) => m.key === "mod.stat.strength")).toBe(true);
    expect(attacking.advantaged).toBe("b");
    expect(defending.mods.some((m) => m.key === "mod.stat.endurance")).toBe(true);
    expect(defending.opposedMods?.some((m) => m.key === "mod.stat.strength")).toBe(true);
    expect(defending.advantaged).toBe("a");

    // 회피 지정 시 방어측은 민첩으로 굴린다
    const evading = attackRollSpec(state, combat, "enemy", true, "player");
    expect(evading.mods.some((m) => m.key === "mod.stat.agility")).toBe(true);
  });
});

// ─────────────────────── 행운 세이브 (DICE-13) ───────────────────────

describe("luck save (DICE-13 / 부록 B)", () => {
  it("builds the spec from 부록 B: d32 + 행운보정 − 5 vs DC 22", () => {
    const spec = luckSaveSpec(mkServant(1, "Saber", { luck: "A" }));
    expect(spec.dc).toBe(LUCK_SAVE_DC);
    expect(spec.mods[0].value).toBe(statBonus(7)); // 행운 A = +4.5
    expect(spec.mods[1].value).toBe(LUCK_SAVE_SITUATION);
    expect(spec.mods[0].value + spec.mods[1].value).toBeCloseTo(-0.5, 5);
  });

  it("survives at HP 12 on success and burns the once-per-combat charge", () => {
    const state = setup();
    const dying: GameState = {
      ...state,
      combat: { ...state.combat!, player: { ...state.combat!.player, hp: 0 } },
    };
    const saved = applyLuckSaveResult(dying, "player", mkCheckRecord("success", 29));
    expect(saved.combat?.player.hp).toBe(LUCK_SURVIVE_HP);
    expect(saved.combat?.player.luckSaveUsed).toBe(true);
    expect(saved.log.at(-1)?.key).toBe("log.combat.luckSave");
  });

  it("dies on failure and still consumes the charge", () => {
    const state = setup();
    const dying: GameState = {
      ...state,
      combat: { ...state.combat!, player: { ...state.combat!.player, hp: 0 } },
    };
    const dead = applyLuckSaveResult(dying, "player", mkCheckRecord("failure", 4));
    expect(dead.combat?.player.hp).toBe(0);
    expect(dead.combat?.player.luckSaveUsed).toBe(true);
    expect(dead.log.at(-1)?.key).toBe("log.combat.defeated");
  });

  it("fires automatically on a lethal blow, and only once per combat", () => {
    const state = setup({ playerStats: { luck: "EX" } });
    const brink: GameState = {
      ...state,
      combat: { ...state.combat!, player: { ...state.combat!.player, hp: 1 } },
    };

    // LUCK_SAVE_INTERACTIVE=true: 플레이어 세이브는 pendingRoll 로 파킹된다(운명점 재굴림 가능).
    // 확정으로 밀어 continuation(resume "luckSave")까지 검증한다.
    const parked = applyDamage(brink, "player", 40, { logKey: "log.combat.hit", skipReduction: true });
    expect(parked.pendingRoll?.record.purposeKey).toBe("roll.purpose.luckSave");
    const first = gameReducer(parked, { type: "confirmRoll" });
    const saveRoll = first.rollLog.find((r) => r.purposeKey === "roll.purpose.luckSave");
    expect(saveRoll, "행운 세이브가 자동 발동해야 한다").toBeDefined();

    const survived =
      saveRoll!.result.outcome === "success" || saveRoll!.result.outcome === "critSuccess";
    expect(first.combat?.player.hp).toBe(survived ? LUCK_SURVIVE_HP : 0);
    expect(first.combat?.player.luckSaveUsed).toBe(true);

    // 두 번째 치명타에는 더 이상 굴리지 않는다 → 확정 사망
    const rollsBefore = first.rollLog.length;
    const second = applyDamage(first, "player", 40, {
      logKey: "log.combat.hit",
      skipReduction: true,
    });
    expect(second.combat?.player.hp).toBe(0);
    expect(
      second.rollLog.filter((r) => r.purposeKey === "roll.purpose.luckSave").length,
    ).toBe(first.rollLog.filter((r) => r.purposeKey === "roll.purpose.luckSave").length);
    expect(second.rollLog.length).toBe(rollsBefore);
  });

  it("does not fire on a survivable hit", () => {
    const state = setup();
    const hit = applyDamage(state, "enemy", 10, {
      logKey: "log.combat.hit",
      skipReduction: true,
    });
    expect(hit.combat?.enemy.hp).toBe(HP_MAX - 10);
    expect(hit.combat?.enemy.luckSaveUsed).toBe(false);
    expect(hit.rollLog.some((r) => r.purposeKey === "roll.purpose.luckSave")).toBe(false);
  });
});

// ─────────────────────── NP 게이지 경제 (MANA-01) ───────────────────────

describe("np gauge economy (MANA-01)", () => {
  it("grants +12 to whoever eats a hit", () => {
    const state = setup();
    const hit = applyDamage(state, "enemy", 10, {
      logKey: "log.combat.hit",
      skipReduction: true,
    });
    expect(hit.combat?.enemy.npGauge).toBe(12);
    expect(hit.combat?.player.npGauge).toBe(0);
  });

  it("regenerates (mana − 5) × 2 per turn on both sides", () => {
    const state = setup({ playerStats: { mana: "A" }, enemyStats: { mana: "C" } });
    const combat = { ...state.combat! };
    combat.player = { ...combat.player, npGauge: 0 };
    combat.enemy = { ...combat.enemy, npGauge: 0 };
    endOfTurnRegen(state, combat);
    expect(combat.player.npGauge).toBe(4); // 마력 A(7) → (7−5)×2
    expect(combat.enemy.npGauge).toBe(0); // 마력 C(5) → 0
  });

  it("clamps the gauge at the full value", () => {
    const state = setup({ playerStats: { mana: "EX" } });
    const combat = { ...state.combat! };
    combat.player = { ...combat.player, npGauge: NP_GAUGE_FULL - 1 };
    combat.enemy = { ...combat.enemy };
    endOfTurnRegen(state, combat);
    expect(combat.player.npGauge).toBe(NP_GAUGE_FULL);
  });
});

// ─────────────────────── NP 대응 잠금 (INFO-10) ───────────────────────

describe("availableNpResponses (INFO-10)", () => {
  it("locks guard and counterNp until the true name is known", () => {
    const state = setup();
    const options = availableNpResponses(state, "player");
    expect(options).toContain("evade");
    expect(options).toContain("sealEscape"); // 시작 영주 3획
    expect(options).toContain("disengage");
    expect(options).not.toContain("guard");
    expect(options).not.toContain("counterNp");
  });

  it("opens guard once the true name is known, counterNp only with a full gauge", () => {
    let state = setup();
    state = { ...state, intel: grantTrueName(state.intel!, 0, 1) };
    expect(availableNpResponses(state, "player")).toContain("guard");
    expect(availableNpResponses(state, "player")).not.toContain("counterNp");

    const charged: GameState = {
      ...state,
      combat: {
        ...state.combat!,
        player: { ...state.combat!.player, npGauge: NP_GAUGE_FULL },
      },
    };
    expect(availableNpResponses(charged, "player")).toContain("counterNp");

    // 보구봉쇄면 맞보구는 다시 잠긴다 (CBT-19 "약캐의 생명줄")
    const sealed: GameState = {
      ...charged,
      combat: {
        ...charged.combat!,
        player: {
          ...charged.combat!.player,
          statuses: [{ id: "npSeal", stacks: 1, turns: 2 }],
        },
      },
    };
    expect(availableNpResponses(sealed, "player")).not.toContain("counterNp");
  });

  it("drops sealEscape without command seals", () => {
    const state = updateFaction(setup(), 0, { commandSeals: 0 });
    expect(availableNpResponses(state, "player")).not.toContain("sealEscape");
  });
});

// ─────────────────────── 선공권 / 퇴장 ───────────────────────

describe("initiative (CBT-04)", () => {
  it("goes to the faster side, ties to the player — no extra roll", () => {
    const fast = setup({ enemyStats: { agility: "A+" } });
    expect(initiativeBySpeed(fast, fast.combat!)).toBe("enemy");

    const even = setup();
    expect(initiativeBySpeed(even, even.combat!)).toBe("player");

    const slow = setup({ playerStats: { agility: "EX" } });
    expect(initiativeBySpeed(slow, slow.combat!)).toBe("player");

    expect(turnOrder("player")).toEqual(["player", "enemy"]);
    expect(turnOrder("enemy")).toEqual(["enemy", "player"]);
  });
});

describe("escape penalty", () => {
  it("stamps 2 days on the escaping faction (적용은 T10)", () => {
    const state = applyEscapePenalty(setup(), 0);
    expect(state.factions[0].escapePenaltyDaysLeft).toBe(ESCAPE_PENALTY_DAYS);
    expect(state.factions[0].escapePenaltyDaysLeft).toBe(2);
    expect(state.factions[1].escapePenaltyDaysLeft).toBe(0);
  });
});
