// T8 CBT-C — 상태이상 7종(CBT-19/20) 테스트. 시드 고정, 완전 결정적.

import { describe, it, expect } from "vitest";

import type { Servant, ServantClass } from "../data/types";
import { HP_MAX } from "../data/config/combat";
import { MAX_STACKS } from "../data/config/statuses";

import type { CombatState, CombatantState, Distance } from "./combatTypes";
import type { GameState } from "./state";
import { createInitialState } from "./state";
import { initCombat, startCombatActions } from "./reducer/combatReducer";
import {
  applyStatus,
  applyStatusToSide,
  bleedOnEvent,
  downgradeDazedRecord,
  forcedMove,
  isActionSkipped,
  statusRollMods,
  tickStatuses,
} from "./systems/statuses";
import type { RollRecord } from "./diceTypes";
import { DC_STANDARD } from "../data/config/dice";

// ─────────────────────────── 픽스처 ───────────────────────────

const SEED = "t8-statuses-seed";
const PLAYER_ID = 9201;
const ENEMY_ID = 9202;

function mkServant(id: number, cls: ServantClass): Servant {
  return {
    id,
    name: `status-test-${cls}-${id}`,
    class: cls,
    stats: { strength: "B", endurance: "B", agility: "B", mana: "B", luck: "B", np: "B" },
    classSkills: [],
    personalSkills: [],
    noblePhantasm: { name: "np", ruby: "np", rank: "B", type: "대인보구", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

function mkState(playerClass: ServantClass = "Saber", enemyClass: ServantClass = "Saber"): GameState {
  return createInitialState({
    seed: SEED,
    participants: [mkServant(PLAYER_ID, playerClass), mkServant(ENEMY_ID, enemyClass)],
    playerServantId: PLAYER_ID,
    fateSetting: 3,
  });
}

interface Setup {
  distance?: Distance;
  patch?: (combat: CombatState) => void;
}

function setup(opts: Setup = {}): GameState {
  let state = mkState();
  state = initCombat(state, { enemyFactionId: 1, initialDistance: opts.distance ?? 1, chooser: "player" });
  state = startCombatActions(state);
  if (opts.patch && state.combat) {
    const combat: CombatState = {
      ...state.combat,
      player: { ...state.combat.player, statuses: state.combat.player.statuses.map((s) => ({ ...s })) },
      enemy: { ...state.combat.enemy, statuses: state.combat.enemy.statuses.map((s) => ({ ...s })) },
    };
    opts.patch(combat);
    state = { ...state, combat };
  }
  return state;
}

function mkCombatant(overrides: Partial<CombatantState> = {}): CombatantState {
  return {
    factionId: 0,
    hp: HP_MAX,
    npGauge: 0,
    stance: "offense",
    statuses: [],
    npUnveiled: false,
    postureBrokenTurns: 0,
    luckSaveUsed: false,
    distanceHeld4: 0,
    ...overrides,
  };
}

function mkRollRecord(outcome: RollRecord["result"]["outcome"], natural: number): RollRecord {
  return {
    id: 1,
    day: 1,
    actorFactionId: 0,
    purposeKey: "roll.purpose.observe",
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

// ─────────────────────────── applyStatus (CBT-20 스택/지속 병합) ───────────────────────────

describe("applyStatus", () => {
  it("adds stacks and refreshes turns to the longer duration", () => {
    const base = mkCombatant();
    const first = applyStatus(base, "curse", 1, 2);
    expect(first.statuses).toEqual([{ id: "curse", stacks: 1, turns: 2 }]);

    const second = applyStatus(first, "curse", 1, 5);
    expect(second.statuses).toEqual([{ id: "curse", stacks: 2, turns: 5 }]);

    // 더 짧은 지속으로 재적용해도 턴은 줄지 않는다(더 긴 쪽 유지)
    const third = applyStatus(second, "curse", 1, 1);
    expect(third.statuses).toEqual([{ id: "curse", stacks: 3, turns: 5 }]);
  });

  it("caps stacks at MAX_STACKS", () => {
    let combatant = mkCombatant();
    for (let i = 0; i < 6; i++) combatant = applyStatus(combatant, "fear", 1, 3);
    expect(combatant.statuses).toEqual([{ id: "fear", stacks: MAX_STACKS, turns: 3 }]);
  });

  it("does not mutate the original combatant (pure)", () => {
    const base = mkCombatant();
    applyStatus(base, "daze", 1, 2);
    expect(base.statuses).toEqual([]);
  });

  it("tracks independent statuses side by side", () => {
    let combatant = mkCombatant();
    combatant = applyStatus(combatant, "curse", 1, 2);
    combatant = applyStatus(combatant, "bleed", 1, 3);
    expect(combatant.statuses).toHaveLength(2);
    expect(combatant.statuses.map((s) => s.id).sort()).toEqual(["bleed", "curse"]);
  });
});

describe("applyStatusToSide", () => {
  it("threads applyStatus through GameState for the given side", () => {
    const state = setup();
    const next = applyStatusToSide(state, "enemy", "fear", 2, 3);
    expect(next.combat?.enemy.statuses).toEqual([{ id: "fear", stacks: 2, turns: 3 }]);
    expect(next.combat?.player.statuses).toEqual([]);
  });
});

// ─────────────────────────── 판정 보정 ───────────────────────────

describe("statusRollMods", () => {
  it("applies curse penalty to attack, defense and distance contexts alike", () => {
    const combatant = mkCombatant({ statuses: [{ id: "curse", stacks: 2, turns: 2 }] });
    for (const ctx of ["attack", "defense", "distance"] as const) {
      const mods = statusRollMods(combatant, ctx);
      expect(mods).toEqual([{ key: "mod.status.curse", kind: "status", value: -2 }]);
    }
  });

  it("applies fear penalty only to attack rolls", () => {
    const combatant = mkCombatant({ statuses: [{ id: "fear", stacks: 1, turns: 2 }] });
    expect(statusRollMods(combatant, "attack")).toEqual([
      { key: "mod.status.fear", kind: "status", value: -2 },
    ]);
    expect(statusRollMods(combatant, "defense")).toEqual([]);
    expect(statusRollMods(combatant, "distance")).toEqual([]);
  });

  it("applies daze penalty only to defense rolls, scaled by stacks", () => {
    const combatant = mkCombatant({ statuses: [{ id: "daze", stacks: 3, turns: 1 }] });
    expect(statusRollMods(combatant, "defense")).toEqual([
      { key: "mod.status.daze", kind: "status", value: -9 },
    ]);
    expect(statusRollMods(combatant, "attack")).toEqual([]);
  });

  it("combines curse and fear on an attack roll", () => {
    const combatant = mkCombatant({
      statuses: [
        { id: "curse", stacks: 1, turns: 2 },
        { id: "fear", stacks: 1, turns: 2 },
      ],
    });
    const mods = statusRollMods(combatant, "attack");
    expect(mods.reduce((sum, m) => sum + m.value, 0)).toBe(-3);
  });
});

// ─────────────────────────── 강제 이동 (공포) ───────────────────────────

describe("forcedMove", () => {
  it("forces advance to hold at 2+ fear stacks", () => {
    const combatant = mkCombatant({ statuses: [{ id: "fear", stacks: 2, turns: 2 }] });
    expect(forcedMove(combatant, "advance")).toBe("hold");
  });

  it("leaves advance alone below the force threshold", () => {
    const combatant = mkCombatant({ statuses: [{ id: "fear", stacks: 1, turns: 2 }] });
    expect(forcedMove(combatant, "advance")).toBe("advance");
  });

  it("never restricts retreat or hold", () => {
    const combatant = mkCombatant({ statuses: [{ id: "fear", stacks: 3, turns: 2 }] });
    expect(forcedMove(combatant, "retreat")).toBe("retreat");
    expect(forcedMove(combatant, "hold")).toBe("hold");
  });
});

// ─────────────────────────── 행동 스킵 ───────────────────────────

describe("isActionSkipped", () => {
  it("is true when stunned", () => {
    expect(isActionSkipped(mkCombatant({ statuses: [{ id: "stun", stacks: 1, turns: 1 }] }))).toBe(true);
  });

  it("is true while posture-broken", () => {
    expect(isActionSkipped(mkCombatant({ postureBrokenTurns: 1 }))).toBe(true);
  });

  it("is false otherwise", () => {
    expect(isActionSkipped(mkCombatant())).toBe(false);
  });
});

// ─────────────────────────── 관측 신뢰도 (현혹) ───────────────────────────

describe("downgradeDazedRecord", () => {
  it("downgrades a critSuccess to success when dazed", () => {
    const combatant = mkCombatant({ statuses: [{ id: "daze", stacks: 1, turns: 1 }] });
    const record = mkRollRecord("critSuccess", 32);
    const downgraded = downgradeDazedRecord(combatant, record);
    expect(downgraded.result.outcome).toBe("success");
  });

  it("leaves the record untouched without daze", () => {
    const combatant = mkCombatant();
    const record = mkRollRecord("critSuccess", 32);
    expect(downgradeDazedRecord(combatant, record)).toBe(record);
  });

  it("leaves non-critSuccess outcomes untouched even when dazed", () => {
    const combatant = mkCombatant({ statuses: [{ id: "daze", stacks: 1, turns: 1 }] });
    const record = mkRollRecord("success", 20);
    expect(downgradeDazedRecord(combatant, record)).toBe(record);
  });
});

// ─────────────────────────── tickStatuses (도트 + 만료) ───────────────────────────

describe("tickStatuses", () => {
  it("decrements turns and drops expired statuses, logging expiry", () => {
    const state = setup({
      patch: (c) => {
        c.enemy.statuses = [{ id: "fear", stacks: 1, turns: 1 }];
      },
    });
    const next = tickStatuses(state, "enemy");
    expect(next.combat?.enemy.statuses).toEqual([]);
    expect(next.log.some((l) => l.key === "log.combat.statusExpired" && l.params.status === "fear")).toBe(
      true,
    );
  });

  it("keeps a status alive with turns remaining after decrement", () => {
    const state = setup({
      patch: (c) => {
        c.enemy.statuses = [{ id: "daze", stacks: 2, turns: 3 }];
      },
    });
    const next = tickStatuses(state, "enemy");
    expect(next.combat?.enemy.statuses).toEqual([{ id: "daze", stacks: 2, turns: 2 }]);
  });

  it("applies flat curse dot damage regardless of stack count", () => {
    const state = setup({
      patch: (c) => {
        c.player.statuses = [{ id: "curse", stacks: 3, turns: 2 }];
        c.player.hp = 50;
      },
    });
    const next = tickStatuses(state, "player");
    expect(next.combat?.player.hp).toBe(47);
    expect(next.log.some((l) => l.key === "log.combat.statusDamage" && l.params.status === "curse")).toBe(
      true,
    );
  });

  it("resolves a lethal curse dot inline via a luck save (never parks)", () => {
    const state = setup({
      patch: (c) => {
        c.player.statuses = [{ id: "curse", stacks: 1, turns: 2 }];
        c.player.hp = 3;
      },
    });
    const next = tickStatuses(state, "player");
    // 도트로 인한 치명 피해도 행운 세이브를 거치지만, 재진입 이중처리를 피하려고
    // 항상 인라인으로 해석한다 — pendingRoll이 뜨는 일은 없다.
    expect(next.pendingRoll).toBeNull();
    expect(next.combat?.player.luckSaveUsed).toBe(true);
    expect([0, 12]).toContain(next.combat?.player.hp);
    const key = next.combat?.player.hp === 0 ? "log.combat.defeated" : "log.combat.luckSave";
    expect(next.log.some((l) => l.key === key)).toBe(true);
  });

  it("does nothing when the bearer has no curse", () => {
    const state = setup();
    const next = tickStatuses(state, "player");
    expect(next.combat?.player.hp).toBe(HP_MAX);
    expect(next.log.some((l) => l.key === "log.combat.statusDamage")).toBe(false);
  });
});

// ─────────────────────────── 출혈 ───────────────────────────

describe("bleedOnEvent", () => {
  it("deals flat damage when the bearer commands advance", () => {
    const state = setup({
      patch: (c) => {
        c.player.statuses = [{ id: "bleed", stacks: 1, turns: 2 }];
        c.player.hp = 50;
      },
    });
    const next = bleedOnEvent(state, "player", "advance");
    expect(next.combat?.player.hp).toBe(46);
    expect(
      next.log.some(
        (l) => l.key === "log.combat.statusDamage" && l.params.status === "bleed" && l.params.trigger === "advance",
      ),
    ).toBe(true);
  });

  it("deals flat damage when the bearer takes an attack hit", () => {
    const state = setup({
      patch: (c) => {
        c.enemy.statuses = [{ id: "bleed", stacks: 2, turns: 1 }];
        c.enemy.hp = 50;
      },
    });
    const next = bleedOnEvent(state, "enemy", "hitTaken");
    // 스택 무관 고정 4 — 2스택이어도 4만 들어간다
    expect(next.combat?.enemy.hp).toBe(46);
  });

  it("is a no-op without the bleed status", () => {
    const state = setup();
    const next = bleedOnEvent(state, "player", "advance");
    expect(next).toBe(state);
  });
});
