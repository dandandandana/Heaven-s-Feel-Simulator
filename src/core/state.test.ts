// OWNED BY T1 — GameState 초기화/직렬화 테스트.
import { describe, it, expect } from "vitest";
import type { Servant } from "../data/types";
import {
  COMMAND_SEAL_COUNT,
  MASTER_HP,
  MANA_MAX,
  AP_PER_SEGMENT,
  ROLL_LOG_MAX,
} from "./coreConfig";
import {
  appendRollRecord,
  createInitialState,
  deserializeGame,
  playerFaction,
  serializeGame,
} from "./state";
import type { RollRecord } from "./diceTypes";
import {
  FIXTURE_PLAYER_SERVANT_ID,
  FIXTURE_SERVANTS,
  makeFixtureDiceState,
  makeFixtureState,
} from "./fixtures";

function byIdMap(servants: Servant[]): Map<number, Servant> {
  return new Map(servants.map((s) => [s.id, s]));
}

describe("createInitialState", () => {
  const state = createInitialState({
    seed: "init-seed",
    participants: FIXTURE_SERVANTS,
    playerServantId: FIXTURE_PLAYER_SERVANT_ID,
    fateSetting: 3,
  });

  it("기본 형태가 온전하다", () => {
    expect(state.schema).toBe(1);
    expect(state.seed).toBe("init-seed");
    expect(state.day).toBe(1);
    expect(state.segment).toBe("day");
    expect(state.phase).toBe("intro");
    expect(state.ap).toBe(AP_PER_SEGMENT);
    expect(state.log).toEqual([]);
    expect(state.rollLog).toEqual([]);
    expect(state.nextRollId).toBe(1);
    expect(state.pendingRoll).toBeNull();
    expect(state.fate).toEqual({ setting: 3, totalRerolls: 0 });
    expect(state.wish).toBeNull();
    expect(state.combat).toBeNull();
    expect(state.intel).toBeNull();
    expect(state.mapState).toBeNull();
  });

  it("진영이 참가자 수만큼 생기고 id가 인덱스와 일치한다", () => {
    expect(state.factions).toHaveLength(FIXTURE_SERVANTS.length);
    state.factions.forEach((f, i) => {
      expect(f.id).toBe(i);
      expect(f.servantId).toBe(FIXTURE_SERVANTS[i].id);
      expect(f.commandSeals).toBe(COMMAND_SEAL_COUNT);
      expect(f.masterHp).toBe(MASTER_HP);
      expect(f.mana).toBe(MANA_MAX);
      expect(f.manaMax).toBe(MANA_MAX);
      expect(f.aptitude).toBe("B");
      expect(f.servantAlive).toBe(true);
      expect(f.masterAlive).toBe(true);
      expect(f.npGauge).toBe(0);
      expect(f.masterNode).toBe(f.servantNode);
    });
  });

  it("플레이어 진영이 정확히 하나다", () => {
    expect(state.factions.filter((f) => f.isPlayer)).toHaveLength(1);
    expect(playerFaction(state)?.servantId).toBe(FIXTURE_PLAYER_SERVANT_ID);
  });

  it("servantMap이 참가자 전원을 담는다", () => {
    expect(Object.keys(state.servantMap).map(Number).sort((a, b) => a - b)).toEqual(
      FIXTURE_SERVANTS.map((s) => s.id).sort((a, b) => a - b),
    );
  });

  it("같은 시드는 같은 rng 초기 상태를 만든다", () => {
    const other = createInitialState({
      seed: "init-seed",
      participants: FIXTURE_SERVANTS,
      playerServantId: FIXTURE_PLAYER_SERVANT_ID,
      fateSetting: 3,
    });
    expect(other.rng).toEqual(state.rng);
  });
});

