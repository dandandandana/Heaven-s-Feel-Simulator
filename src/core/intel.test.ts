// OWNED BY T5 (INFO) — 스펙 §8. 전부 결정적(순수 함수 입출력 검증, 랜덤 없음).
import { describe, it, expect } from "vitest";
import { nodeId } from "./base";
import type { ClueAxis, IntelState } from "./intelTypes";
import {
  addClue,
  canGuardNp,
  clueFromObserveStance,
  clueFromResearch,
  clueFromSighting,
  effectiveInfoBonus,
  fogLevelView,
  getIntel,
  grantTrueName,
  grantTrueNameToAll,
  infoBonus,
  infoRollModifier,
  initIntelMatrix,
  nextMissingAxis,
  npEvadePenalty,
  updateLastKnown,
} from "./systems/intel";
import { displayWinRate, estimateWinRate } from "./systems/winrateEstimate";
import { FIXTURE_SERVANTS } from "./fixtures";

function mkIntel(overrides: Partial<IntelState> = {}): IntelState {
  return {
    targetFactionId: 1,
    clues: [],
    trueNameKnown: false,
    lastKnownNode: null,
    lastKnownDay: null,
    ...overrides,
  };
}

// ─────────────────────────────── 정보 행렬 ───────────────────────────────

describe("initIntelMatrix", () => {
  it("모든 진영이 서로를 추적하고 자기 자신은 제외한다", () => {
    const matrix = initIntelMatrix([0, 1, 2]);
    expect(Object.keys(matrix[0])).toEqual(["1", "2"]);
    expect(matrix[0][1]).toEqual(mkIntel({ targetFactionId: 1 }));
    expect(matrix[1][0]).toEqual(mkIntel({ targetFactionId: 0 }));
    expect(matrix[0][0]).toBeUndefined();
  });
});

// ─────────────────────────────── addClue (INFO-01/05) ───────────────────────────────

describe("addClue", () => {
  it("중복 단서는 무시하고 gained:false를 돌려준다", () => {
    let matrix = initIntelMatrix([0, 1]);
    const first = addClue(matrix, 0, 1, "weapon");
    matrix = first.matrix;
    expect(first.gained).toBe(true);
    expect(getIntel(matrix, 0, 1).clues).toEqual(["weapon"]);

    const dup = addClue(matrix, 0, 1, "weapon");
    expect(dup.gained).toBe(false);
    expect(dup.trueNameUnlocked).toBe(false);
    expect(getIntel(dup.matrix, 0, 1).clues).toEqual(["weapon"]);
  });

  it("4축이 전부 모이면 진명이 자동 특정된다 (INFO-05)", () => {
    let matrix = initIntelMatrix([0, 1]);
    const axes: ClueAxis[] = ["weapon", "origin", "gender"];
    let lastResult;
    for (const axis of axes) {
      lastResult = addClue(matrix, 0, 1, axis);
      matrix = lastResult.matrix;
      expect(lastResult.trueNameUnlocked).toBe(false);
    }
    const final = addClue(matrix, 0, 1, "trait");
    expect(final.trueNameUnlocked).toBe(true);
    expect(getIntel(final.matrix, 0, 1).trueNameKnown).toBe(true);
    expect(getIntel(final.matrix, 0, 1).clues).toHaveLength(4);
  });

  it("원본 matrix를 변형하지 않는다 (불변)", () => {
    const matrix = initIntelMatrix([0, 1]);
    const snapshot = JSON.parse(JSON.stringify(matrix));
    addClue(matrix, 0, 1, "weapon");
    expect(matrix).toEqual(snapshot);
  });
});

// ─────────────────────────────── infoBonus 캡 (INFO-02~04/06) ───────────────────────────────

