// OWNED BY T5 (INFO) — 정보전 태스크만 이 파일을 수정한다.
// 스펙 §8 INFO-01~INFO-10. 구 engine/fog.ts(4단계 안개) 대체.
//
// 여기 있는 함수는 전부 순수 함수 — IntelMatrix/IntelState를 불변 갱신한다.
// 판정(문헌조사 등)이 필요한 호출부는 T2의 dice.ts(beginRoll/resolveRollNow)를 직접 써야 한다.
// 이 파일은 그 결과(단서 axis 하나)를 반영하는 addClue() 만 제공한다.

import type { NodeId } from "../base";
import type { RollModifier } from "../diceTypes";
import {
  AI_INFO_CAP,
  CLUE_AXES,
  INFO_BONUS_CAP,
  INFO_BONUS_PER_CLUE,
  NP_EVADE_PENALTY_UNKNOWN,
  TRUE_NAME_BONUS,
} from "../../data/config/info";
import type { ClueAxis, FogLevelView, IntelMatrix, IntelState } from "../intelTypes";

// ─────────────────────────────── 내부 헬퍼 ───────────────────────────────

function emptyIntel(targetFactionId: number): IntelState {
  return {
    targetFactionId,
    clues: [],
    trueNameKnown: false,
    lastKnownNode: null,
    lastKnownDay: null,
  };
}

/** matrix[observerId][targetId] 조회. 초기화되지 않은 쌍이면 빈 IntelState를 만들어 돌려준다 (matrix는 건드리지 않음). */
export function getIntel(matrix: IntelMatrix, observerId: number, targetId: number): IntelState {
  return matrix[observerId]?.[targetId] ?? emptyIntel(targetId);
}

function setIntel(
  matrix: IntelMatrix,
  observerId: number,
  targetId: number,
  intel: IntelState,
): IntelMatrix {
  return {
    ...matrix,
    [observerId]: {
      ...matrix[observerId],
      [targetId]: intel,
    },
  };
}

// ─────────────────────────────── 초기화 ───────────────────────────────

/** 전 진영이 서로를 추적하는 빈 정보 행렬을 만든다 (자기 자신은 제외). */
export function initIntelMatrix(factionIds: number[]): IntelMatrix {
  const matrix: IntelMatrix = {};
  for (const observerId of factionIds) {
    const row: Record<number, IntelState> = {};
    for (const targetId of factionIds) {
      if (targetId === observerId) continue;
      row[targetId] = emptyIntel(targetId);
    }
    matrix[observerId] = row;
  }
  return matrix;
}

// ─────────────────────────────── 단서 획득 (INFO-01/05) ───────────────────────────────

export interface AddClueResult {
  matrix: IntelMatrix;
  /** 이미 갖고 있던 단서라 아무 변화도 없었으면 false */
  gained: boolean;
  /** 이번 addClue 호출로 4축이 완성되어 진명이 자동 특정됐으면 true */
  trueNameUnlocked: boolean;
}

/**
 * 단서 1개를 관측자→대상 정보에 추가한다. 불변, 중복 제거.
 * 4축(CLUE_AXES)이 전부 모이면 trueNameKnown을 자동으로 true로 승격한다 (INFO-05).
 */
export function addClue(
  matrix: IntelMatrix,
  observerId: number,
  targetId: number,
  axis: ClueAxis,
): AddClueResult {
  const existing = getIntel(matrix, observerId, targetId);
  if (existing.clues.includes(axis)) {
    return { matrix, gained: false, trueNameUnlocked: false };
  }

  const clues = [...existing.clues, axis];
  const trueNameUnlocked =
    !existing.trueNameKnown && CLUE_AXES.every((requiredAxis) => clues.includes(requiredAxis));

  const updated: IntelState = {
    ...existing,
    clues,
    trueNameKnown: existing.trueNameKnown || trueNameUnlocked,
  };

  return {
    matrix: setIntel(matrix, observerId, targetId, updated),
    gained: true,
    trueNameUnlocked,
  };
}

// ─────────────────────────────── 진명 직접 공개 ───────────────────────────────

/** 진명을 직접 확정한다 (예: 자백, 특수 이벤트). 이미 알고 있으면 no-op. */
export function grantTrueName(matrix: IntelMatrix, observerId: number, targetId: number): IntelMatrix {
  const existing = getIntel(matrix, observerId, targetId);
  if (existing.trueNameKnown) return matrix;
  return setIntel(matrix, observerId, targetId, { ...existing, trueNameKnown: true });
}

/**
 * NP 개방 시 전 진영에 진명 공개 (스펙 §7.4 MANA-01: "개방 시 전 진영에 진명 공개").
 * matrix에 기록된 모든 관측자(target 자신 제외)에게 grantTrueName을 적용한다.
 */
