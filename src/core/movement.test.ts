// OWNED BY T3 (MAP) — 이동/AP/슬롯/영맥.
import { describe, it, expect } from "vitest";
import { nodeId } from "./base";
import type { NodeId } from "./base";
import { makeRng, seedFromString } from "./rng";
import { createInitialState } from "./state";
import type { GameState } from "./state";
import { FIXTURE_PLAYER_SERVANT_ID, FIXTURE_SERVANTS } from "./fixtures";
import { AP_COSTS, LEYLINE_REGEN, RIDING_FREE_MOVE_MIN_SCORE } from "../data/config/map";
import { ALL_NODES, NODE_BY_ID, SLOT_NODES } from "../data/map/fuyuki";
import {
  applyInvestigate,
  applyMove,
  applyOccupyLeyline,
  districtDistanceTier,
  districtOf,
  initMapRuntime,
  leylineLevel,
  leylineRegenFor,
  mapReducer,
  mapRuntime,
  moveCost,
  nodeDistance,
  reachableNodes,
  resetSegmentMapFlags,
  sameDistrict,
} from "./systems/movement";

const CROSSROADS = nodeId("miyama-res:crossroads");
const EMIYA = nodeId("miyama-res:emiya-house");
const BACKWOODS = nodeId("miyama-res:backwoods");
const RYUUDOU_GATE = nodeId("ryuudou:mountain-gate");
const RYUUDOU_HALL = nodeId("ryuudou:main-hall");
const BRIDGE_EAST = nodeId("fuyuki-bridge:east-approach");
const SHINTO_AVE = nodeId("shinto-dt:central-ave");
const HARBOR_PIER = nodeId("harbor:pier");

function makeState(overrides?: Partial<GameState>): GameState {
  const base = createInitialState({
    seed: "map-test-seed",
    participants: FIXTURE_SERVANTS,
    playerServantId: FIXTURE_PLAYER_SERVANT_ID,
    fateSetting: 3,
  });
  const rng = makeRng(seedFromString("map-test-slots"));
  return {
    ...base,
    mapState: initMapRuntime(rng),
    factions: base.factions.map((f) => ({
      ...f,
      servantNode: CROSSROADS,
      masterNode: CROSSROADS,
    })),
    ...overrides,
  };
}

describe("graph", () => {
  it("connects every node (BFS reaches all from any start)", () => {
    const start = ALL_NODES[0].id;
    for (const node of ALL_NODES) {
      expect(Number.isFinite(nodeDistance(start, node.id)), String(node.id)).toBe(true);
    }
  });

  it("is symmetric and zero on self", () => {
    expect(nodeDistance(CROSSROADS, CROSSROADS)).toBe(0);
    expect(nodeDistance(CROSSROADS, HARBOR_PIER)).toBe(
      nodeDistance(HARBOR_PIER, CROSSROADS),
    );
  });

  it("resolves districts", () => {
    expect(String(districtOf(CROSSROADS))).toBe("miyama-res");
    expect(sameDistrict(CROSSROADS, EMIYA)).toBe(true);
    expect(sameDistrict(CROSSROADS, RYUUDOU_GATE)).toBe(false);
  });

  it("tiers district distance for mana transfer", () => {
    expect(districtDistanceTier(CROSSROADS, EMIYA)).toBe("same");
    expect(districtDistanceTier(CROSSROADS, RYUUDOU_GATE)).toBe("adjacent");
    expect(districtDistanceTier(CROSSROADS, HARBOR_PIER)).toBe("far");
  });
});

describe("moveCost", () => {
  it("charges nothing inside a district", () => {
    expect(moveCost(CROSSROADS, EMIYA)).toBe(0);
    expect(moveCost(CROSSROADS, BACKWOODS)).toBe(0);
  });

  it("charges 1 between adjacent districts on the same bank", () => {
    expect(moveCost(CROSSROADS, RYUUDOU_GATE)).toBe(AP_COSTS.move);
    expect(moveCost(CROSSROADS, BRIDGE_EAST)).toBe(AP_COSTS.move);
  });

  it("charges 2 to cross the river", () => {
    expect(moveCost(BRIDGE_EAST, SHINTO_AVE)).toBe(AP_COSTS.moveCrossRiver);
  });

  it("rejects non-adjacent districts", () => {
    expect(Number.isFinite(moveCost(CROSSROADS, HARBOR_PIER))).toBe(false);
    expect(Number.isFinite(moveCost(CROSSROADS, nodeId("nope:nope") as NodeId))).toBe(false);
  });
});