describe("infoBonus / effectiveInfoBonus", () => {
  it("단서 1개당 +1, 상한 없이 단서만 있으면 그대로 합산된다", () => {
    const intel = mkIntel({ clues: ["weapon", "origin"] });
    expect(infoBonus(intel)).toBe(2);
  });

  it("4단서(+4) + 진명(+2) = 6이지 7이 아니다 (INFO_BONUS_CAP=6)", () => {
    const intel = mkIntel({
      clues: ["weapon", "origin", "gender", "trait"],
      trueNameKnown: true,
    });
    expect(infoBonus(intel)).toBe(6);
  });

  it("AI는 infoBonus가 더 높아도 AI_INFO_CAP(2)로 클램프된다", () => {
    const intel = mkIntel({
      clues: ["weapon", "origin", "gender", "trait"],
      trueNameKnown: true,
    });
    expect(infoBonus(intel)).toBe(6);
    expect(effectiveInfoBonus(intel, false)).toBe(2);
    expect(effectiveInfoBonus(intel, true)).toBe(6);
  });

  it("infoRollModifier는 kind:info, key:mod.info로 관측자별 유효 보정을 싣는다", () => {
    const intel = mkIntel({ clues: ["weapon", "origin", "gender", "trait"], trueNameKnown: true });
    expect(infoRollModifier(intel, true)).toEqual({ key: "mod.info", kind: "info", value: 6 });
    expect(infoRollModifier(intel, false)).toEqual({ key: "mod.info", kind: "info", value: 2 });
  });
});

// ─────────────────────────────── 진명 공개 ───────────────────────────────

describe("grantTrueName / grantTrueNameToAll", () => {
  it("grantTrueName은 지정된 관측자에게만 진명을 공개한다", () => {
    const matrix = initIntelMatrix([0, 1, 2]);
    const updated = grantTrueName(matrix, 0, 2);
    expect(getIntel(updated, 0, 2).trueNameKnown).toBe(true);
    expect(getIntel(updated, 1, 2).trueNameKnown).toBe(false);
  });

  it("grantTrueNameToAll은 대상을 제외한 전 진영에 진명을 공개한다", () => {
    const matrix = initIntelMatrix([0, 1, 2, 3]);
    const updated = grantTrueNameToAll(matrix, 2);
    expect(getIntel(updated, 0, 2).trueNameKnown).toBe(true);
    expect(getIntel(updated, 1, 2).trueNameKnown).toBe(true);
    expect(getIntel(updated, 3, 2).trueNameKnown).toBe(true);
    // 대상(2) 자신의 행은 건드리지 않는다
    expect(updated[2]).toEqual(matrix[2]);
  });
});

// ─────────────────────────────── lastKnown 갱신 ───────────────────────────────

describe("updateLastKnown", () => {
  it("노드/일차를 불변 갱신한다", () => {
    const matrix = initIntelMatrix([0, 1]);
    const updated = updateLastKnown(matrix, 0, 1, nodeId("bridge:fuyuki-ohashi"), 5);
    const intel = getIntel(updated, 0, 1);
    expect(intel.lastKnownNode).toBe(nodeId("bridge:fuyuki-ohashi"));
    expect(intel.lastKnownDay).toBe(5);
  });
});

// ─────────────────────────────── fogLevelView 사다리 ───────────────────────────────

describe("fogLevelView", () => {
  it("단서 없음 + 클래스 모름 → unknown", () => {
    expect(fogLevelView(mkIntel(), false)).toBe("unknown");
  });

  it("클래스만 앎(단서 0) → classRevealed", () => {
    expect(fogLevelView(mkIntel(), true)).toBe("classRevealed");
  });

  it("단서 1개(클래스 모름이어도) → classRevealed", () => {
    expect(fogLevelView(mkIntel({ clues: ["weapon"] }), false)).toBe("classRevealed");
  });

  it("단서 2개 이상 → statsRevealed", () => {
    expect(fogLevelView(mkIntel({ clues: ["weapon", "origin"] }), false)).toBe("statsRevealed");
  });

  it("진명 특정 → fullyRevealed (다른 조건 무관)", () => {
    expect(fogLevelView(mkIntel({ trueNameKnown: true }), false)).toBe("fullyRevealed");
  });
});

// ─────────────────────────────── 단서 획득 경로 헬퍼 ───────────────────────────────

describe("clue acquisition helpers", () => {
  it("nextMissingAxis는 preferred 순서상 처음 없는 축을 돌려준다", () => {
    expect(nextMissingAxis(mkIntel(), ["weapon", "trait"])).toBe("weapon");
    expect(nextMissingAxis(mkIntel({ clues: ["weapon"] }), ["weapon", "trait"])).toBe("trait");
    expect(nextMissingAxis(mkIntel({ clues: ["weapon", "trait"] }), ["weapon", "trait"])).toBeNull();
  });

  it("clueFromObserveStance는 무장을 우선하고, 이미 있으면 특성으로 넘어간다", () => {
    expect(clueFromObserveStance(mkIntel())).toBe("weapon");
    expect(clueFromObserveStance(mkIntel({ clues: ["weapon"] }))).toBe("trait");
  });

  it("clueFromResearch/clueFromSighting은 고정 축을 돌려준다", () => {
    expect(clueFromResearch()).toBe("origin");
    expect(clueFromSighting()).toBe("gender");
  });
});

