// OWNED BY T1 — 시드 RNG 결정성 테스트.
import { describe, it, expect } from "vitest";
import { makeRng, seedFromString } from "./rng";

describe("rng", () => {
  it("같은 시드는 1000개 시퀀스가 완전히 동일하다", () => {
    const a = makeRng(seedFromString("holy-grail"));
    const b = makeRng(seedFromString("holy-grail"));
    const seqA: number[] = [];
    const seqB: number[] = [];
    for (let i = 0; i < 1000; i++) {
      seqA.push(a.next());
      seqB.push(b.next());
    }
    expect(seqA).toEqual(seqB);
  });

  it("다른 시드는 다른 시퀀스를 만든다", () => {
    const a = makeRng(seedFromString("seed-a"));
    const b = makeRng(seedFromString("seed-b"));
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it("state() 왕복은 동일 지점에서 이어진다", () => {
    const rng = makeRng(seedFromString("resume-me"));
    for (let i = 0; i < 37; i++) rng.next();
    const snapshot = rng.state();

    const rest = Array.from({ length: 20 }, () => rng.next());
    const resumed = makeRng(snapshot);
    const restAgain = Array.from({ length: 20 }, () => resumed.next());
    expect(restAgain).toEqual(rest);
  });

  it("makeRng는 인자로 받은 RngState 객체를 변형하지 않는다", () => {
    const state = seedFromString("immutable");
    const before = state.s;
    const rng = makeRng(state);
    rng.next();
    rng.next();
    expect(state.s).toBe(before);
    expect(rng.state().s).not.toBe(before);
  });

  it("next()는 [0,1) 범위", () => {
    const rng = makeRng(seedFromString("range"));
    for (let i = 0; i < 5000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("int()는 [0,max) 범위이며 d32 전 구간을 커버한다", () => {
    const rng = makeRng(seedFromString("d32"));
    const seen = new Set<number>();
    for (let i = 0; i < 20000; i++) {
      const v = rng.int(32);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(32);
      seen.add(v);
    }
    expect(seen.size).toBe(32);
  });

  it("int()의 비정상 인자는 0", () => {
    const rng = makeRng(seedFromString("edge"));
    expect(rng.int(0)).toBe(0);
    expect(rng.int(-5)).toBe(0);
    expect(rng.int(Number.NaN)).toBe(0);
  });

  it("pick()은 원소를 반환하고 빈 배열은 throw", () => {
    const rng = makeRng(seedFromString("pick"));
    const arr = ["a", "b", "c"] as const;
    for (let i = 0; i < 100; i++) expect(arr).toContain(rng.pick(arr));
    expect(() => rng.pick([])).toThrow();
  });

  it("seedFromString은 결정적이고 0을 만들지 않는다", () => {
    expect(seedFromString("x")).toEqual(seedFromString("x"));
    expect(seedFromString("").s).not.toBe(0);
    expect(seedFromString("x").s).not.toBe(seedFromString("y").s);
  });
});
