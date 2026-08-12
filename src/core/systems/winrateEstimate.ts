// OWNED BY T5 (INFO) — 정보전 태스크만 이 파일을 수정한다.
// 스펙 §8 INFO-08/09. 기존 6스탯 합산 Elo 승률식(src/data/types.ts, 재사용·재구현 금지)에
// 정보 보정을 입력 파라미터로 얹는다. 전투 1회당 연산 1회 — 몬테카를로 없음 (INFO-08).

import type { Servant } from "../../data/types";
import { calcWinRate, getServantTotalScore } from "../../data/types";
import {
  INTERVAL_BY_CLUES,
  WINRATE_DISPLAY_MAX,
  WINRATE_DISPLAY_MIN,
  WINRATE_INFO_WEIGHT,
} from "../../data/config/info";
import type { IntelState } from "../intelTypes";

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

/**
 * 정보 보정을 반영한 예상 승률 (0~1).
 * base = 기존 Elo 식(getServantTotalScore + calcWinRate, 6스탯 합산 기반) 그대로.
 * infoBonus 1점당 WINRATE_INFO_WEIGHT(기본 3pp)만큼 내 승률 쪽으로 이동시키고 [0,1]로 클램프한다.
 * myScorePenalty/enemyScorePenalty는 마력공급 버프·상태이상 등으로 실효 스탯 총점이 바뀔 때 쓰는 훅
 * (양수 = 총점에서 차감).
 */
export function estimateWinRate(
  myServant: Servant,
  enemyServant: Servant,
  infoBonus: number,
  myScorePenalty = 0,
  enemyScorePenalty = 0,
): number {
  const myScore = getServantTotalScore(myServant) - myScorePenalty;
  const enemyScore = getServantTotalScore(enemyServant) - enemyScorePenalty;
  const base = calcWinRate(myScore, enemyScore);
  return clamp01(base + infoBonus * WINRATE_INFO_WEIGHT);
}

export type WinRateDisplay =
  | { kind: "unknown" }
  | { kind: "range"; lo: number; hi: number }
  | { kind: "exact"; value: number };

/**
 * 표시용 승률 (INFO-09 구간 표시).
 *   진명 특정          → 정확값
 *   단서 0개           → "???"
 *   단서 1개           → ±27pp
 *   단서 2~3개         → ±7pp
 * est(0~1)를 정수 percent로 반올림한 뒤 구간을 [WINRATE_DISPLAY_MIN, WINRATE_DISPLAY_MAX]로 클램프한다.
 */
export function displayWinRate(est: number, intel: IntelState): WinRateDisplay {
  const pct = Math.round(clamp01(est) * 100);

  if (intel.trueNameKnown) {
    return { kind: "exact", value: pct };
  }

  const clueCount = Math.min(intel.clues.length, 3);
  const halfWidth = INTERVAL_BY_CLUES[clueCount] ?? null;
  if (halfWidth === null) {
    return { kind: "unknown" };
  }

  return {
    kind: "range",
    lo: Math.max(WINRATE_DISPLAY_MIN, pct - halfWidth),
    hi: Math.min(WINRATE_DISPLAY_MAX, pct + halfWidth),
  };
}
