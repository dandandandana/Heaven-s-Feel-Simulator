// OWNED BY T2 — DICE 엔진 (스펙 §6). 전부 시드 고정 = 결정적.
import { describe, it, expect } from "vitest";
import {
  DC_EASY,
  DC_HARD,
  DC_STANDARD,
  OVERWHELM_MARGIN,
  TOTAL_GAP_CAP,
} from "../data/config/dice";
import type { RollModifier } from "./diceTypes";
import {
  beginRoll,
  capMods,
  check,
  luckCheck,
  makeRollRecord,
  opposed,
  resolveCheck,
  resolveOpposed,
  resolveRollNow,
  rollFromSpec,
  statBonus,
  sumMods,
} from "./dice";
import { makeRng, seedFromString } from "./rng";
import { gameReducer } from "./reducer/index";
import { makeFixtureDiceState, makeFixtureState } from "./fixtures";
import type { RollSpec } from "./state";

const skill = (value: number, key = "mod.skill.x"): RollModifier => ({ key, kind: "skill", value });
const situation = (value: number): RollModifier => ({
  key: "mod.situation.x",
  kind: "situation",
  value,
});
const stat = (value: number): RollModifier => ({ key: "mod.stat.x", kind: "stat", value });

// ─────────────────────────── DICE-02 스탯보정 ───────────────────────────

describe("statBonus (DICE-02)", () => {
  it("랭크 점수 → 보정 표와 일치한다", () => {
    expect(statBonus(3)).toBe(-7.5); // E
    expect(statBonus(4)).toBe(-4.5); // D
    expect(statBonus(5)).toBe(-1.5); // C
    expect(statBonus(6)).toBe(1.5); // B
    expect(statBonus(7)).toBe(4.5); // A
    expect(statBonus(8)).toBe(7.5); // EX
  });

  it("± 는 ±1.5 이고 중앙값 5.5 는 0 이다", () => {
    expect(statBonus(6.5)).toBe(3); // B+
    expect(statBonus(5.5)).toBe(0);
    expect(statBonus(2.5)).toBe(-9);
  });

  it("최대 격차는 15 다 (EX vs E)", () => {
    expect(statBonus(8) - statBonus(3)).toBe(15);
  });
});

// ─────────────────────────── DICE-07 캡 ───────────────────────────

describe("capMods (DICE-07)", () => {
  it("스킬 개별 보정을 ±6 으로 클램프한다", () => {
    const capped = capMods([skill(8)]);
    expect(capped.mods[0].value).toBe(6);
    expect(capped.skillCapApplied).toBe(true);

    const negative = capMods([skill(-11)]);
    expect(negative.mods[0].value).toBe(-6);
    expect(negative.skillCapApplied).toBe(true);
  });

  it("캡 이내면 그대로 두고 플래그도 서지 않는다", () => {
    const capped = capMods([skill(4), skill(3)]);
    expect(sumMods(capped.mods)).toBe(7);
    expect(capped.skillCapApplied).toBe(false);
  });

  it("스킬 합계가 ±9 를 넘으면 비례 축소한다", () => {
    const capped = capMods([skill(5, "a"), skill(5, "b"), skill(5, "c")]);
    expect(sumMods(capped.mods)).toBeCloseTo(9, 6);
    for (const mod of capped.mods) expect(mod.value).toBeCloseTo(3, 6);
    expect(capped.skillCapApplied).toBe(true);
  });

  it("개별 캡을 먼저 먹고 나서 합계 캡을 먹는다", () => {
    // 10,10,10 → 6,6,6 (18) → ×0.5 → 3,3,3
    const capped = capMods([skill(10, "a"), skill(10, "b"), skill(10, "c")]);
    expect(sumMods(capped.mods)).toBeCloseTo(9, 6);
    for (const mod of capped.mods) expect(mod.value).toBeCloseTo(3, 6);
  });

  it("비례 축소는 순서 무관이다", () => {
    const forward = capMods([skill(6, "a"), skill(4, "b"), skill(2, "c")]);
    const reversed = capMods([skill(2, "c"), skill(4, "b"), skill(6, "a")]);
    const byKey = (mods: RollModifier[]) =>
      Object.fromEntries(mods.map((m) => [m.key, m.value]));
    expect(byKey(forward.mods)).toEqual(byKey(reversed.mods));
    expect(sumMods(forward.mods)).toBeCloseTo(9, 6);
  });

  it("음수 합계도 −9 로 축소한다", () => {
    const capped = capMods([skill(-6, "a"), skill(-6, "b")]);
    expect(sumMods(capped.mods)).toBeCloseTo(-9, 6);
  });

  it("스킬 외 종류는 전혀 건드리지 않는다", () => {
    const mods = [stat(7.5), situation(12), { key: "i", kind: "info", value: 6 } as RollModifier];
    const capped = capMods(mods);
    expect(capped.mods).toEqual(mods);
    expect(capped.skillCapApplied).toBe(false);
  });

  it("혼합 시 스킬만 축소되고 나머지는 남는다", () => {
    const capped = capMods([stat(7.5), skill(8, "a"), skill(8, "b")]);
    const skills = capped.mods.filter((m) => m.kind === "skill");
    expect(sumMods(skills)).toBeCloseTo(9, 6);
    expect(capped.mods.find((m) => m.kind === "stat")!.value).toBe(7.5);
  });
});