export function grantTrueNameToAll(matrix: IntelMatrix, targetId: number): IntelMatrix {
  let updated = matrix;
  for (const key of Object.keys(matrix)) {
    const observerId = Number(key);
    if (observerId === targetId) continue;
    updated = grantTrueName(updated, observerId, targetId);
  }
  return updated;
}

// ─────────────────────────────── 판정 보정 (INFO-02~06) ───────────────────────────────

/**
 * 정보 보정 원값 = 단서당 +1 + (진명 +2), 상한 INFO_BONUS_CAP(+6) (INFO-02~04).
 * 이 값은 아직 플레이어/AI 구분 전 — effectiveInfoBonus()가 AI 상한을 적용한다.
 */
export function infoBonus(intel: IntelState): number {
  const raw = intel.clues.length * INFO_BONUS_PER_CLUE + (intel.trueNameKnown ? TRUE_NAME_BONUS : 0);
  return Math.min(raw, INFO_BONUS_CAP);
}

/**
 * INFO-06 주인공 보정: 플레이어는 infoBonus 그대로, AI는 AI_INFO_CAP(+2)으로 추가 클램프.
 */
export function effectiveInfoBonus(intel: IntelState, observerIsPlayer: boolean): number {
  const bonus = infoBonus(intel);
  return observerIsPlayer ? bonus : Math.min(bonus, AI_INFO_CAP);
}

/** DICE 판정에 바로 꽂는 RollModifier. kind:"info" — DICE-07 스킬 캡 대상이 아니다. */
export function infoRollModifier(intel: IntelState, observerIsPlayer: boolean): RollModifier {
  return { key: "mod.info", kind: "info", value: effectiveInfoBonus(intel, observerIsPlayer) };
}

// ─────────────────────────────── 위치 갱신 ───────────────────────────────

export function updateLastKnown(
  matrix: IntelMatrix,
  observerId: number,
  targetId: number,
  node: NodeId,
  day: number,
): IntelMatrix {
  const existing = getIntel(matrix, observerId, targetId);
  return setIntel(matrix, observerId, targetId, {
    ...existing,
    lastKnownNode: node,
    lastKnownDay: day,
  });
}

// ─────────────────────────────── 안개 사다리 파생 뷰 (UI 호환) ───────────────────────────────

/**
 * 구 engine/fog.ts 4단계(unknown→classRevealed→statsRevealed→fullyRevealed) 파생 매핑.
 * 단조 증가 사다리: 진명 > 단서 2개 이상 > (단서 1개 이상 또는 클래스 인지) > 아무것도 없음.
 * knowsClass는 이 시스템 밖(조우/시야 등)에서 별도로 추적되는 값을 그대로 받는다.
 */
export function fogLevelView(intel: IntelState, knowsClass: boolean): FogLevelView {
  if (intel.trueNameKnown) return "fullyRevealed";
  if (intel.clues.length >= 2) return "statsRevealed";
  if (knowsClass || intel.clues.length >= 1) return "classRevealed";
  return "unknown";
}

// ─────────────────────────────── 단서 획득 경로 헬퍼 ───────────────────────────────

/** preferred 순서대로 아직 갖지 않은 첫 축을 돌려준다. 전부 갖고 있으면 null. */
export function nextMissingAxis(intel: IntelState, preferred: readonly ClueAxis[]): ClueAxis | null {
  for (const axis of preferred) {
    if (!intel.clues.includes(axis)) return axis;
  }
  return null;
}

/** 관측 스탠스(딜 포기, 단서 채굴) / 조우 전투 진입 자동 획득 → 무장, 없으면 특성(대성공 탐지 몫). */
export function clueFromObserveStance(intel: IntelState): ClueAxis | null {
  return nextMissingAxis(intel, ["weapon", "trait"]);
}

/** 문헌조사 — 마스터 낮 행동 → 시대·지역. */
export function clueFromResearch(): ClueAxis {
  return "origin";
}

/** 근거리 발견/목격 → 성별. */
export function clueFromSighting(): ClueAxis {
  return "gender";
}

// ─────────────────────────────── INFO-10 정보 부족 페널티 ───────────────────────────────

/**
 * INTEGRATION(orchestrator): 전투(T6/T7)의 NP 대응창 로직이 소비해야 한다.
 * 진명 미특정 상태에서는 방어·맞보구 선택지가 잠긴다 (INFO-10).
 */
export function canGuardNp(intel: IntelState): boolean {
  return intel.trueNameKnown;
}

/**
 * INTEGRATION(orchestrator): 전투(T6/T7)의 회피 판정 mods에 이 값을 situation/info 보정으로
 * 합산해야 한다. 진명을 모르면 회피 판정에 −4 (INFO-10 "판정 보정 0"의 실제 구현부).
 */
export function npEvadePenalty(intel: IntelState): number {
  return intel.trueNameKnown ? 0 : NP_EVADE_PENALTY_UNKNOWN;
}
