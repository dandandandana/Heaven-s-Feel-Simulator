// T6 CBT-A — 전투 셸 테스트 (시드 고정, 완전 결정적).
// 굴림이 개입하는 경로는 인라인 경로(resolveTurnInline)로 돌리되,
// **거리 대항이 실제로 굴러가지 않는 배치**(양측 hold)를 골라 결과를 못 박는다.
// 거리 대항 자체는 순수 함수(computeDistanceOutcome)로 따로 검증한다.

import { describe, it, expect } from "vitest";

import type { Servant, ServantClass } from "../data/types";
import { CLASS_COLORS } from "../data/types";
import { CLASS_RANGE, canAttackAt } from "../data/config/classes";
import { ATK_BASE, HP_MAX, LUCK_SURVIVE_HP, NP_GAUGE_FULL } from "../data/config/combat";
import { DC_STANDARD } from "../data/config/dice";

import type { RollOutcome, RollRecord } from "./diceTypes";
import type { CombatCommand, CombatState, Distance } from "./combatTypes";
import type { GameState } from "./state";
import { createInitialState, updateFaction } from "./state";
import { gameReducer } from "./reducer";
import { stanceAllowsAttack } from "./systems/stances";
import {
  buildProposeMods,
  computeDistanceOutcome,
  distanceContestMods,
  endCombat,
  handleCombatAction,
  initCombat,
  personalityResistMod,
  resolveTurnInline,
  resumeCombatRoll,
  startCombatActions,
  validateCommand,
} from "./reducer/combatReducer";

// ─────────────────────────── 픽스처 ───────────────────────────

const SEED = "t6-combat-seed";