// ─────────────────────────── DICE-01/03/04 단일 판정 ───────────────────────────

describe("check (DICE-01/03/04)", () => {
  it("자연 32 는 DC 를 못 넘겨도 대성공이다", () => {
    const result = resolveCheck(32, [stat(-7.5)], DC_HARD);
    expect(result.total).toBe(24.5);
    expect(result.total < DC_HARD).toBe(true);
    expect(result.outcome).toBe("critSuccess");
  });

  it("자연 1 은 DC 를 넘겨도 대실패다", () => {
    const result = resolveCheck(1, [situation(30)], DC_STANDARD);
    expect(result.total).toBe(31);
    expect(result.outcome).toBe("critFailure");
  });

  it("DC 경계: 같으면 성공, 하나 모자라면 실패", () => {
    expect(resolveCheck(22, [], DC_STANDARD).outcome).toBe("success");
    expect(resolveCheck(21, [], DC_STANDARD).outcome).toBe("failure");
    expect(resolveCheck(17, [stat(-1.5)], DC_EASY).outcome).toBe("failure"); // 15.5
    expect(resolveCheck(18, [stat(-1.5)], DC_EASY).outcome).toBe("success"); // 16.5
  });

  it("margin = 총합 − DC", () => {
    const result = resolveCheck(20, [stat(4.5), situation(-2)], DC_STANDARD);
    expect(result.modTotal).toBe(2.5);
    expect(result.total).toBe(22.5);
    expect(result.margin).toBe(0.5);
    expect(resolveCheck(10, [], DC_STANDARD).margin).toBe(-12);
  });

  it("판정에 사용된 캡 적용 후 보정을 기록한다", () => {
    const result = resolveCheck(20, [skill(9)], DC_STANDARD);
    expect(result.modTotal).toBe(6);
    expect(result.capsApplied).toEqual({ skillCap: true, gapCap: false });
  });

  it("굴림 눈은 항상 1..32 이고 총합과 정합한다", () => {
    const rng = makeRng(seedFromString("check-range"));
    for (let i = 0; i < 500; i++) {
      const result = check(rng, { mods: [stat(1.5)], dc: DC_STANDARD });
      expect(result.natural).toBeGreaterThanOrEqual(1);
      expect(result.natural).toBeLessThanOrEqual(32);
      expect(result.total).toBe(result.natural + result.modTotal);
    }
  });
});

// ─────────────────────────── DICE-05 대항 판정 ───────────────────────────

