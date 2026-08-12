// T4 (MANA) — 결정적 단위 테스트. 시드 RNG/직접 구성한 RollResult만 쓴다.
import { describe, expect, it } from "vitest";

import { DC_STANDARD, DIE } from "../data/config/dice";
import {
  DEFAULT_NARRATIONS,
  NARRATION_OVERRIDES,
  pickSupplyNarration,
  type SupplyTextLang,
} from "../data/text/manaSupplyText";
import type { PersonalityTag } from "../data/servantPersonality";
import { capMods, resolveCheck } from "./dice";
import { makeFixtureState } from "./fixtures";
import type { FactionState } from "./factionTypes";
import {
  applyManaRuntime,
  buildSupplyMods,
  handleManaTransfer,
  resolveSupplyRoll,
} from "./reducer/manaReducer";
import {
  gainNp,
  npFromTransfer,
  npRegenPerTurn,
  transferSideEffects,
} from "./systems/np";

// ─────────────────────────── fixtures ───────────────────────────

const state = makeFixtureState();

function faction(id: number, patch: Partial<FactionState> = {}): FactionState {
  const f = state.factions[id];
  return { ...f, ...patch };
}

const COOL: PersonalityTag = "cool";

// ─────────────────────────── resolveSupplyRoll ───────────────────────────

describe("resolveSupplyRoll", () => {
  it("natural 32 (direct) forces perfect regardless of margin, sets buff +3 and affection +5", () => {
    const result = resolveCheck(DIE, [], DC_STANDARD);
    const outcome = resolveSupplyRoll(result, "direct", 20, faction(0), COOL);
    expect(outcome.result).toBe("perfect");
    expect(outcome.nextCombatBuff).toBe(3);
    expect(outcome.affectionDelta).toBe(5);
    expect(outcome.npDelta).toBe(Math.floor(20 * 1.5));
    expect(outcome.manaSpent).toBe(20);
    expect(outcome.masterHpDelta).toBe(0);
    expect(outcome.apPenalty).toBe(false);
  });

  it("natural 1 (direct) forces criticalFail: hp -8, apPenalty true, npDelta 0, mana still spent", () => {
    const result = resolveCheck(1, [], DC_STANDARD);
    const outcome = resolveSupplyRoll(result, "direct", 20, faction(0), COOL);
    expect(outcome.result).toBe("criticalFail");
    expect(outcome.masterHpDelta).toBe(-8);
    expect(outcome.apPenalty).toBe(true);
    expect(outcome.npDelta).toBe(0);
    expect(outcome.manaSpent).toBe(20); // mana is spent even on backlash
    expect(outcome.affectionDelta).toBe(-5);
  });

  it("margin band: total 28 vs dc 22 -> margin +6 -> good", () => {
    const result = resolveCheck(28, [], DC_STANDARD);
    expect(result.margin).toBe(6);
    const outcome = resolveSupplyRoll(result, "direct", 10, faction(0), COOL);
    expect(outcome.result).toBe("good");
    expect(outcome.affectionDelta).toBe(2);
    expect(outcome.npDelta).toBe(Math.floor(10 * 1.0));
  });

  it("margin band: total 20 vs dc 22 -> margin -2 -> normal", () => {
    const result = resolveCheck(20, [], DC_STANDARD);
    expect(result.margin).toBe(-2);
    const outcome = resolveSupplyRoll(result, "direct", 10, faction(0), COOL);
    expect(outcome.result).toBe("normal");
    expect(outcome.affectionDelta).toBe(0);
    expect(outcome.npDelta).toBe(Math.floor(10 * 0.8));
  });

  it("margin band: total 10 vs dc 22 -> margin -12 -> poor", () => {
    const result = resolveCheck(10, [], DC_STANDARD);
    expect(result.margin).toBe(-12);
    const outcome = resolveSupplyRoll(result, "direct", 10, faction(0), COOL);
    expect(outcome.result).toBe("poor");
    expect(outcome.affectionDelta).toBe(-2);
    expect(outcome.npDelta).toBe(Math.floor(10 * 0.4));
  });

  it("boundary: margin exactly -5 still counts as normal (not poor)", () => {
    const result = resolveCheck(17, [], DC_STANDARD); // total 17, margin -5
    expect(result.margin).toBe(-5);
    const outcome = resolveSupplyRoll(result, "direct", 10, faction(0), COOL);
    expect(outcome.result).toBe("normal");
  });

  it("ritual is deterministic and needs no roll: npDelta = input, no affection change", () => {
    const outcome1 = resolveSupplyRoll(null, "ritual", 15, faction(0), COOL);
    const outcome2 = resolveSupplyRoll(null, "ritual", 15, faction(0), COOL);
    expect(outcome1).toEqual(outcome2);
    expect(outcome1.npDelta).toBe(15);
    expect(outcome1.manaSpent).toBe(15);
    expect(outcome1.affectionDelta).toBe(0);
    expect(outcome1.nextCombatBuff).toBe(0);
    expect(outcome1.masterHpDelta).toBe(0);
  });

  it("direct/attune without a RollResult throws (programming contract)", () => {
    expect(() => resolveSupplyRoll(null, "direct", 10, faction(0), COOL)).toThrow();
  });

  it("attune scales npDelta down (x0.6) and doubles affectionDelta vs direct, same margin band", () => {
    const result = resolveCheck(DIE, [], DC_STANDARD); // nat32 -> perfect
    const direct = resolveSupplyRoll(result, "direct", 20, faction(0), COOL);
    const attune = resolveSupplyRoll(result, "attune", 20, faction(0), COOL);
    expect(attune.result).toBe("perfect");
    expect(attune.npDelta).toBe(Math.floor(20 * 1.5 * 0.6));
    expect(attune.npDelta).toBeLessThan(direct.npDelta);
    expect(attune.affectionDelta).toBe(direct.affectionDelta * 2);
    // buff is not scaled by method
    expect(attune.nextCombatBuff).toBe(direct.nextCombatBuff);
  });
});

