// OWNED BY T2 (DICE 엔진) — 스펙 §6 DICE-01 ~ DICE-13.
//
// **d32 는 오직 이 파일에서만 굴린다.** 도메인(T3~T8)은 여기 노출된 API만 쓴다:
//
//   판정이 필요한데 플레이어라면 → beginRoll()  (pendingRoll + phase "diceResult")
//   AI/즉시 해석이면            → resolveRollNow()  (rollLog 즉시 적재)
//   재굴림(운명점)             → rerollRecord()   (reducer/index.ts 가 호출)
//
// 두 경로 모두 rollFromSpec() → check()/opposed() 로 수렴하므로 캡(DICE-07)을
// 우회할 방법이 없다. 이것이 "0% 구조적 금지"를 코드로 강제하는 지점이다.

import {
  DC_STANDARD,
  DIE,
  LUCK_SAVE_DC,
  LUCK_SAVE_SITUATION,
  OVERWHELM_MARGIN,
  SKILL_MOD_CAP,
  SKILL_MOD_SUM_CAP,
  STAT_BONUS_CENTER,
  STAT_BONUS_SCALE,
  TOTAL_GAP_CAP,
} from "../data/config/dice";
import type {
  OpposedResult,
  RollModifier,
  RollOutcome,
  RollRecord,
  RollResult,
} from "./diceTypes";
import type { Rng } from "./rng";
import { makeRng } from "./rng";
import type { GameState, PendingRoll, ResumeContext, RollSpec } from "./state";
import { appendRollRecord } from "./state";

// ─────────────────────────────── 수치 유틸 ───────────────────────────────

/**
 * 보정치는 0.5 배수(스탯) 와 비례 축소(합계 캡) 가 섞여 부동소수 찌꺼기가 생긴다.
 * 표시·비교·직렬화 모두에서 안정적이도록 4자리에서 끊는다.
 */