describe("opposed (DICE-05)", () => {
  it("동점은 우세측 승", () => {
    expect(resolveOpposed(20, [], 20, [], "b").winner).toBe("b");
    expect(resolveOpposed(20, [], 20, [], "a").winner).toBe("a");
    expect(resolveOpposed(25, [], 20, [situation(5)], "a").winner).toBe("a");
  });

  it("동점이면 margin 0, 양측 margin 부호도 0", () => {
    const result = resolveOpposed(20, [], 20, [], "b");
    expect(result.margin).toBe(0);
    expect(result.a.margin).toBe(0);
    expect(result.b.margin).toBe(0);
    expect(result.overwhelming).toBe(false);
  });

  it("승자 margin 은 +, 패자는 −", () => {
    const result = resolveOpposed(28, [], 20, [], "b");
    expect(result.winner).toBe("a");
    expect(result.margin).toBe(8);
    expect(result.a.margin).toBe(8);
    expect(result.b.margin).toBe(-8);
  });

  it("margin ≥ 10 이면 압도", () => {
    expect(resolveOpposed(21, [], 11, [], "b").overwhelming).toBe(true);
    expect(resolveOpposed(20, [], 11, [], "b").overwhelming).toBe(false);
    expect(OVERWHELM_MARGIN).toBe(10);
  });

  it("자연 32 로 지면 outcome 은 critSuccess 인데 대항은 패배다", () => {
    const result = resolveOpposed(32, [], 20, [situation(20)], "b");
    expect(result.winner).toBe("b");
    expect(result.a.outcome).toBe("critSuccess");
    expect(result.b.outcome).toBe("success");
  });

  it("자연 1 로 이겨도 outcome 은 critFailure 다", () => {
    const result = resolveOpposed(1, [situation(20)], 2, [], "a");
    expect(result.winner).toBe("a");
    expect(result.a.outcome).toBe("critFailure");
  });

  it("보정 격차가 24 를 넘으면 24 로 깎고 gapCap 을 세운다", () => {
    // Δ = 30 (a 우세)
    const result = resolveOpposed(10, [situation(30)], 10, [], "b");
    expect(result.a.modTotal - result.b.modTotal).toBe(TOTAL_GAP_CAP);
    expect(result.a.capsApplied.gapCap).toBe(true);
    expect(result.b.capsApplied.gapCap).toBe(false);
    // mods 합 === modTotal 불변식 (깎인 몫이 보정 목록에 남는다)
    expect(sumMods(result.a.mods)).toBe(result.a.modTotal);
  });

  it("격차 캡은 열세측 방향에서도 동작한다", () => {
    const result = resolveOpposed(10, [], 10, [situation(30)], "b");
    expect(result.b.modTotal - result.a.modTotal).toBe(TOTAL_GAP_CAP);
    expect(result.b.capsApplied.gapCap).toBe(true);
    expect(result.a.capsApplied.gapCap).toBe(false);
  });

  it("격차가 정확히 24 면 깎지 않는다", () => {
    const result = resolveOpposed(10, [situation(24)], 10, [], "b");
    expect(result.a.modTotal).toBe(24);
    expect(result.a.capsApplied.gapCap).toBe(false);
  });

  it("opposed() 는 a → b 순으로 두 눈을 굴린다", () => {
    const seed = seedFromString("opposed-order");
    const probe = makeRng(seed);
    const expectedA = probe.int(32) + 1;
    const expectedB = probe.int(32) + 1;

    const result = opposed(makeRng(seed), [], [], "b");
    expect(result.a.natural).toBe(expectedA);
    expect(result.b.natural).toBe(expectedB);
  });
});

// ─────────────── DICE-07 §6.2 열세측 승률표 (통계 검증) ───────────────

/** 열세측(보정 0, 동점 패) 이 우세측(+Δ) 을 이길 확률을 실측한다. */
function measureUnderdogWinRate(delta: number, samples: number, seed: string): number {
  const rng = makeRng(seedFromString(seed));
  const advantagedMods: RollModifier[] = delta === 0 ? [] : [situation(delta)];
  let wins = 0;
  for (let i = 0; i < samples; i++) {
    // a = 열세측(보정 없음), b = 우세측(동점 승)
    if (opposed(rng, [], advantagedMods, "b").winner === "a") wins++;
  }
  return (wins / samples) * 100;
}