describe("reachableNodes", () => {
  it("returns same-district nodes plus adjacent-district nodes", () => {
    const reach = reachableNodes(CROSSROADS, { crossRiver: true });
    expect(reach).toContain(EMIYA);
    expect(reach).not.toContain(CROSSROADS);
    expect(reach).toContain(RYUUDOU_GATE);
    expect(reach).not.toContain(HARBOR_PIER);
    for (const node of reach) expect(Number.isFinite(moveCost(CROSSROADS, node))).toBe(true);
  });

  it("blocks the far bank when crossRiver is disallowed", () => {
    const open = reachableNodes(BRIDGE_EAST, { crossRiver: true });
    const closed = reachableNodes(BRIDGE_EAST, { crossRiver: false });
    expect(open).toContain(SHINTO_AVE);
    expect(closed).not.toContain(SHINTO_AVE);
  });
});

describe("applyMove", () => {
  it("moves the servant for free inside a district", () => {
    const state = makeState();
    const next = applyMove(state, { type: "moveServant", factionId: 0, to: EMIYA });
    expect(next.factions[0].servantNode).toBe(EMIYA);
    expect(next.ap).toBe(state.ap);
    expect(next.log.at(-1)?.key).toBe("log.map.move.servant");
  });

  it("spends AP crossing district boundaries", () => {
    const state = makeState();
    const next = applyMove(state, { type: "moveServant", factionId: 0, to: RYUUDOU_GATE });
    expect(next.ap).toBe(state.ap - AP_COSTS.move);
    expect(next.factions[0].servantNode).toBe(RYUUDOU_GATE);
    expect(next.factions[0].masterNode).toBe(CROSSROADS);
  });

  it("moves the master independently (MAP-08)", () => {
    const state = makeState();
    const next = applyMove(state, { type: "moveMaster", factionId: 0, to: RYUUDOU_GATE });
    expect(next.factions[0].masterNode).toBe(RYUUDOU_GATE);
    expect(next.factions[0].servantNode).toBe(CROSSROADS);
  });

  it("gives riding >= C one free inter-district move per segment (MAP-04)", () => {
    const state = makeState();
    const first = applyMove(
      state,
      { type: "moveServant", factionId: 0, to: RYUUDOU_GATE },
      RIDING_FREE_MOVE_MIN_SCORE,
    );
    expect(first.ap).toBe(state.ap);
    expect(mapRuntime(first).ridingMoveUsed).toContain(0);

    const second = applyMove(
      first,
      { type: "moveServant", factionId: 0, to: CROSSROADS },
      RIDING_FREE_MOVE_MIN_SCORE,
    );
    expect(second.ap).toBe(state.ap - AP_COSTS.move);

    const reset = resetSegmentMapFlags(mapRuntime(second));
    expect(reset.ridingMoveUsed).toEqual([]);
  });

  it("does not grant the free move below riding C", () => {
    const state = makeState();
    const next = applyMove(
      state,
      { type: "moveServant", factionId: 0, to: RYUUDOU_GATE },
      RIDING_FREE_MOVE_MIN_SCORE - 1,
    );
    expect(next.ap).toBe(state.ap - AP_COSTS.move);
  });

  it("rejects moves that exceed remaining AP (same state reference)", () => {
    const state = makeState({ ap: 1 });
    const atBridge = {
      ...state,
      factions: state.factions.map((f) =>
        f.id === 0 ? { ...f, servantNode: BRIDGE_EAST } : f,
      ),
    };
    const next = applyMove(atBridge, { type: "moveServant", factionId: 0, to: SHINTO_AVE });
    expect(next).toBe(atBridge);
  });

  it("rejects non-adjacent, unknown and same-node moves", () => {
    const state = makeState();
    expect(applyMove(state, { type: "moveServant", factionId: 0, to: HARBOR_PIER })).toBe(state);
    expect(applyMove(state, { type: "moveServant", factionId: 0, to: CROSSROADS })).toBe(state);
    expect(
      applyMove(state, { type: "moveServant", factionId: 99, to: EMIYA }),
    ).toBe(state);
  });
});

describe("initMapRuntime", () => {
  it("is deterministic for a given seed", () => {
    const a = initMapRuntime(makeRng(seedFromString("slot-seed")));
    const b = initMapRuntime(makeRng(seedFromString("slot-seed")));
    expect(a.slotContents).toEqual(b.slotContents);
  });

  it("fills every slot node with a pool entry", () => {
    const runtime = initMapRuntime(makeRng(seedFromString("slot-seed-2")));
    expect(Object.keys(runtime.slotContents)).toHaveLength(SLOT_NODES.length);
    for (const node of SLOT_NODES) {
      const content = runtime.slotContents[node.id];
      expect(content, String(node.id)).toBeDefined();
      expect(content.magnitude).toBeGreaterThan(0);
    }
    expect(runtime.revealedSlots).toEqual([]);
    expect(runtime.claimedSlots).toEqual([]);
  });

  it("never assigns slots to non-slot nodes", () => {
    const runtime = initMapRuntime(makeRng(seedFromString("slot-seed-3")));
    for (const key of Object.keys(runtime.slotContents)) {
      expect(NODE_BY_ID.get(key as NodeId)?.kind).toBe("slot");
    }
  });
});