describe("appendRollRecord", () => {
  function rec(id: number): RollRecord {
    return {
      id,
      day: 1,
      actorFactionId: 0,
      purposeKey: "roll.purpose.test",
      result: {
        natural: 16,
        mods: [],
        modTotal: 0,
        total: 16,
        outcome: "success",
        margin: 0,
        capsApplied: { skillCap: false, gapCap: false },
      },
      rerollCount: 0,
    };
  }

  it("nextRollId를 전진시킨다", () => {
    const state = makeFixtureState({ rollLog: [], nextRollId: 1 });
    const { rollLog, nextRollId } = appendRollRecord(state, rec(1));
    expect(rollLog).toHaveLength(1);
    expect(nextRollId).toBe(2);
  });

  it("ROLL_LOG_MAX 링버퍼로 앞에서 잘린다", () => {
    let state = makeFixtureState({ rollLog: [], nextRollId: 1 });
    for (let i = 1; i <= ROLL_LOG_MAX + 25; i++) {
      state = { ...state, ...appendRollRecord(state, rec(i)) };
    }
    expect(state.rollLog).toHaveLength(ROLL_LOG_MAX);
    expect(state.rollLog[0].id).toBe(26);
    expect(state.rollLog[state.rollLog.length - 1].id).toBe(ROLL_LOG_MAX + 25);
    expect(state.nextRollId).toBe(ROLL_LOG_MAX + 26);
  });
});

describe("serialize / deserialize", () => {
  it("왕복하면 servantMap 외 전부 동일하다", () => {
    const state = makeFixtureState();
    const save = serializeGame(state, 1_700_000_000_000);
    expect(save.schema).toBe(1);
    expect(save.savedAt).toBe(1_700_000_000_000);
    expect(save.seed).toBe(state.seed);
    expect(save.state.servantIds.sort((a, b) => a - b)).toEqual(
      FIXTURE_SERVANTS.map((s) => s.id).sort((a, b) => a - b),
    );

    const restored = deserializeGame(save, byIdMap(FIXTURE_SERVANTS));
    expect(restored).not.toBeNull();
    expect(restored).toEqual(state);
  });

  it("JSON 직렬화를 거쳐도 왕복한다 (localStorage 경로)", () => {
    const state = makeFixtureState();
    const save = serializeGame(state, 1);
    const roundtripped = JSON.parse(JSON.stringify(save));
    const restored = deserializeGame(roundtripped, byIdMap(FIXTURE_SERVANTS));
    expect(restored).toEqual(state);
  });

  it("pendingRoll이 왕복에서 보존된다", () => {
    const state = makeFixtureDiceState();
    const restored = deserializeGame(
      JSON.parse(JSON.stringify(serializeGame(state, 2))),
      byIdMap(FIXTURE_SERVANTS),
    );
    expect(restored?.phase).toBe("diceResult");
    expect(restored?.pendingRoll).toEqual(state.pendingRoll);
    expect(restored?.pendingRoll?.resume.kind).toBe("debug");
    expect(restored?.pendingRoll?.spec.dc).toBe(22);
  });

  it("서번트가 없으면 null", () => {
    const save = serializeGame(makeFixtureState(), 3);
    const partial = byIdMap(FIXTURE_SERVANTS.filter((s) => s.id !== 23));
    expect(deserializeGame(save, partial)).toBeNull();
  });

  it("스키마가 다르면 null", () => {
    const save = serializeGame(makeFixtureState(), 4);
    const bad = { ...save, schema: 99 } as unknown as typeof save;
    expect(deserializeGame(bad, byIdMap(FIXTURE_SERVANTS))).toBeNull();

    const badInner = { ...save, state: { ...save.state, schema: 2 } } as unknown as typeof save;
    expect(deserializeGame(badInner, byIdMap(FIXTURE_SERVANTS))).toBeNull();
  });
});

describe("fixtures", () => {
  it("makeFixtureState는 결정적이다", () => {
    expect(makeFixtureState()).toEqual(makeFixtureState());
  });

  it("overrides가 반영된다", () => {
    expect(makeFixtureState({ day: 9, phase: "gameOver" }).day).toBe(9);
    expect(makeFixtureState({ phase: "gameOver" }).phase).toBe("gameOver");
  });

  it("탈락 진영과 로그/굴림 기록이 들어있다", () => {
    const state = makeFixtureState();
    expect(state.factions.filter((f) => f.servantAlive)).toHaveLength(6);
    expect(state.log.length).toBeGreaterThanOrEqual(3);
    expect(state.rollLog.length).toBeGreaterThanOrEqual(2);
    expect(state.rollLog[1].opposed?.won).toBe(true);
  });
});