describe("§6.2 열세측 단일 판정 승률표", () => {
  const SAMPLES = 20000;
  const TOLERANCE = 1.5;
  const TABLE: { delta: number; expected: number }[] = [
    { delta: 0, expected: 48.4 },
    { delta: 5, expected: 34.3 },
    { delta: 10, expected: 22.6 },
    { delta: 15, expected: 13.3 }, // EX vs E, 최대 스탯차
    { delta: 21, expected: 5.4 },
    { delta: 24, expected: 2.7 }, // DICE-07 상한
  ];

  for (const { delta, expected } of TABLE) {
    it(`Δ=${delta} → ${expected}% (±${TOLERANCE}pp, n=${SAMPLES})`, () => {
      const measured = measureUnderdogWinRate(delta, SAMPLES, `dice-table-${delta}`);
      expect(
        Math.abs(measured - expected),
        `Δ=${delta}: 실측 ${measured.toFixed(2)}% vs 기대 ${expected}%`,
      ).toBeLessThanOrEqual(TOLERANCE);
    });
  }

  it("Δ=31 은 어떤 스킬 조합으로도 구성할 수 없다 (0% 구조적 금지)", () => {
    // 스킬 6개 ×+8 + 스탯 EX + 정보 +6 + 상황 +10 을 몰아줘도…
    const stacked: RollModifier[] = [
      skill(8, "s1"),
      skill(8, "s2"),
      skill(8, "s3"),
      skill(8, "s4"),
      skill(8, "s5"),
      skill(8, "s6"),
      stat(7.5),
      { key: "mod.info.trueName", kind: "info", value: 6 },
      situation(10),
    ];
    // 캡 전 raw 합은 31 을 훌쩍 넘는다
    expect(sumMods(stacked)).toBeGreaterThan(31);

    const sample = resolveOpposed(16, stacked, 16, [stat(-7.5)], "b");
    const effectiveGap = sample.a.modTotal - sample.b.modTotal;
    expect(effectiveGap).toBeLessThanOrEqual(TOTAL_GAP_CAP);
    expect(sample.a.capsApplied.skillCap).toBe(true);
    expect(sample.a.capsApplied.gapCap).toBe(true);

    // 그래도 열세측은 0% 가 아니다
    const rng = makeRng(seedFromString("dice-table-impossible"));
    let wins = 0;
    for (let i = 0; i < 20000; i++) {
      if (opposed(rng, [stat(-7.5)], stacked, "b").winner === "a") wins++;
    }
    expect(wins).toBeGreaterThan(0);
    const rate = (wins / 20000) * 100;
    expect(Math.abs(rate - 2.7)).toBeLessThanOrEqual(1.5);
  });
});

// ─────────────────────────── DICE-13 행운 세이브 ───────────────────────────

describe("luckCheck (DICE-13)", () => {
  it("행운보정 + 상황 −5 vs DC 22 로 조립된다", () => {
    const result = luckCheck(makeRng(seedFromString("luck")), 6);
    expect(result.dc).toBe(DC_STANDARD);
    expect(result.modTotal).toBe(statBonus(6) - 5);
    expect(result.mods.map((m) => m.kind)).toEqual(["stat", "situation"]);
  });

  it("추가 보정을 받는다", () => {
    const result = luckCheck(makeRng(seedFromString("luck")), 7, [situation(3)]);
    expect(result.modTotal).toBe(4.5 - 5 + 3);
  });

  it("스펙 §6.4 예시: 행운 B + 상황 −5, 눈 29 → 25.5 성공", () => {
    const result = resolveCheck(29, [stat(statBonus(6)), situation(-5)], DC_STANDARD);
    expect(result.total).toBe(25.5);
    expect(result.outcome).toBe("success");
  });
});

// ─────────────────────────── RollSpec / RollRecord ───────────────────────────