describe("investigateNode (MAP-03)", () => {
  function stateWithSlot(kind: "trap" | "leylineBoost", magnitude: number): GameState {
    const base = makeState();
    const runtime = mapRuntime(base);
    return {
      ...base,
      mapState: { ...runtime, slotContents: { ...runtime.slotContents, [BACKWOODS]: { kind, magnitude } } },
      factions: base.factions.map((f) =>
        f.id === 0 ? { ...f, servantNode: BACKWOODS, masterNode: BACKWOODS } : f,
      ),
    };
  }

  it("spends AP, reveals and claims the slot", () => {
    const state = stateWithSlot("leylineBoost", 1);
    const next = applyInvestigate(state, { type: "investigateNode", factionId: 0, node: BACKWOODS });
    expect(next.ap).toBe(state.ap - AP_COSTS.scout);
    expect(mapRuntime(next).revealedSlots).toContain(BACKWOODS);
    expect(mapRuntime(next).claimedSlots).toContain(BACKWOODS);
    expect(leylineLevel(mapRuntime(next), BACKWOODS)).toBe(1);
    expect(next.log.at(-1)?.key).toBe("log.map.slot.leylineBoost");
  });

  it("hurts the master on a trap", () => {
    const state = stateWithSlot("trap", 6);
    const next = applyInvestigate(state, { type: "investigateNode", factionId: 0, node: BACKWOODS });
    expect(next.factions[0].masterHp).toBe(state.factions[0].masterHp - 6);
    expect(next.factions[0].mana).toBeLessThan(state.factions[0].mana);
  });

  it("refuses non-slot nodes, absent factions and repeat claims", () => {
    const state = stateWithSlot("trap", 6);
    expect(
      applyInvestigate(state, { type: "investigateNode", factionId: 0, node: EMIYA }),
    ).toBe(state);
    // 1진영은 슬롯 노드에 없다
    expect(
      applyInvestigate(state, { type: "investigateNode", factionId: 1, node: BACKWOODS }),
    ).toBe(state);

    const once = applyInvestigate(state, { type: "investigateNode", factionId: 0, node: BACKWOODS });
    expect(
      applyInvestigate(once, { type: "investigateNode", factionId: 0, node: BACKWOODS }),
    ).toBe(once);
  });
});

describe("occupyLeyline", () => {
  it("claims a leyline the faction stands on and feeds mana regen", () => {
    const base = makeState();
    const state: GameState = {
      ...base,
      factions: base.factions.map((f) =>
        f.id === 0 ? { ...f, servantNode: RYUUDOU_HALL, masterNode: RYUUDOU_HALL } : f,
      ),
    };
    const next = applyOccupyLeyline(state, {
      type: "occupyLeyline",
      factionId: 0,
      node: RYUUDOU_HALL,
    });
    expect(next.ap).toBe(state.ap - AP_COSTS.occupyLeyline);
    expect(mapRuntime(next).leylineOccupants[RYUUDOU_HALL]).toBe(0);
    expect(leylineRegenFor(next, 0)).toBe(3 * LEYLINE_REGEN);
    expect(leylineRegenFor(next, 1)).toBe(0);
  });

  it("refuses nodes without a leyline or without presence", () => {
    const state = makeState();
    expect(
      applyOccupyLeyline(state, { type: "occupyLeyline", factionId: 0, node: CROSSROADS }),
    ).toBe(state);
    expect(
      applyOccupyLeyline(state, { type: "occupyLeyline", factionId: 0, node: RYUUDOU_HALL }),
    ).toBe(state);
  });
});

describe("mapReducer", () => {
  it("dispatches every map action kind", () => {
    const state = makeState();
    const moved = mapReducer(state, { type: "moveServant", factionId: 0, to: EMIYA });
    expect(moved.factions[0].servantNode).toBe(EMIYA);

    const movedMaster = mapReducer(state, { type: "moveMaster", factionId: 0, to: RYUUDOU_GATE });
    expect(movedMaster.factions[0].masterNode).toBe(RYUUDOU_GATE);

    // 잘못된 대상은 동일 참조
    expect(mapReducer(state, { type: "occupyLeyline", factionId: 0, node: EMIYA })).toBe(state);
    expect(mapReducer(state, { type: "investigateNode", factionId: 0, node: EMIYA })).toBe(state);
  });
});