// ─────────────────────────── buildSupplyMods ───────────────────────────

describe("buildSupplyMods", () => {
  it("relation mod follows affection tier thresholds", () => {
    const cases: [number, number][] = [
      [10, -10], // hostile
      [30, -5], // wary
      [50, 0], // neutral
      [70, 3], // trusting
      [85, 8], // intimate
      [95, 8], // devoted
    ];
    for (const [affection, expected] of cases) {
      const mods = buildSupplyMods(faction(0, { affection }), COOL, "direct", 10);
      const relation = mods.find((m) => m.key.startsWith("mod.situation.relation."));
      expect(relation?.value).toBe(expected);
    }
  });

  it("input penalty = -round(input/5)", () => {
    const mods = buildSupplyMods(faction(0), COOL, "direct", 23);
    const penalty = mods.find((m) => m.key === "mod.situation.inputPenalty");
    expect(penalty?.value).toBe(-Math.round(23 / 5));
  });

  it("aptitude mod reflects MasterAptitude (fixture stub is B -> +1.5)", () => {
    const mods = buildSupplyMods(faction(0), COOL, "direct", 10);
    const aptitude = mods.find((m) => m.kind === "stat");
    expect(aptitude?.value).toBe(1.5);
  });

  it("attune carries a +4 method mod that ritual/direct do not", () => {
    const directMods = buildSupplyMods(faction(0), COOL, "direct", 10);
    const attuneMods = buildSupplyMods(faction(0), COOL, "attune", 10);
    const directMethod = directMods.find((m) => m.key.startsWith("mod.situation.method."));
    const attuneMethod = attuneMods.find((m) => m.key.startsWith("mod.situation.method."));
    expect(directMethod?.value).toBe(0);
    expect(attuneMethod?.value).toBe(4);
  });

  it("all mods are non-skill kinds, so capMods() (DICE-07 skill cap) never touches supply mods", () => {
    const mods = buildSupplyMods(faction(0, { affection: 95, aptitude: "EX" }), "royal", "attune", 25);
    const capped = capMods(mods);
    expect(capped.skillCapApplied).toBe(false);
    expect(capped.mods).toEqual(mods);
    expect(mods.every((m) => m.kind !== "skill")).toBe(true);
  });
});

// ─────────────────────────── np.ts ───────────────────────────

describe("np.ts", () => {
  it("npRegenPerTurn: mana score C(5) -> 0, A(7) -> 4", () => {
    expect(npRegenPerTurn(5)).toBe(0);
    expect(npRegenPerTurn(7)).toBe(4);
  });

  it("npRegenPerTurn never goes negative below the floor", () => {
    expect(npRegenPerTurn(3)).toBe(0);
  });

  it("gainNp clamps to [0, 100]", () => {
    expect(gainNp(95, 20)).toBe(100);
    expect(gainNp(5, -50)).toBe(0);
    expect(gainNp(40, 10)).toBe(50);
  });

  it("npFromTransfer applies the 3 distance tiers (same/adjacent/far)", () => {
    expect(npFromTransfer(20, "same")).toBe(20);
    expect(npFromTransfer(20, "adjacent")).toBe(14);
    expect(npFromTransfer(20, "far")).toBe(8);
  });

  it("transferSideEffects thresholds: exposes at 15+, strains at 25+", () => {
    expect(transferSideEffects(14)).toEqual({ exposes: false, strains: false });
    expect(transferSideEffects(15)).toEqual({ exposes: true, strains: false });
    expect(transferSideEffects(24)).toEqual({ exposes: true, strains: false });
    expect(transferSideEffects(25)).toEqual({ exposes: true, strains: true });
  });
});

// ─────────────────────────── handleManaTransfer ───────────────────────────