describe("rollFromSpec / makeRollRecord", () => {
  it("opposedMods 유무로 단일/대항이 갈린다", () => {
    const rng = makeRng(seedFromString("spec"));
    expect(rollFromSpec(rng, { mods: [], dc: DC_STANDARD }).kind).toBe("check");
    expect(rollFromSpec(rng, { mods: [], opposedMods: [] }).kind).toBe("opposed");
  });

  it("dc 미지정 단일 판정은 표준 DC 22 를 쓴다", () => {
    const rolled = rollFromSpec(makeRng(seedFromString("spec-dc")), { mods: [] });
    expect(rolled.kind === "check" && rolled.result.dc).toBe(DC_STANDARD);
  });

  it("대항 record 는 상대 결과와 승패를 함께 싣는다", () => {
    const spec: RollSpec = { mods: [situation(20)], opposedMods: [], advantaged: "a" };
    const record = makeRollRecord(makeRng(seedFromString("record")), spec, {
      id: 7,
      day: 4,
      turn: 2,
      actorFactionId: 0,
      purposeKey: "roll.purpose.attack",
      vsFactionId: 3,
      hideMods: false,
    });
    expect(record.id).toBe(7);
    expect(record.turn).toBe(2);
    expect(record.opposed?.vsFactionId).toBe(3);
    expect(record.opposed?.won).toBe(record.result.total >= record.opposed!.result.total);
    expect(record.rerollCount).toBe(0);
  });
});

describe("beginRoll / resolveRollNow", () => {
  it("beginRoll 은 pendingRoll 을 세우고 diceResult 로 보낸다", () => {
    const state = makeFixtureState();
    const next = beginRoll(
      state,
      { mods: [stat(1.5)], dc: DC_STANDARD },
      { actorFactionId: 0, purposeKey: "roll.purpose.investigate" },
      { kind: "debug" },
    );

    expect(next.phase).toBe("diceResult");
    expect(next.pendingRoll?.record.id).toBe(state.nextRollId);
    expect(next.pendingRoll?.rerollsUsed).toBe(0);
    expect(next.pendingRoll?.record.day).toBe(state.day);
    // 확정 전에는 id 를 소모하지 않는다
    expect(next.nextRollId).toBe(state.nextRollId);
    expect(next.rollLog).toBe(state.rollLog);
    expect(next.rng.s).not.toBe(state.rng.s);
  });

  it("beginRoll → confirmRoll 이 rollLog 에 정확히 1건 남긴다", () => {
    const state = makeFixtureState();
    const rolled = beginRoll(
      state,
      { mods: [], dc: DC_STANDARD },
      { actorFactionId: 0, purposeKey: "roll.purpose.investigate" },
      { kind: "debug" },
    );
    const done = gameReducer(rolled, { type: "confirmRoll" });

    expect(done.rollLog).toHaveLength(state.rollLog.length + 1);
    expect(done.nextRollId).toBe(state.nextRollId + 1);
    expect(done.pendingRoll).toBeNull();
  });

  it("resolveRollNow 는 pendingRoll 없이 즉시 적재한다 (AI 굴림)", () => {
    const state = makeFixtureState();
    const { state: next, record } = resolveRollNow(
      state,
      { mods: [stat(4.5)], opposedMods: [stat(-1.5)] },
      { actorFactionId: 2, purposeKey: "roll.purpose.vision", vsFactionId: 0, hideMods: true },
    );

    expect(next.pendingRoll).toBeNull();
    expect(next.rollLog[next.rollLog.length - 1]).toBe(record);
    expect(next.nextRollId).toBe(state.nextRollId + 1);
    expect(record.hideMods).toBe(true);
    expect(record.opposed).toBeDefined();
  });
});

// ─────────────────────────── 재굴림 (운명점) 배선 ───────────────────────────