function round(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

/** 보정 배열의 합 */
export function sumMods(mods: readonly RollModifier[]): number {
  let total = 0;
  for (const mod of mods) total += mod.value;
  return round(total);
}

/**
 * DICE-02: 스탯보정 = (스탯 점수 − 5.5) × 3.
 * 점수는 data/types.ts 의 statRankToScore() 가 주는 값(E=3 ~ EX=8, ± 는 ±0.5)을 그대로 쓴다.
 */
export function statBonus(score: number): number {
  return round((score - STAT_BONUS_CENTER) * STAT_BONUS_SCALE);
}

// ─────────────────────────── 캡 (DICE-07) ───────────────────────────

export interface CapModsResult {
  mods: RollModifier[];
  skillCapApplied: boolean;
}

/**
 * DICE-07 스킬 보정 캡. 두 단계 모두 kind === "skill" 에만 적용된다.
 *   ① 개별 클램프  ±SKILL_MOD_CAP(6)
 *   ② 합계 클램프  |Σ| > SKILL_MOD_SUM_CAP(9) 이면 **비례 축소** (순서 무관)
 * 다른 kind(stat/info/situation/status/stance/fate)는 손대지 않는다.
 */
export function capMods(mods: readonly RollModifier[]): CapModsResult {
  let applied = false;

  const clamped = mods.map((mod) => {
    if (mod.kind !== "skill") return mod;
    const value = Math.max(-SKILL_MOD_CAP, Math.min(SKILL_MOD_CAP, mod.value));
    if (value === mod.value) return mod;
    applied = true;
    return { ...mod, value };
  });

  let skillSum = 0;
  for (const mod of clamped) if (mod.kind === "skill") skillSum += mod.value;
  skillSum = round(skillSum);

  if (Math.abs(skillSum) <= SKILL_MOD_SUM_CAP) {
    return { mods: clamped, skillCapApplied: applied };
  }

  const scale = SKILL_MOD_SUM_CAP / Math.abs(skillSum);
  return {
    mods: clamped.map((mod) =>
      mod.kind === "skill" ? { ...mod, value: round(mod.value * scale) } : mod,
    ),
    skillCapApplied: true,
  };
}

/** 격차 캡으로 깎인 몫을 보정 목록에 남긴다 (mods 합 === modTotal 불변식 유지) */
function gapCapMod(value: number): RollModifier {
  return { key: "mod.cap.totalGap", kind: "situation", value };
}

// ─────────────────────────── 단일 판정 (DICE-01/03/04) ───────────────────────────

/** DICE-04: 자연 32/1 은 DC 비교를 **덮어쓴다**. */
function outcomeVsDc(natural: number, total: number, dc: number): RollOutcome {
  if (natural === DIE) return "critSuccess";
  if (natural === 1) return "critFailure";
  return total >= dc ? "success" : "failure";
}

export interface CheckSpec {
  mods: readonly RollModifier[];
  dc: number;
}

/** 이미 굴려진 눈으로 단일 판정을 해석한다 (테스트·재현용) */
export function resolveCheck(
  natural: number,
  mods: readonly RollModifier[],
  dc: number,
): RollResult {
  const capped = capMods(mods);
  const modTotal = sumMods(capped.mods);
  const total = round(natural + modTotal);
  return {
    natural,
    mods: capped.mods,
    modTotal,
    total,
    dc,
    outcome: outcomeVsDc(natural, total, dc),
    margin: round(total - dc),
    capsApplied: { skillCap: capped.skillCapApplied, gapCap: false },
  };
}

/** d32 + 보정 vs DC */
export function check(rng: Rng, spec: CheckSpec): RollResult {
  return resolveCheck(rng.int(DIE) + 1, spec.mods, spec.dc);
}

// ─────────────────────────── 대항 판정 (DICE-05/07) ───────────────────────────

function outcomeVsFoe(natural: number, won: boolean): RollOutcome {
  if (natural === DIE) return "critSuccess";
  if (natural === 1) return "critFailure";
  return won ? "success" : "failure";
}

/**
 * 이미 굴려진 두 눈으로 대항 판정을 해석한다.
 * 재굴림(한쪽 눈만 다시 굴림)이 이 함수를 재사용하므로 굴림과 해석을 분리해 둔다.
 */
export function resolveOpposed(
  naturalA: number,
  aMods: readonly RollModifier[],
  naturalB: number,
  bMods: readonly RollModifier[],
  advantaged: "a" | "b",
): OpposedResult {
  const capA = capMods(aMods);
  const capB = capMods(bMods);

  let modsA = capA.mods;
  let modsB = capB.mods;
  let modTotalA = sumMods(modsA);
  let modTotalB = sumMods(modsB);
  let gapCapA = false;
  let gapCapB = false;

  // DICE-07: 어떤 조합에서도 보정 총합 격차는 24를 넘지 않는다.
  const gap = round(modTotalA - modTotalB);
  if (Math.abs(gap) > TOTAL_GAP_CAP) {
    const excess = round(Math.abs(gap) - TOTAL_GAP_CAP);
    if (gap > 0) {
      modsA = [...modsA, gapCapMod(-excess)];
      modTotalA = round(modTotalA - excess);
      gapCapA = true;
    } else {
      modsB = [...modsB, gapCapMod(-excess)];
      modTotalB = round(modTotalB - excess);
      gapCapB = true;
    }
  }

  const totalA = round(naturalA + modTotalA);
  const totalB = round(naturalB + modTotalB);

  // 동점은 우세측 승. 자연 32/1 은 승패를 뒤집지 않는다 (연출 신호일 뿐).
  const winner: "a" | "b" = totalA > totalB ? "a" : totalB > totalA ? "b" : advantaged;
  const margin = round(Math.abs(totalA - totalB));
  const signed = (won: boolean): number => (margin === 0 || won ? margin : -margin);

  const a: RollResult = {
    natural: naturalA,
    mods: modsA,
    modTotal: modTotalA,
    total: totalA,
    outcome: outcomeVsFoe(naturalA, winner === "a"),
    margin: signed(winner === "a"),
    capsApplied: { skillCap: capA.skillCapApplied, gapCap: gapCapA },
  };
  const b: RollResult = {
    natural: naturalB,
    mods: modsB,
    modTotal: modTotalB,
    total: totalB,
    outcome: outcomeVsFoe(naturalB, winner === "b"),
    margin: signed(winner === "b"),
    capsApplied: { skillCap: capB.skillCapApplied, gapCap: gapCapB },
  };

  return { a, b, winner, margin, overwhelming: margin >= OVERWHELM_MARGIN };
}

/** 양측이 d32를 굴려 [눈 + 보정] 을 비교한다. a = 행위측, b = 상대측. */
export function opposed(
  rng: Rng,
  aMods: readonly RollModifier[],
  bMods: readonly RollModifier[],
  advantaged: "a" | "b",
): OpposedResult {
  const naturalA = rng.int(DIE) + 1;
  const naturalB = rng.int(DIE) + 1;
  return resolveOpposed(naturalA, aMods, naturalB, bMods, advantaged);
}

// ─────────────────────────── 행운 세이브 (DICE-13) ───────────────────────────

/**
 * DICE-13 범용 행운 판정: d32 + 행운 스탯보정 + 상황 −5 vs DC 22.
 * 치명·즉사급 피해 시 자동 발동한다. (전투 배선은 T7)
 */
export function luckCheck(
  rng: Rng,
  luckScore: number,
  extraMods: readonly RollModifier[] = [],
): RollResult {
  const mods: RollModifier[] = [
    { key: "mod.stat.luck", kind: "stat", value: statBonus(luckScore) },
    { key: "mod.situation.luckSave", kind: "situation", value: LUCK_SAVE_SITUATION },
    ...extraMods,
  ];
  return check(rng, { mods, dc: LUCK_SAVE_DC });
}

// ─────────────────────────── RollSpec 실행 경로 ───────────────────────────

/**
 * RollSpec 한 벌을 굴린다. 최초 굴림과 재굴림이 같은 경로를 타게 하는 단일 진입점.
 * `spec.opposedMods` 유무로 단일/대항이 갈린다.
 * 우세측 미지정 시 기본값 "b" — 행위측(a)이 동점으로 이득을 보지 않는다.
 */
export type SpecRoll =
  | { kind: "check"; result: RollResult }
  | { kind: "opposed"; result: OpposedResult };

export function rollFromSpec(rng: Rng, spec: RollSpec): SpecRoll {
  if (spec.opposedMods) {
    return {
      kind: "opposed",
      result: opposed(rng, spec.mods, spec.opposedMods, spec.advantaged ?? "b"),
    };
  }
  return {
    kind: "check",
    result: check(rng, { mods: spec.mods, dc: spec.dc ?? DC_STANDARD }),
  };
}

// ─────────────────────────── RollRecord 조립 ───────────────────────────

/** RollRecord 중 굴림 결과를 제외한 메타데이터. id/day 는 GameState에서 채운다. */
export interface RollMeta {
  /** 미지정 시 state.day */
  day?: number;
  /** 전투 중이면 턴 번호 */
  turn?: number;
  actorFactionId: number;
  purposeKey: string;
  /** 대항 판정 상대 진영 */
  vsFactionId?: number;
  /** DICE-06: 적 굴림은 눈만 공개 */
  hideMods?: boolean;
}

/** 굴림 + 기록 조립. id/day 는 호출자가 확정해 넘긴다. */
export function makeRollRecord(
  rng: Rng,
  spec: RollSpec,
  meta: RollMeta & { id: number; day: number },
): RollRecord {
  const rolled = rollFromSpec(rng, spec);

  const record: RollRecord = {
    id: meta.id,
    day: meta.day,
    actorFactionId: meta.actorFactionId,
    purposeKey: meta.purposeKey,
    result: rolled.kind === "check" ? rolled.result : rolled.result.a,
    rerollCount: 0,
  };
  if (meta.turn !== undefined) record.turn = meta.turn;
  if (meta.hideMods !== undefined) record.hideMods = meta.hideMods;
  if (rolled.kind === "opposed") {
    record.opposed = {
      vsFactionId: meta.vsFactionId ?? -1,
      result: rolled.result.b,
      won: rolled.result.winner === "a",
    };
  }
  return record;
}

/**
 * 운명점 재굴림 (DICE-09/10). **행위측 눈만 다시 굴린다** — 상대 눈은 고정.
 * 내 주사위를 다시 굴리는 것이지 적 주사위를 다시 굴리는 게 아니다.
 * id 는 유지하고 결과만 교체한다.
 */
export function rerollRecord(
  rng: Rng,
  record: RollRecord,
  spec: RollSpec,
  rerollCount: number,
): RollRecord {
  if (spec.opposedMods && record.opposed) {
    const naturalA = rng.int(DIE) + 1;
    const rolled = resolveOpposed(
      naturalA,
      spec.mods,
      record.opposed.result.natural,
      spec.opposedMods,
      spec.advantaged ?? "b",
    );
    return {
      ...record,
      result: rolled.a,
      opposed: { ...record.opposed, result: rolled.b, won: rolled.winner === "a" },
      rerollCount,
    };
  }

  return {
    ...record,
    result: check(rng, { mods: spec.mods, dc: spec.dc ?? DC_STANDARD }),
    rerollCount,
  };
}

// ─────────────────────────── GameState 진입점 ───────────────────────────

/**
 * 플레이어 판정: pendingRoll 을 세우고 phase 를 "diceResult" 로 바꾼다.
 * UI 가 「확정」/「재굴림 (n/N)」을 노출하고, confirmRoll 이 resume 컨텍스트로 이어간다.
 *
 * id 는 state.nextRollId 를 **선점만** 한다. 실제 증가는 확정 시
 * appendRollRecord() 가 담당한다 (미확정 굴림이 id를 소모하지 않도록).
 */
export function beginRoll(
  state: GameState,
  spec: RollSpec,
  meta: RollMeta,
  resume: ResumeContext,
): GameState {
  const rng = makeRng(state.rng);
  const record = makeRollRecord(rng, spec, {
    ...meta,
    id: state.nextRollId,
    day: meta.day ?? state.day,
  });

  const pendingRoll: PendingRoll = { record, rerollsUsed: 0, resume, spec };
  return { ...state, rng: rng.state(), phase: "diceResult", pendingRoll };
}

/**
 * AI·즉시 해석 판정 (DICE-06 인라인). pendingRoll 을 거치지 않고 바로 rollLog 에 적재한다.
 * 반환된 record 로 호출자가 곧바로 결과를 소비하면 된다.
 */
export function resolveRollNow(
  state: GameState,
  spec: RollSpec,
  meta: RollMeta,
): { state: GameState; record: RollRecord } {
  const rng = makeRng(state.rng);
  const record = makeRollRecord(rng, spec, {
    ...meta,
    id: state.nextRollId,
    day: meta.day ?? state.day,
  });

  const withRng: GameState = { ...state, rng: rng.state() };
  return { state: { ...withRng, ...appendRollRecord(withRng, record) }, record };
}
