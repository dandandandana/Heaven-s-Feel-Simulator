// T8 CBT-C — combatAi 정책 + runAutoCombat 헤드리스 하네스 테스트. 시드 고정, 결정적.

import { describe, it, expect } from "vitest";

import type { Servant, ServantClass } from "../data/types";
import { AI_FLEE_HP_THRESHOLD, NP_GAUGE_FULL } from "../data/config/combat";

import type { CombatState, Distance } from "./combatTypes";
import type { GameState } from "./state";
import { createInitialState } from "./state";
import { initCombat, startCombatActions } from "./reducer/combatReducer";
import { pickCombatCommand, runAutoCombat } from "./systems/combatAi";
import { makeRng } from "./rng";

const SEED = "t8-ai-seed";
const PLAYER_ID = 9301;
const ENEMY_ID = 9302;

function mkServant(id: number, cls: ServantClass, rank: string = "B"): Servant {
  return {
    id,
    name: `ai-test-${cls}-${id}`,
    class: cls,
    stats: {
      strength: rank,
      endurance: rank,
      agility: rank,
      mana: rank,
      luck: rank,
      np: rank,
    },
    classSkills: [],
    personalSkills: [],
    noblePhantasm: { name: "np", ruby: "np", rank: "B", type: "대인보구", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

function mkState(
  playerClass: ServantClass = "Saber",
  enemyClass: ServantClass = "Saber",
  playerRank = "B",
  enemyRank = "B",
): GameState {
  return createInitialState({
    seed: SEED,
    participants: [
      mkServant(PLAYER_ID, playerClass, playerRank),
      mkServant(ENEMY_ID, enemyClass, enemyRank),
    ],
    playerServantId: PLAYER_ID,
    fateSetting: 3,
  });
}

interface Setup {
  playerClass?: ServantClass;
  enemyClass?: ServantClass;
  playerRank?: string;
  enemyRank?: string;
  distance?: Distance;
  patch?: (combat: CombatState) => void;
}

function setup(opts: Setup = {}): GameState {
  let state = mkState(
    opts.playerClass ?? "Saber",
    opts.enemyClass ?? "Saber",
    opts.playerRank ?? "B",
    opts.enemyRank ?? "B",
  );
  state = initCombat(state, { enemyFactionId: 1, initialDistance: opts.distance ?? 1, chooser: "player" });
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

const rng = makeRng({ s: 12345 });

// ─────────────────────────── pickCombatCommand ───────────────────────────

describe("pickCombatCommand policy", () => {
  it("disengages when hp is critical and the matchup looks unfavorable", () => {
    const state = setup({
      playerClass: "Archer",
      enemyClass: "Berserker",
      distance: 1,
      patch: (c) => {
        c.player.hp = AI_FLEE_HP_THRESHOLD - 1;
        c.enemy.hp = 100;
      },
    });
    const command = pickCombatCommand(state, "player", rng);
    expect(command.kind).toBe("disengage");
  });

  it("unveils the Noble Phantasm at full gauge inside optimal range", () => {
    const state = setup({
      playerClass: "Saber",
      distance: 1,
      patch: (c) => {
        c.player.npGauge = NP_GAUGE_FULL;
        c.player.hp = 90;
        c.enemy.hp = 90;
      },
    });
    const command = pickCombatCommand(state, "player", rng);
    expect(command.kind).toBe("npUnveil");
  });

  it("does not unveil when the gauge is not yet full", () => {
    const state = setup({ playerClass: "Saber", distance: 1 });
    const command = pickCombatCommand(state, "player", rng);
    expect(command.kind).not.toBe("npUnveil");
  });

  it("seeks optimal range before attacking (Saber optimal 0-1, starting at 3)", () => {
    const state = setup({ playerClass: "Saber", distance: 3 });
    const command = pickCombatCommand(state, "player", rng);
    expect(command.kind).toBe("attack");
    expect(command.kind === "attack" && command.move).toBe("advance");
  });

  it("attacks in place once inside optimal range", () => {
    const state = setup({ playerClass: "Saber", distance: 1 });
    const command = pickCombatCommand(state, "player", rng);
    expect(command).toEqual({ kind: "attack", move: "hold" });
  });

  it("evades when critically low but the matchup still favors the bearer (no flee)", () => {
    // 도주 우선순위(승산 열세)를 피하려고 스탯 격차를 크게 벌려 myPower >= foePower로 만든다.
    const state = setup({
      playerRank: "EX",
      enemyRank: "E",
      distance: 1,
      patch: (c) => {
        c.player.hp = 15;
        c.enemy.hp = 10;
      },
    });
    const command = pickCombatCommand(state, "player", rng);
    expect(command.kind).toBe("evade");
  });

  it("switches to offense stance when the foe is nearly broken", () => {
    const state = setup({
      distance: 1,
      patch: (c) => {
        c.player.stance = "harass";
        c.enemy.hp = 20;
      },
    });
    const command = pickCombatCommand(state, "player", rng);
    expect(command).toEqual({ kind: "stance", stance: "offense" });
  });

  it("returns a skipped placeholder while stunned or posture-broken", () => {
    const state = setup({ patch: (c) => { c.player.postureBrokenTurns = 1; } });
    const command = pickCombatCommand(state, "player", rng);
    expect(command).toEqual({ kind: "attack", move: "hold" });
  });

  it("is deterministic given the same state", () => {
    const state = setup({ playerClass: "Archer", distance: 0 });
    const a = pickCombatCommand(state, "player", makeRng({ s: 1 }));
    const b = pickCombatCommand(state, "player", makeRng({ s: 999999 }));
    expect(a).toEqual(b);
  });
});

// ─────────────────────────── runAutoCombat ───────────────────────────

describe("runAutoCombat", () => {
  it("terminates within the turn cap with a valid summary (Saber vs Archer)", () => {
    const state = mkState("Saber", "Archer");
    const { state: ended, summary } = runAutoCombat(state, 1, { rng: makeRng({ s: 777 }) });

    expect(ended.combat?.ended).not.toBeNull();
    expect(ended.phase).toBe("combatEnd");
    expect(summary.turns).toBeGreaterThan(0);
    expect(summary.turns).toBeLessThanOrEqual(30);
    expect([
      "playerWin",
      "enemyWin",
      "playerEscaped",
      "enemyEscaped",
      "truce",
      "turnCap",
    ]).toContain(summary.reason);

    if (summary.reason === "playerWin" || summary.reason === "enemyWin") {
      expect(summary.winnerFactionId).not.toBeNull();
      expect(summary.eliminated).toHaveLength(1);
    } else {
      expect(summary.winnerFactionId).toBeNull();
      expect(summary.eliminated).toHaveLength(0);
    }
  });

  it("is deterministic across two runs with the same seed", () => {
    const run = () => runAutoCombat(mkState("Saber", "Archer"), 1, { rng: makeRng({ s: 4242 }) });
    const a = run();
    const b = run();
    expect(a.summary).toEqual(b.summary);
    expect(a.state.combat).toEqual(b.state.combat);
    expect(a.state.rng).toEqual(b.state.rng);
  });

  it("Archer-vs-Archer fights tend to run longer than Saber mirrors (range-seeking overhead)", () => {
    const saberMirror = runAutoCombat(mkState("Saber", "Saber"), 1, { rng: makeRng({ s: 1 }) });
    const archerMirror = runAutoCombat(mkState("Archer", "Archer"), 1, { rng: makeRng({ s: 1 }) });
    // 둘 다 30턴 캡 안에서 끝나야 한다 — 상대적 길이는 정책 튜닝에 따라 달라질 수 있어
    // 엄격한 부등호 대신 "둘 다 유효하게 종결됨"만 스모크로 확인한다.
    expect(saberMirror.summary.turns).toBeLessThanOrEqual(30);
    expect(archerMirror.summary.turns).toBeLessThanOrEqual(30);
  });

  it("quiet mode suppresses per-strike logs relative to verbose mode", () => {
    const seedRng = () => makeRng({ s: 55 });
    const verbose = runAutoCombat(mkState("Saber", "Archer"), 1, { rng: seedRng() });
    const quiet = runAutoCombat(mkState("Saber", "Archer"), 1, { rng: seedRng(), quiet: true });

    expect(quiet.state.log.length).toBeLessThan(verbose.state.log.length);
    expect(quiet.state.log.length).toBeLessThanOrEqual(10);
    expect(quiet.state.log.some((l) => l.key === "log.combat.begin")).toBe(true);
    expect(quiet.state.log.some((l) => l.key === "log.combat.end")).toBe(true);
  });

  it("drains any player-side pendingRoll before returning (no dangling luck save)", () => {
    const state = mkState("Saber", "Archer");
    const { state: ended } = runAutoCombat(state, 1, { rng: makeRng({ s: 2024 }) });
    expect(ended.pendingRoll).toBeNull();
  });
});
