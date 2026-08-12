// OWNED BY T3 (MAP) — 시야 / 은폐 대항 (MAP-05/06).
import { describe, it, expect } from "vitest";
import { nodeId } from "./base";
import type { NodeId } from "./base";
import { createInitialState } from "./state";
import type { GameState } from "./state";
import { FIXTURE_PLAYER_SERVANT_ID, FIXTURE_SERVANTS } from "./fixtures";
import { AUTO_DETECT_RANGE, VISION_BASE, VISION_BY_CLASS } from "../data/config/map";
import { ALL_NODES } from "../data/map/fuyuki";
import { nodeDistance } from "./systems/movement";
import { runVisionPhase, visionRange } from "./systems/vision";
import type { VisionSkillBonus } from "./systems/vision";

const CROSSROADS = nodeId("miyama-res:crossroads");
const EMIYA = nodeId("miyama-res:emiya-house");

/** 정적 그래프에서 CROSSROADS 로부터 정확히 n 홉 떨어진 첫 노드 */
function nodeAtDistance(from: NodeId, hops: number): NodeId {
  const found = ALL_NODES.find((n) => nodeDistance(from, n.id) === hops);
  if (!found) throw new Error(`no node at distance ${hops}`);
  return found.id;
}

/** 진영 1(에미야·아처)과 진영 6(오리온·아처)만 생존시킨 상태 */
function pairState(seed: string, nodeA: NodeId, nodeB: NodeId): GameState {
  const base = createInitialState({
    seed,
    participants: FIXTURE_SERVANTS,
    playerServantId: FIXTURE_PLAYER_SERVANT_ID,
    fateSetting: 3,
  });
  return {
    ...base,
    factions: base.factions.map((f) => {
      if (f.id === 1) return { ...f, servantNode: nodeA, masterNode: nodeA };
      if (f.id === 6) return { ...f, servantNode: nodeB, masterNode: nodeB };
      return { ...f, servantAlive: false, masterAlive: false };
    }),
  };
}

const NO_BONUS: Record<number, VisionSkillBonus> = {};

describe("visionRange", () => {
  it("uses the class table with a base fallback (OPEN-05)", () => {
    expect(visionRange("Saber")).toBe(VISION_BASE);
    expect(visionRange("Archer")).toBe(VISION_BY_CLASS.Archer);
    expect(visionRange("Assassin")).toBe(VISION_BY_CLASS.Assassin);
    expect(visionRange("Caster")).toBe(VISION_BY_CLASS.Caster);
  });

  it("applies bonuses but never drops below 1 or above the cap", () => {
    expect(visionRange("Saber", 1)).toBe(VISION_BASE + 1);
    expect(visionRange("Saber", -10)).toBe(1);
    expect(visionRange("Archer", 99)).toBeLessThanOrEqual(6);
  });
});

describe("runVisionPhase", () => {
  it("always mutually detects within 2 nodes, even against max concealment (MAP-06)", () => {
    const near = nodeAtDistance(CROSSROADS, AUTO_DETECT_RANGE);
    for (const target of [CROSSROADS, EMIYA, near]) {
      const state = pairState("vision-near", CROSSROADS, target);
      const { state: after, encounters } = runVisionPhase(state, {
        1: { conceal: 0, detect: 0 },
        6: { conceal: 6, detect: 0 },
      });
      expect(encounters).toHaveLength(1);
      expect(encounters[0].mutual).toBe(true);
      // 자동 발견은 판정을 소모하지 않는다
      expect(after.rollLog).toHaveLength(0);
    }
  });

  it("never rolls or detects beyond the widest vision range", () => {
    const far = ALL_NODES.find((n) => nodeDistance(CROSSROADS, n.id) > 6);
    expect(far, "map must be wide enough for an out-of-range pair").toBeDefined();
    const state = pairState("vision-far", CROSSROADS, far!.id);
    const { state: after, encounters } = runVisionPhase(state, NO_BONUS);
    expect(encounters).toEqual([]);
    expect(after.rollLog).toHaveLength(0);
  });

  it("rolls an opposed contest in the 3..range band and is seed-deterministic", () => {
    const mid = nodeAtDistance(CROSSROADS, AUTO_DETECT_RANGE + 1);
    const state = pairState("vision-contest", CROSSROADS, mid);

    const first = runVisionPhase(state, NO_BONUS);
    const second = runVisionPhase(state, NO_BONUS);

    expect(first.state.rollLog.length).toBeGreaterThan(0);
    expect(first.state.rollLog).toEqual(second.state.rollLog);
    expect(first.encounters).toEqual(second.encounters);
    for (const record of first.state.rollLog) {
      expect(record.purposeKey).toBe("roll.purpose.vision");
      expect(record.opposed).toBeDefined();
    }
  });

  it("hides enemy modifiers but not the player's (DICE-06)", () => {
    const mid = nodeAtDistance(CROSSROADS, AUTO_DETECT_RANGE + 1);
    const state = pairState("vision-hide", CROSSROADS, mid);
    const { state: after } = runVisionPhase(state, NO_BONUS);
    for (const record of after.rollLog) {
      const observer = after.factions[record.actorFactionId];
      expect(record.hideMods).toBe(!observer.isPlayer);
    }
  });

  it("lets concealment strictly reduce detections across seeds", () => {
    const mid = nodeAtDistance(CROSSROADS, AUTO_DETECT_RANGE + 1);
    let bare = 0;
    let concealed = 0;

    for (let i = 0; i < 30; i++) {
      const state = pairState(`vision-seed-${i}`, CROSSROADS, mid);
      bare += runVisionPhase(state, NO_BONUS).encounters.length;
      concealed += runVisionPhase(state, {
        1: { conceal: 6, detect: 0 },
        6: { conceal: 6, detect: 0 },
      }).encounters.length;
    }

    expect(bare).toBeGreaterThan(0);
    expect(concealed).toBeLessThan(bare);
  });

  it("lets detection skill strictly increase detections across seeds", () => {
    const mid = nodeAtDistance(CROSSROADS, AUTO_DETECT_RANGE + 1);
    let bare = 0;
    let keen = 0;

    for (let i = 0; i < 30; i++) {
      const state = pairState(`vision-seed-${i}`, CROSSROADS, mid);
      bare += runVisionPhase(state, NO_BONUS).encounters.length;
      keen += runVisionPhase(state, {
        1: { conceal: 0, detect: 6 },
        6: { conceal: 0, detect: 6 },
      }).encounters.length;
    }

    expect(keen).toBeGreaterThan(bare);
  });

  it("skips dead factions entirely", () => {
    const state = pairState("vision-dead", CROSSROADS, EMIYA);
    const allDead: GameState = {
      ...state,
      factions: state.factions.map((f) => ({ ...f, servantAlive: false })),
    };
    const { encounters } = runVisionPhase(allDead, NO_BONUS);
    expect(encounters).toEqual([]);
  });
});