describe("rerollDice — 실제 재굴림 (DICE-09/10)", () => {
  it("눈이 결정적으로 다시 굴러가고 총합이 재계산된다", () => {
    const state = makeFixtureDiceState();
    const before = state.pendingRoll!.record.result;
    const next = gameReducer(state, { type: "rerollDice" });
    const after = next.pendingRoll!.record.result;

    expect(after.natural).toBeGreaterThanOrEqual(1);
    expect(after.natural).toBeLessThanOrEqual(32);
    expect(after.natural).not.toBe(before.natural);
    expect(after.total).toBe(after.natural + after.modTotal);
    expect(after.modTotal).toBe(before.modTotal); // 보정은 그대로
    expect(after.dc).toBe(before.dc);
    expect(next.rng.s).not.toBe(state.rng.s);

    // 같은 상태에서 다시 돌리면 같은 결과 (결정성)
    expect(gameReducer(state, { type: "rerollDice" }).pendingRoll!.record.result).toEqual(after);
  });

  it("record.id 는 유지되고 rerollCount 가 따라 오른다", () => {
    const state = makeFixtureDiceState();
    const id = state.pendingRoll!.record.id;
    let next = gameReducer(state, { type: "rerollDice" });
    expect(next.pendingRoll!.record.id).toBe(id);
    expect(next.pendingRoll!.record.rerollCount).toBe(1);

    next = gameReducer(next, { type: "rerollDice" });
    expect(next.pendingRoll!.record.id).toBe(id);
    expect(next.pendingRoll!.record.rerollCount).toBe(2);
    expect(next.fate.totalRerolls).toBe(state.fate.totalRerolls + 2);
  });

  it("연속 재굴림은 서로 다른 눈을 만든다", () => {
    let state = makeFixtureDiceState({ fate: { setting: 5, totalRerolls: 0 } });
    const naturals: number[] = [];
    for (let i = 0; i < 5; i++) {
      state = gameReducer(state, { type: "rerollDice" });
      naturals.push(state.pendingRoll!.record.result.natural);
    }
    expect(new Set(naturals).size).toBeGreaterThan(1);
  });

  it("fate.setting 을 넘기면 눈도 rng 도 그대로다 (동일 참조)", () => {
    let state = makeFixtureDiceState({ fate: { setting: 1, totalRerolls: 0 } });
    state = gameReducer(state, { type: "rerollDice" });
    const capped = gameReducer(state, { type: "rerollDice" });
    expect(capped).toBe(state);
  });

  it("재굴림 후 confirmRoll 은 최종 눈 1건만 적재한다", () => {
    const state = makeFixtureDiceState();
    const rerolled = gameReducer(state, { type: "rerollDice" });
    const done = gameReducer(rerolled, { type: "confirmRoll" });
    const logged = done.rollLog[done.rollLog.length - 1];

    expect(done.rollLog).toHaveLength(state.rollLog.length + 1);
    expect(logged.id).toBe(state.pendingRoll!.record.id);
    expect(logged.result).toEqual(rerolled.pendingRoll!.record.result);
    expect(logged.rerollCount).toBe(1);
  });

  it("대항 판정 재굴림은 내 눈만 다시 굴린다 (적 눈 고정)", () => {
    const base = makeFixtureState();
    const spec: RollSpec = {
      mods: [stat(1.5)],
      opposedMods: [stat(4.5)],
      advantaged: "b",
    };
    const rolled = beginRoll(
      base,
      spec,
      { actorFactionId: 0, purposeKey: "roll.purpose.evade", vsFactionId: 2 },
      { kind: "debug" },
    );
    const foeNatural = rolled.pendingRoll!.record.opposed!.result.natural;
    const myNatural = rolled.pendingRoll!.record.result.natural;

    const next = gameReducer({ ...rolled, fate: { setting: 3, totalRerolls: 0 } }, {
      type: "rerollDice",
    });
    const after = next.pendingRoll!.record;

    expect(after.opposed!.result.natural).toBe(foeNatural);
    expect(after.result.natural).not.toBe(myNatural);
    expect(after.opposed!.won).toBe(
      after.result.total > after.opposed!.result.total ||
        (after.result.total === after.opposed!.result.total && spec.advantaged === "a"),
    );
    expect(after.opposed!.vsFactionId).toBe(2);
  });

  it("원본 상태를 변형하지 않는다", () => {
    const state = makeFixtureDiceState();
    const snapshot = JSON.parse(JSON.stringify(state));
    gameReducer(state, { type: "rerollDice" });
    expect(JSON.parse(JSON.stringify(state))).toEqual(snapshot);
  });
});
