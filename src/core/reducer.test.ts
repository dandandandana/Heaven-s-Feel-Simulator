// OWNED BY T1 — 코어 리듀서 + pendingRoll(운명점) 배선 테스트.
import { describe, it, expect } from "vitest";
import type { GameAction } from "./reducer/index";
import { gameReducer } from "./reducer/index";
import { makeFixtureDiceState, makeFixtureState } from "./fixtures";

describe("gameReducer — confirmRoll", () => {
  it("pendingRoll을 걷어내고 record를 rollLog에 적재한다", () => {
    const state = makeFixtureDiceState();
    const before = state.rollLog.length;
    const next = gameReducer(state, { type: "confirmRoll" });

    expect(next.pendingRoll).toBeNull();
    expect(next.rollLog).toHaveLength(before + 1);
    expect(next.rollLog[next.rollLog.length - 1].id).toBe(3);
    expect(next.nextRollId).toBe(4);
  });

  it("resume continuation이 실행되어 rollRef가 달린 로그가 붙는다", () => {
    const state = makeFixtureDiceState();
    const next = gameReducer(state, { type: "confirmRoll" });
    const entry = next.log[next.log.length - 1];

    expect(next.log.length).toBe(state.log.length + 1);
    expect(entry.rollRef).toBe(next.rollLog.length - 1);
    expect(next.rollLog[entry.rollRef!].id).toBe(3);
  });

  it("확정 시 rerollCount가 이번 판정에서 쓴 재굴림 수로 기록된다", () => {
    let state = makeFixtureDiceState();
    state = gameReducer(state, { type: "rerollDice" });
    state = gameReducer(state, { type: "rerollDice" });
    const next = gameReducer(state, { type: "confirmRoll" });
    expect(next.rollLog[next.rollLog.length - 1].rerollCount).toBe(2);
  });

  it("pendingRoll이 없으면 동일 참조를 돌려준다", () => {
    const state = makeFixtureState();
    expect(gameReducer(state, { type: "confirmRoll" })).toBe(state);
  });

  it("원본 상태를 변형하지 않는다", () => {
    const state = makeFixtureDiceState();
    const snapshot = JSON.parse(JSON.stringify(state));
    gameReducer(state, { type: "confirmRoll" });
    expect(JSON.parse(JSON.stringify(state))).toEqual(snapshot);
  });
});

describe("gameReducer — rerollDice (운명점)", () => {
  it("rerollsUsed와 fate.totalRerolls를 함께 올린다", () => {
    const state = makeFixtureDiceState({ fate: { setting: 3, totalRerolls: 1 } });
    const next = gameReducer(state, { type: "rerollDice" });

    expect(next.pendingRoll?.rerollsUsed).toBe(1);
    expect(next.fate.totalRerolls).toBe(2);
    expect(next.phase).toBe("diceResult");
  });

  it("fate.setting을 넘겨 쓸 수 없다", () => {
    let state = makeFixtureDiceState({ fate: { setting: 2, totalRerolls: 0 } });
    state = gameReducer(state, { type: "rerollDice" });
    state = gameReducer(state, { type: "rerollDice" });
    const capped = gameReducer(state, { type: "rerollDice" });

    expect(capped).toBe(state);
    expect(capped.pendingRoll?.rerollsUsed).toBe(2);
    expect(capped.fate.totalRerolls).toBe(2);
  });

  it("운명점 0 설정이면 재굴림이 불가능하다", () => {
    const state = makeFixtureDiceState({ fate: { setting: 0, totalRerolls: 0 } });
    expect(gameReducer(state, { type: "rerollDice" })).toBe(state);
  });

  it("pendingRoll이 없으면 무시한다", () => {
    const state = makeFixtureState();
    expect(gameReducer(state, { type: "rerollDice" })).toBe(state);
  });
});

describe("gameReducer — 기타 코어 액션", () => {
  it("setWish는 소원을 저장하고, 같은 값이면 동일 참조", () => {
    const state = makeFixtureState();
    const next = gameReducer(state, { type: "setWish", wish: "전지전능" });
    expect(next.wish).toBe("전지전능");
    expect(gameReducer(next, { type: "setWish", wish: "전지전능" })).toBe(next);
  });

  it("advancePhase는 코어 전이표를 따른다", () => {
    const intro = makeFixtureState({ phase: "intro" });
    expect(gameReducer(intro, { type: "advancePhase" }).phase).toBe("dayActions");

    const wish = makeFixtureState({ phase: "grailWish" });
    expect(gameReducer(wish, { type: "advancePhase" }).phase).toBe("memoir");

    const memoir = makeFixtureState({ phase: "memoir" });
    expect(gameReducer(memoir, { type: "advancePhase" }).phase).toBe("gameOver");
  });

  it("전이표에 없는 페이즈에서 advancePhase는 no-op", () => {
    const state = makeFixtureDiceState();
    expect(gameReducer(state, { type: "advancePhase" })).toBe(state);
  });

  it("loadState는 주어진 상태로 교체한다", () => {
    const current = makeFixtureState();
    const loaded = makeFixtureState({ day: 11, seed: "loaded" });
    expect(gameReducer(current, { type: "loadState", state: loaded })).toBe(loaded);
  });

  it("미구현 도메인 액션 / 알 수 없는 액션은 동일 참조를 돌려준다", () => {
    const state = makeFixtureState();
    // combat 슬롯이 null이면 전투 액션은 무시된다 (동일 참조)
    expect(
      gameReducer(state, { type: "combatCommand", command: { kind: "evade" } } as GameAction),
    ).toBe(state);
    expect(gameReducer(state, { type: "nonsense" } as unknown as GameAction)).toBe(state);
  });
});
