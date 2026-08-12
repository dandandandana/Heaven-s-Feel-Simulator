// OWNED BY T1 (core foundation)
// 시드 기반 결정적 RNG (mulberry32). core 안의 모든 무작위성은 반드시 여기를 통과한다.
// (전역 비결정 난수는 purity.test.ts가 금지한다 — 그래서 이 파일도 시드만 쓴다)
//
// 리듀서 사용 패턴:
//   const rng = makeRng(state.rng);
//   const roll = rng.int(32) + 1;
//   return { ...state, rng: rng.state() };   // ← 반드시 되돌려 써야 결정성이 유지된다

/** 직렬화 가능한 RNG 상태 (uint32 하나). GameState에 그대로 저장된다. */
export interface RngState {
  s: number;
}

export interface Rng {
  /** [0, 1) 부동소수 */
  next(): number;
  /** [0, maxExclusive) 정수. maxExclusive <= 0 이면 0 */
  int(maxExclusive: number): number;
  /** 배열에서 균등 추출. 빈 배열이면 throw */
  pick<T>(arr: readonly T[]): T;
  /** 현재까지 진행된 상태 스냅샷 (호출 시점 복사본) */
  state(): RngState;
}

/**
 * 주어진 상태의 **복사본**을 전진시키는 RNG를 만든다.
 * 인자로 넘긴 RngState 객체는 변형되지 않는다 (불변 상태 유지).
 */
export function makeRng(state: RngState): Rng {
  let s = state.s >>> 0;

  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  const int = (maxExclusive: number): number => {
    if (!Number.isFinite(maxExclusive) || maxExclusive <= 0) return 0;
    const v = Math.floor(next() * maxExclusive);
    // 부동소수 경계 방어
    return v >= maxExclusive ? Math.floor(maxExclusive) - 1 : v;
  };

  // 구조분해(const { int } = rng)해도 동작하도록 this 미사용
  return {
    next,
    int,
    pick<T>(arr: readonly T[]): T {
      if (arr.length === 0) throw new Error("rng.pick: empty array");
      return arr[int(arr.length)];
    },
    state: (): RngState => ({ s: s >>> 0 }),
  };
}

/** 문자열 시드 → RngState (FNV-1a 32bit). 같은 문자열은 항상 같은 상태. */
export function seedFromString(seed: string): RngState {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  h >>>= 0;
  // 0은 mulberry32에서도 유효하지만, 시드 0/빈 문자열을 구분 가능하게 유지
  return { s: h === 0 ? 0x9e3779b9 : h };
}