/** PERSONALITY_OVERRIDES(≤432) 와 겹치지 않는 id 대역 → 클래스 기본 성격이 그대로 적용된다 */
function mkServant(id: number, cls: ServantClass, agility = "B"): Servant {
  return {
    id,
    name: `test-${cls}-${id}`,
    class: cls,
    stats: {
      strength: "B",
      endurance: "B",
      agility,
      mana: "B",
      luck: "B",
      np: "B",
    },
    classSkills: [],
    personalSkills: [],
    noblePhantasm: { name: "np", ruby: "np", rank: "B", type: "대인보구", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

const PLAYER_ID = 9001;
const ENEMY_ID = 9002;

/** 진영 0 = 플레이어 / 진영 1 = 적 */
function mkState(playerClass: ServantClass, enemyClass: ServantClass, enemyAgility = "B"): GameState {
  return createInitialState({
    seed: SEED,
    participants: [
      mkServant(PLAYER_ID, playerClass),
      mkServant(ENEMY_ID, enemyClass, enemyAgility),
    ],
    playerServantId: PLAYER_ID,
    fateSetting: 3,
  });
}

interface CombatSetup {
  playerClass?: ServantClass;
  enemyClass?: ServantClass;
  distance?: Distance;
  playerNp?: number;
  enemyNp?: number;
  seals?: number;
  patch?: (combat: CombatState) => void;
}

/** initCombat 후 CombatState 를 직접 손봐 원하는 상황을 만든다 */
function setup(opts: CombatSetup = {}): GameState {
  let state = mkState(opts.playerClass ?? "Saber", opts.enemyClass ?? "Saber");
  if (opts.playerNp !== undefined || opts.seals !== undefined) {
    state = updateFaction(state, 0, {
      ...(opts.playerNp !== undefined ? { npGauge: opts.playerNp } : {}),
      ...(opts.seals !== undefined ? { commandSeals: opts.seals } : {}),
    });
  }
  if (opts.enemyNp !== undefined) state = updateFaction(state, 1, { npGauge: opts.enemyNp });

  state = initCombat(state, {
    enemyFactionId: 1,
    initialDistance: opts.distance ?? 1,
    chooser: "player",
  });
  state = startCombatActions(state);

  if (opts.patch && state.combat) {
    const combat: CombatState = {
      ...state.combat,
      player: { ...state.combat.player },
      enemy: { ...state.combat.enemy },
    };
    opts.patch(combat);
    state = { ...state, combat };
  }
  return state;
}

function mkRecord(outcome: RollOutcome, total: number): RollRecord {
  return {
    id: 1,
    day: 1,
    actorFactionId: 0,
    purposeKey: "roll.purpose.propose",
    result: {
      natural: 12,
      mods: [],
      modTotal: 0,
      total,
      dc: DC_STANDARD,
      outcome,
      margin: total - DC_STANDARD,
      capsApplied: { skillCap: false, gapCap: false },
    },
    rerollCount: 0,
  };
}

const ATTACK_HOLD: CombatCommand = { kind: "attack", move: "hold" };

// ─────────────────────────── initCombat ───────────────────────────

describe("initCombat", () => {
  it("builds a fresh CombatState and parks in combatIntro", () => {
    const state = mkState("Saber", "Archer");
    const next = initCombat(state, { enemyFactionId: 1, initialDistance: 2, chooser: null });

    expect(next.phase).toBe("combatIntro");
    const combat = next.combat;
    expect(combat).not.toBeNull();
    expect(combat?.turn).toBe(1);
    expect(combat?.distance).toBe(2);
    expect(combat?.ended).toBeNull();
    expect(combat?.truce).toBe(false);
    expect(combat?.pendingNp).toBeNull();
    expect(combat?.initialDistanceChooser).toBeNull();
    expect(combat?.player.factionId).toBe(0);
    expect(combat?.enemy.factionId).toBe(1);
    expect(combat?.player.hp).toBe(HP_MAX);
    expect(combat?.enemy.hp).toBe(HP_MAX);
    expect(combat?.player.distanceHeld4).toBe(0);
    expect(next.log.at(-1)?.key).toBe("log.combat.begin");
  });

  it("carries npGauge in from FactionState and writes it back on end", () => {
    const state = setup({ playerNp: 46, enemyNp: 30, seals: 2 });
    expect(state.combat?.player.npGauge).toBe(46);
    expect(state.combat?.enemy.npGauge).toBe(30);

    // 전투 중 게이지가 올랐다고 치고 종료 → FactionState 로 되쓰기 (MANA-01)
    const raised: GameState = {
      ...state,
      combat: {
        ...state.combat!,
        ended: "truce",
        player: { ...state.combat!.player, npGauge: 77 },
      },
    };
    const ended = endCombat(raised);
    expect(ended.phase).toBe("combatEnd");
    expect(ended.factions[0].npGauge).toBe(77);
    expect(ended.factions[1].npGauge).toBe(30);
  });

  it("startCombatActions moves intro → actionSelect", () => {
    const state = mkState("Saber", "Saber");
    const intro = initCombat(state, { enemyFactionId: 1, initialDistance: 1, chooser: "player" });
    expect(startCombatActions(intro).phase).toBe("combatActionSelect");
  });
});

// ─────────────────────── 거리 대항 (CBT-09) ───────────────────────

describe("distance contest (CBT-09)", () => {
  it("overwhelming margin moves the winner two steps and ignores the loser", () => {
    // 압도(≥10): 플레이어 접근 2칸, 적의 후퇴 의도는 무시된다
    expect(computeDistanceOutcome(3, "advance", "retreat", true, 12)).toBe(1);
    // 패자가 플레이어면 적 의도가 2칸 적용
    expect(computeDistanceOutcome(1, "advance", "retreat", false, 12)).toBe(3);
  });

  it("near-tie cancels out (net 0)", () => {
    expect(computeDistanceOutcome(2, "advance", "retreat", true, 2)).toBe(2);
    expect(computeDistanceOutcome(2, "advance", "advance", false, 0)).toBe(2);
  });

  it("normal win moves one step, loser intent ignored", () => {
    expect(computeDistanceOutcome(2, "advance", "retreat", true, 5)).toBe(1);
    expect(computeDistanceOutcome(2, "advance", "retreat", false, 5)).toBe(3);
  });

  it("both holding never rolls / never moves", () => {
    expect(computeDistanceOutcome(2, "hold", "hold", true, 31)).toBe(2);
  });

  it("clamps to 0 and 4", () => {
    expect(computeDistanceOutcome(1, "advance", "hold", true, 12)).toBe(0);
    expect(computeDistanceOutcome(0, "advance", "hold", true, 12)).toBe(0);
    expect(computeDistanceOutcome(3, "retreat", "hold", true, 12)).toBe(4);
    expect(computeDistanceOutcome(4, "retreat", "hold", true, 5)).toBe(4);
  });

  it("applies the Rider distance-contest bonus (CBT-11) and stance distance mods", () => {
    const rider = setup({ enemyClass: "Rider", patch: (c) => { c.enemy.stance = "harass"; } });
    const enemyMods = distanceContestMods(rider, rider.combat!, "enemy");
    const bonus = enemyMods.find((m) => m.key === "mod.class.distanceContest");
    expect(bonus?.value).toBe(2);
    expect(enemyMods.some((m) => m.key === "mod.stance.harass.distance" && m.value === 2)).toBe(true);
    expect(enemyMods.some((m) => m.kind === "stat")).toBe(true);

    const saber = setup({ enemyClass: "Saber" });
    const saberMods = distanceContestMods(saber, saber.combat!, "enemy");
    expect(saberMods.some((m) => m.key === "mod.class.distanceContest")).toBe(false);
  });
});

// ─────────────────────── 커맨드 검증 (CBT-11/15) ───────────────────────

describe("command validation", () => {
  it("blocks Saber attacks at distance 3 but allows Archer", () => {
    const saber = setup({ playerClass: "Saber", distance: 3 });
    const saberResult = validateCommand(saber, ATTACK_HOLD);
    expect(saberResult.ok).toBe(false);
    expect(saberResult.ok === false && saberResult.reasonKey).toBe("combat.reject.rangeBlocked");

    const archer = setup({ playerClass: "Archer", distance: 3 });
    expect(validateCommand(archer, ATTACK_HOLD).ok).toBe(true);
  });

  it("observe stance forgoes attacking", () => {
    expect(stanceAllowsAttack("observe")).toBe(false);
    expect(stanceAllowsAttack("offense")).toBe(true);
    expect(stanceAllowsAttack("harass")).toBe(true);

    const state = setup({ distance: 0, patch: (c) => { c.player.stance = "observe"; } });
    const result = validateCommand(state, ATTACK_HOLD);
    expect(result.ok === false && result.reasonKey).toBe("combat.reject.observeStance");
  });

  it("gates npUnveil on a full gauge, npSeal and pending declarations", () => {
    const empty = setup({ playerNp: 40 });
    const emptyResult = validateCommand(empty, { kind: "npUnveil" });
    expect(emptyResult.ok === false && emptyResult.reasonKey).toBe("combat.reject.npGauge");

    const full = setup({ playerNp: NP_GAUGE_FULL });
    expect(validateCommand(full, { kind: "npUnveil" }).ok).toBe(true);

    const sealed = setup({
      playerNp: NP_GAUGE_FULL,
      patch: (c) => { c.player.statuses = [{ id: "npSeal", stacks: 1, turns: 2 }]; },
    });
    const sealedResult = validateCommand(sealed, { kind: "npUnveil" });
    expect(sealedResult.ok === false && sealedResult.reasonKey).toBe("combat.reject.npSeal");
  });

  it("rejects sealEscape without command seals", () => {
    const state = setup({ seals: 0 });
    const result = validateCommand(state, { kind: "sealEscape" });
    expect(result.ok === false && result.reasonKey).toBe("combat.reject.noSeal");
  });

  it("player unveil resolves inline — enemy responds by policy, NP fires, gauge resets (T7)", () => {
    // npResponsePrompt 는 **적 개방** 전용. 플레이어 개방은 같은 디스패치에서
    // 적 대응(정책) → 발동 → 피해까지 전부 해석된다.
    const state = setup({ playerNp: NP_GAUGE_FULL });
    const next = handleCombatAction(state, {
      type: "combatCommand",
      command: { kind: "npUnveil" },
    });
    expect(next.phase).not.toBe("npResponsePrompt");
    expect(next.log.some((l) => l.key === "log.combat.npDeclare")).toBe(true);
    expect(next.log.some((l) => l.key === "log.combat.npResponse")).toBe(true);
    expect(next.log.some((l) => l.key === "log.combat.npFire")).toBe(true);
    expect(next.combat?.player.npUnveiled).toBe(true);
    // 발동으로 0 이 된 뒤 턴말 자연 재생(마나 B → +2)이 얹힌다
    expect(next.combat?.player.npGauge).toBeLessThan(10);
    expect(next.combat?.pendingNp).toBeNull();
  });
});

// ─────────────────────── 이탈 (CBT-10) ───────────────────────

describe("disengage (CBT-10)", () => {
  // 적 HP를 이탈 임계 아래로 두면 placeholder 정책도 "이탈 + hold" 를 낸다
  // → 양측 hold → 거리 굴림이 아예 없어 결과가 못 박힌다.
  const fleeing = (held: number, distance: Distance = 4): GameState =>
    setup({
      distance,
      patch: (c) => {
        c.enemy.hp = 10;
        c.player.distanceHeld4 = held;
        c.enemy.distanceHeld4 = held;
      },
    });

  it("escapes after holding distance 4 for a turn", () => {
    const next = resolveTurnInline(fleeing(1), { kind: "disengage", move: "hold" });
    expect(next.combat?.ended).toBe("playerEscaped");
    expect(next.phase).toBe("combatEnd");
    expect(next.log.some((l) => l.key === "log.combat.disengaged")).toBe(true);
  });

  it("does not escape on the turn distance 4 is first reached", () => {
    const next = resolveTurnInline(fleeing(0), { kind: "disengage", move: "hold" });
    expect(next.combat?.ended).toBeNull();
    expect(next.combat?.player.distanceHeld4).toBe(1);
    expect(next.phase).toBe("combatActionSelect");
  });

  it("resets distanceHeld4 when distance drops below 4", () => {
    const state = setup({
      distance: 2,
      patch: (c) => {
        c.player.distanceHeld4 = 3;
        c.enemy.distanceHeld4 = 3;
      },
    });
    const next = resolveTurnInline(state, ATTACK_HOLD);
    expect(next.combat?.distance).toBe(2);
    expect(next.combat?.player.distanceHeld4).toBe(0);
    expect(next.combat?.enemy.distanceHeld4).toBe(0);
  });
});

// ─────────────────────── 영주 이탈 (CBT-18) ───────────────────────

describe("sealEscape (CBT-18)", () => {
  it("spends one seal and ends the combat instantly", () => {
    const state = setup({ seals: 3 });
    const next = handleCombatAction(state, {
      type: "combatCommand",
      command: { kind: "sealEscape" },
    });
    expect(next.factions[0].commandSeals).toBe(2);
    expect(next.combat?.ended).toBe("playerEscaped");
    expect(next.phase).toBe("combatEnd");
    expect(next.log.some((l) => l.key === "log.combat.sealEscape")).toBe(true);
  });

  it("is a no-op without seals", () => {
    const state = setup({ seals: 0 });
    const next = handleCombatAction(state, {
      type: "combatCommand",
      command: { kind: "sealEscape" },
    });
    expect(next).toBe(state);
  });
});

// ─────────────────────── 평타 셸 (SEAM T7) ───────────────────────

describe("placeholder strike (SEAM T7)", () => {
  it("trades ATK_BASE damage both ways at a mutually legal range", () => {
    // 세이버 vs 세이버, 거리 1 = 양측 최적 → 둘 다 hold → 거리 굴림 없음
    const next = resolveTurnInline(setup({ distance: 1 }), ATTACK_HOLD);
    expect(next.combat?.player.hp).toBe(HP_MAX - ATK_BASE);
    expect(next.combat?.enemy.hp).toBe(HP_MAX - ATK_BASE);
    expect(next.combat?.turn).toBe(2);
    expect(next.combat?.ended).toBeNull();
  });

  it("combat runs to a terminal state and writes servantAlive back (T7)", () => {
    // 실 파이프라인은 명중/감쇄가 굴림이라 단타 킬을 못 박을 수 없다.
    // 대신 종결 불변식을 검증한다: 누군가 쓰러지거나 이탈/턴캡까지 돌리고,
    // 사망 시 servantAlive 가 진영에 반영되는지 본다.
    // (도중 플레이어 행운 세이브가 파킹되면 confirmRoll 로 밀어준다 — luckSave 배선 검증 겸)
    let s = setup({ distance: 1 });
    for (let i = 0; i < 60 && s.combat && !s.combat.ended; i++) {
      s = resolveTurnInline(s, ATTACK_HOLD);
      while (s.pendingRoll) s = gameReducer(s, { type: "confirmRoll" });
    }
    const ended = s.combat?.ended;
    expect(ended).not.toBeNull();
    expect(s.phase).toBe("combatEnd");
    if (ended === "playerWin") {
      expect(s.factions[1].servantAlive).toBe(false);
      expect(s.factions[0].servantAlive).toBe(true);
    } else if (ended === "enemyWin") {
      expect(s.factions[0].servantAlive).toBe(false);
      expect(s.factions[1].servantAlive).toBe(true);
    }
  });

  it("player lethal parks an interactive luck save; confirmRoll resolves it (T7/DICE-13)", () => {
    // LUCK_SAVE_INTERACTIVE=true: 플레이어가 빈사에 몰리면 행운 세이브가
    // pendingRoll 로 파킹된다(운명점 재굴림 가능). 확정까지 밀어 결말을 검증한다.
    let s = setup({ distance: 1, patch: (c) => { c.player.hp = 1; } });
    let guard = 0;
    while (guard++ < 60 && s.combat && !s.combat.ended && !s.pendingRoll) {
      s = resolveTurnInline(s, ATTACK_HOLD);
    }
    if (s.pendingRoll) {
      expect(s.pendingRoll.record.purposeKey).toBe("roll.purpose.luckSave");
      expect(s.phase).toBe("diceResult");
      s = gameReducer(s, { type: "confirmRoll" });
      if (s.combat?.ended === "enemyWin") {
        expect(s.factions[0].servantAlive).toBe(false);
      } else {
        // 세이브 성공 — 부록 B: "한 뼘이 삶과 죽음을 갈랐다"
        expect(s.combat?.player.hp).toBe(LUCK_SURVIVE_HP);
        expect(s.combat?.player.luckSaveUsed).toBe(true);
      }
    } else {
      // 세이브가 뜨기 전에 전투가 끝났다면 플레이어가 이겼거나 적이 이탈한 것
      expect(s.combat?.ended).not.toBeNull();
    }
  });

  it("whiffs when the attacker's class cannot reach (CBT-11)", () => {
    // 어새신(최적 0)이 거리 3 → blocked. 적도 어새신이라 양측 접근 의도가 생기지만
    // 적 HP를 낮춰 이탈(hold)시키고 플레이어는 hold 로 공격 → 굴림 없이 헛손질만 남는다.
    const state = setup({
      playerClass: "Assassin",
      enemyClass: "Assassin",
      distance: 3,
      patch: (c) => { c.enemy.hp = 10; },
    });
    const next = resolveTurnInline(state, ATTACK_HOLD);
    expect(next.combat?.enemy.hp).toBe(10);
    expect(next.log.some((l) => l.key === "log.combat.outOfRange")).toBe(true);
  });
});

// ─────────────────────── 제안 (CBT-16) ───────────────────────

describe("propose (CBT-16)", () => {
  it("aggressive personalities resist harder than information types", () => {
    expect(personalityResistMod("berserker")).toBe(-9);
    expect(personalityResistMod("avenger")).toBe(-9);
    expect(personalityResistMod("assassin")).toBe(3);
    expect(personalityResistMod("cool")).toBe(0);
    expect(personalityResistMod("royal")).toBe(0);
    expect(personalityResistMod("berserker")).toBeLessThan(personalityResistMod("assassin"));

    const vsBerserker = setup({ enemyClass: "Berserker" });
    const vsAssassin = setup({ enemyClass: "Assassin" });
    const sum = (state: GameState): number =>
      buildProposeMods(state, state.combat!).reduce((acc, m) => acc + m.value, 0);
    expect(sum(vsBerserker)).toBe(-9);
    expect(sum(vsAssassin)).toBe(3);
    expect(sum(vsBerserker)).toBeLessThan(sum(vsAssassin));
  });

  it("parks the check in pendingRoll with a proposeCheck resume", () => {
    const state = setup({ enemyClass: "Berserker" });
    const next = handleCombatAction(state, { type: "combatCommand", command: { kind: "propose" } });
    expect(next.phase).toBe("diceResult");
    expect(next.pendingRoll?.resume.kind).toBe("proposeCheck");
    expect(next.pendingRoll?.spec.dc).toBe(DC_STANDARD);
  });

  it("success ends the combat in a truce", () => {
    const state = setup();
    const next = resumeCombatRoll(state, mkRecord("success", 27), { kind: "proposeCheck" });
    expect(next.combat?.truce).toBe(true);
    expect(next.combat?.ended).toBe("truce");
    expect(next.phase).toBe("combatEnd");
  });

  it("failure breaks the player's posture for a turn (1턴 무방비)", () => {
    const state = setup({ distance: 1 });
    const failed = resumeCombatRoll(state, mkRecord("failure", 14), { kind: "proposeCheck" });
    expect(failed.combat?.ended).toBeNull();
    expect(failed.combat?.player.postureBrokenTurns).toBe(1);
    expect(failed.phase).toBe("combatActionSelect");

    // 무방비 턴: 플레이어 행동이 통째로 소실되고 적 평타만 들어온다
    const punished = resolveTurnInline(failed, ATTACK_HOLD);
    expect(punished.combat?.enemy.hp).toBe(HP_MAX);
    expect(punished.combat?.player.hp).toBe(HP_MAX - ATK_BASE);
    expect(punished.combat?.player.postureBrokenTurns).toBe(0);
    expect(punished.log.some((l) => l.key === "log.combat.postureBroken")).toBe(true);
  });
});

// ─────────────────────── 클래스 간합표 (CBT-11/12) ───────────────────────

describe("class range profiles (CBT-11/12)", () => {
  const ALL_CLASSES = Object.keys(CLASS_COLORS) as ServantClass[];

  it("covers every ServantClass", () => {
    expect(ALL_CLASSES.length).toBe(14);
    for (const cls of ALL_CLASSES) {
      const profile = CLASS_RANGE[cls];
      expect(profile, `missing profile for ${cls}`).toBeDefined();
      expect(profile.optimal[0]).toBeLessThanOrEqual(profile.optimal[1]);
      expect(profile.optimal[0]).toBeGreaterThanOrEqual(0);
      expect(profile.optimal[1]).toBeLessThanOrEqual(4);
      for (const key of Object.keys(profile.penalties)) {
        expect(Number(key)).toBeGreaterThanOrEqual(0);
        expect(Number(key)).toBeLessThanOrEqual(4);
      }
      // 최적 간합 안에서는 절대 공격이 막히지 않는다
      for (let d = profile.optimal[0]; d <= profile.optimal[1]; d++) {
        expect(canAttackAt(profile, d), `${cls} blocked inside optimal range`).toBe(true);
      }
    }
  });

  it("encodes the spec table for the seven basic classes", () => {
    expect(CLASS_RANGE.Saber.optimal).toEqual([0, 1]);
    expect(CLASS_RANGE.Saber.penalties[2]?.dmgMult).toBe(0.5);
    expect(canAttackAt(CLASS_RANGE.Saber, 3)).toBe(false);

    expect(CLASS_RANGE.Archer.optimal).toEqual([2, 3]);
    expect(CLASS_RANGE.Archer.penalties[0]?.dmgMult).toBe(0.4);
    expect(canAttackAt(CLASS_RANGE.Archer, 4)).toBe(true);

    expect(CLASS_RANGE.Lancer.penalties[0]?.rollMod).toBe(-1);
    expect(CLASS_RANGE.Rider.distanceContestBonus).toBe(2);
    expect(CLASS_RANGE.Caster.optimal).toEqual([2, 4]);
    expect(CLASS_RANGE.Caster.penalties[0]?.dmgMult).toBe(0.3);
    expect(CLASS_RANGE.Assassin.optimal).toEqual([0, 0]);
    expect(CLASS_RANGE.Assassin.penalties[2]?.dmgMult).toBe(0.4);
    expect(canAttackAt(CLASS_RANGE.Assassin, 3)).toBe(false);
    expect(CLASS_RANGE.Berserker.penalties[2]?.dmgMult).toBe(0.6);
  });

  it("maps extra classes onto the nearest archetype (CBT-12)", () => {
    expect(CLASS_RANGE.Ruler.optimal).toEqual(CLASS_RANGE.Saber.optimal);
    expect(CLASS_RANGE.Shielder.optimal).toEqual(CLASS_RANGE.Saber.optimal);
    expect(CLASS_RANGE.Avenger.optimal).toEqual(CLASS_RANGE.Berserker.optimal);
    expect(CLASS_RANGE.AlterEgo.optimal).toEqual(CLASS_RANGE.Lancer.optimal);
    expect(CLASS_RANGE.MoonCancer.optimal).toEqual(CLASS_RANGE.Caster.optimal);
    expect(CLASS_RANGE.Foreigner.optimal).toEqual(CLASS_RANGE.Caster.optimal);
    expect(CLASS_RANGE.Pretender.optimal).toEqual(CLASS_RANGE.Assassin.optimal);
    // 복제본이어야 한다 — 한쪽 튜닝이 다른 쪽을 오염시키면 안 된다
    expect(CLASS_RANGE.Ruler).not.toBe(CLASS_RANGE.Saber);
    expect(CLASS_RANGE.Ruler.penalties).not.toBe(CLASS_RANGE.Saber.penalties);
  });
});

// ─────────────────────── 결정성 ───────────────────────

describe("determinism", () => {
  it("produces identical states for identical seeds through a rolled turn", () => {
    // 거리 2 · 세이버 vs 아처 → 양측 의도가 갈려 실제로 거리 대항이 굴러간다
    const run = (): GameState =>
      resolveTurnInline(setup({ playerClass: "Saber", enemyClass: "Archer", distance: 2 }), {
        kind: "attack",
        move: "advance",
      });
    const a = run();
    const b = run();
    expect(a.combat).toEqual(b.combat);
    expect(a.rng).toEqual(b.rng);
    // T7: 거리 대항 이후 명중/감쇄 굴림이 이어지므로 정확 개수 대신 구조를 본다
    expect(a.rollLog.length).toBe(b.rollLog.length);
    expect(a.rollLog.length).toBeGreaterThanOrEqual(1);
    expect(a.rollLog[0].purposeKey).toBe("roll.purpose.distanceContest");
    expect(a.rollLog[0].opposed?.vsFactionId).toBe(1);
  });
});