// ─────────────────────────────── INFO-10 게이트 ───────────────────────────────

describe("canGuardNp / npEvadePenalty (INFO-10)", () => {
  it("진명 모르면 맞보구/방어 선택지가 잠기고 회피에 -4", () => {
    const unknown = mkIntel();
    expect(canGuardNp(unknown)).toBe(false);
    expect(npEvadePenalty(unknown)).toBe(-4);
  });

  it("진명 알면 페널티가 사라진다", () => {
    const known = mkIntel({ trueNameKnown: true });
    expect(canGuardNp(known)).toBe(true);
    expect(npEvadePenalty(known)).toBe(0);
  });
});

// ─────────────────────────────── estimateWinRate (INFO-08) ───────────────────────────────

describe("estimateWinRate", () => {
  const [servantA, servantB] = FIXTURE_SERVANTS;

  it("미러 매치(동일 서번트) 기본 승률은 50%다", () => {
    expect(estimateWinRate(servantA, servantA, 0)).toBeCloseTo(0.5, 6);
  });

  it("infoBonus 6은 기본 승률에서 +18pp만큼 이동시킨다 (6 × 0.03)", () => {
    const base = estimateWinRate(servantA, servantA, 0);
    const boosted = estimateWinRate(servantA, servantA, 6);
    expect(boosted - base).toBeCloseTo(0.18, 6);
    expect(boosted).toBeCloseTo(0.68, 6);
  });

  it("결과는 항상 [0,1]로 클램프된다 (극단적 infoBonus에서도 0%는 없다는 설계 원칙과 별개로 상한 보장)", () => {
    const clampedHigh = estimateWinRate(servantA, servantA, 1000);
    expect(clampedHigh).toBeLessThanOrEqual(1);
    const clampedLow = estimateWinRate(servantA, servantA, -1000);
    expect(clampedLow).toBeGreaterThanOrEqual(0);
  });

  it("스코어 페널티는 마치 스탯이 낮아진 것처럼 승률을 이동시킨다", () => {
    const base = estimateWinRate(servantA, servantB, 0);
    const penalized = estimateWinRate(servantA, servantB, 0, 5);
    expect(penalized).toBeLessThan(base);
  });
});

// ─────────────────────────────── displayWinRate (INFO-09) ───────────────────────────────

describe("displayWinRate", () => {
  it("단서 0개 → unknown (???) ", () => {
    expect(displayWinRate(0.57, mkIntel())).toEqual({ kind: "unknown" });
  });

  it("단서 1개 → ±27pp 구간", () => {
    const result = displayWinRate(0.5, mkIntel({ clues: ["weapon"] }));
    expect(result).toEqual({ kind: "range", lo: 23, hi: 77 });
  });

  it("단서 2개 → ±7pp 구간", () => {
    const result = displayWinRate(0.5, mkIntel({ clues: ["weapon", "origin"] }));
    expect(result).toEqual({ kind: "range", lo: 43, hi: 57 });
  });

  it("단서 4개(진명 미특정 상태는 시스템상 불가하지만 방어적으로) 도 3개와 동일 폭을 쓴다", () => {
    const result = displayWinRate(
      0.5,
      mkIntel({ clues: ["weapon", "origin", "gender", "trait"] }),
    );
    expect(result).toEqual({ kind: "range", lo: 43, hi: 57 });
  });

  it("진명 특정 → 정확값, 구간표를 거치지 않는다", () => {
    expect(displayWinRate(0.573, mkIntel({ trueNameKnown: true }))).toEqual({
      kind: "exact",
      value: 57,
    });
  });

  it("구간은 [1,99]로 클램프된다", () => {
    const nearZero = displayWinRate(0.02, mkIntel({ clues: ["weapon"] }));
    expect(nearZero).toEqual({ kind: "range", lo: 1, hi: 29 });
    const nearOne = displayWinRate(0.98, mkIntel({ clues: ["weapon"] }));
    expect(nearOne).toEqual({ kind: "range", lo: 71, hi: 99 });
  });
});