describe("handleManaTransfer", () => {
  it("does not mutate the original state (immutability)", () => {
    const before = JSON.stringify(state.factions[0]);
    handleManaTransfer(state, 0, 20, "same");
    expect(JSON.stringify(state.factions[0])).toBe(before);
  });

  it("spends mana and grants NP scaled by distance tier", () => {
    const f0 = faction(0); // mana 28 in fixture
    const { state: next } = handleManaTransfer(state, 0, 20, "adjacent");
    const updated = next.factions[0];
    expect(updated.mana).toBe(f0.mana - 20);
    expect(updated.npGauge).toBe(gainNp(f0.npGauge, npFromTransfer(20, "adjacent")));
  });

  it("clamps spend to available mana", () => {
    const f3 = faction(3); // mana 12 in fixture
    const { state: next } = handleManaTransfer(state, 3, 999, "same");
    expect(next.factions[3].mana).toBe(0);
  });

  it("flags exposed/strains based on thresholds", () => {
    const low = handleManaTransfer(state, 0, 10, "same");
    expect(low.exposed).toBe(false);
    expect(low.strains).toBe(false);

    const high = handleManaTransfer(state, 0, 25, "same");
    expect(high.exposed).toBe(true);
    expect(high.strains).toBe(true);
  });

  it("appends a log entry referencing the acting faction's servant", () => {
    const f0 = faction(0);
    const { state: next } = handleManaTransfer(state, 0, 10, "same");
    const entry = next.log[next.log.length - 1];
    // T10 로그 키 규약: log.<domain>.<event> (i18n 네임스페이스는 렌더 레이어가 붙인다)
    expect(entry.key).toBe("log.mana.transfer");
    expect(entry.servantRefs?.A).toBe(f0.servantId);
  });
});

// ─────────────────────────── applyManaRuntime ───────────────────────────

describe("applyManaRuntime", () => {
  const emptyRuntime = { vulnerableTonight: [], apPenaltyNextNight: [], exposedByTransfer: [] };

  it("attune marks the faction vulnerable tonight", () => {
    const outcome = resolveSupplyRoll(resolveCheck(20, [], DC_STANDARD), "attune", 10, faction(0), COOL);
    const next = applyManaRuntime(emptyRuntime, outcome, 0, "attune");
    expect(next.vulnerableTonight).toContain(0);
  });

  it("direct does not mark vulnerability", () => {
    const outcome = resolveSupplyRoll(resolveCheck(20, [], DC_STANDARD), "direct", 10, faction(0), COOL);
    const next = applyManaRuntime(emptyRuntime, outcome, 0, "direct");
    expect(next.vulnerableTonight).not.toContain(0);
  });

  it("critical fail sets apPenaltyNextNight", () => {
    const outcome = resolveSupplyRoll(resolveCheck(1, [], DC_STANDARD), "direct", 10, faction(0), COOL);
    expect(outcome.apPenalty).toBe(true);
    const next = applyManaRuntime(emptyRuntime, outcome, 2, "direct");
    expect(next.apPenaltyNextNight).toContain(2);
  });

  it("does not mutate the input runtime state", () => {
    const outcome = resolveSupplyRoll(resolveCheck(1, [], DC_STANDARD), "direct", 10, faction(0), COOL);
    const snapshot = JSON.stringify(emptyRuntime);
    applyManaRuntime(emptyRuntime, outcome, 2, "direct");
    expect(JSON.stringify(emptyRuntime)).toBe(snapshot);
  });
});

// ─────────────────────────── pickSupplyNarration ───────────────────────────

describe("pickSupplyNarration", () => {
  const personalities = Object.keys(DEFAULT_NARRATIONS) as PersonalityTag[];
  const results: (keyof (typeof DEFAULT_NARRATIONS)["cool"])[] = [
    "perfect",
    "good",
    "normal",
    "poor",
    "criticalFail",
  ];
  const langs: SupplyTextLang[] = ["ko", "en", "ja"];

  it("has exactly 8 personalities x 5 results in the base table", () => {
    expect(personalities.length).toBe(8);
    expect(results.length).toBe(5);
  });

  for (const lang of langs) {
    for (const personality of personalities) {
      for (const result of results) {
        it(`returns non-empty text for ${lang}/${personality}/${result}`, () => {
          const text = pickSupplyNarration(0, lang, personality, result);
          expect(typeof text).toBe("string");
          expect(text.length).toBeGreaterThan(0);
        });
      }
    }
  }

  it("rngValue selects deterministically across the pool (0 -> first, near-1 -> last)", () => {
    const first = pickSupplyNarration(0, "ko", "assassin", "perfect");
    const last = pickSupplyNarration(0.999999, "ko", "assassin", "perfect");
    expect(first).toBe(DEFAULT_NARRATIONS.assassin.perfect[0]);
    expect(last).toBe(DEFAULT_NARRATIONS.assassin.perfect[DEFAULT_NARRATIONS.assassin.perfect.length - 1]);
  });

  it("prefers a servant override when present and non-empty for the result", () => {
    const text = pickSupplyNarration(0, "ko", "royal", "perfect", 12); // Gilgamesh override
    expect(text).toBe(NARRATION_OVERRIDES[12]!.perfect![0]);
  });

  it("falls back to the personality default when the override has no pool for that result", () => {
    // Gilgamesh (12) has no "normal" override -> falls back to royal default pool
    const text = pickSupplyNarration(0, "ko", "royal", "normal", 12);
    expect(text).toBe(DEFAULT_NARRATIONS.royal.normal[0]);
  });

  it("does not substitute {name} itself", () => {
    const text = pickSupplyNarration(0, "ko", "cool", "perfect");
    expect(text).toContain("{name}");
  });
});
