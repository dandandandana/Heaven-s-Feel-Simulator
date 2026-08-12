// OWNED BY T5 (INFO) — 정보전 태스크만 이 파일을 수정한다.
// 구 engine/fog.ts(4단계 안개) 대체 자리. 단서 4축(무장/시대·지역/성별/특성) + 진명.
// 실제 로직은 src/core/systems/intel.ts, src/core/systems/winrateEstimate.ts.

import type { NodeId } from "./base";

/**
 * 단서 4축 (INFO-01). 클래스는 초기 무료 획득이라 카운트에서 제외된다.
 */
export type ClueAxis = "weapon" | "origin" | "gender" | "trait";

/**
 * 관측자(observer) 진영이 대상(target) 진영에 대해 가진 정보 1건.
 */
export interface IntelState {
  targetFactionId: number;
  clues: ClueAxis[];
  trueNameKnown: boolean;
  lastKnownNode: NodeId | null;
  lastKnownDay: number | null;
}

/**
 * GameState.intel 의 실체. 진영 × 진영 정보 행렬.
 * `matrix[observerFactionId][targetFactionId]` = observer가 target에 대해 아는 것.
 */
export type IntelMatrix = Record<number, Record<number, IntelState>>;

/** 문헌조사 — 마스터 낮 행동 (MAP-11 AP 1). 시대·지역(origin) 단서 획득 시도. */
export type IntelAction = { type: "researchAction"; factionId: number };

/**
 * pendingRoll 재개 컨텍스트의 INFO 몫.
 * reducer/resume.ts 의 `case "researchRoll":` 배선은 통합 태스크(T10) 몫이다.
 * INTEGRATION(orchestrator): reducer/resume.ts 에 다음 1줄을 추가할 것 —
 *   case "researchRoll": return continueResearch(state, record, resume);
 */
export type IntelResume = { kind: "researchRoll"; factionId: number; targetId: number };

/**
 * 구 engine/fog.ts 4단계 안개 사다리의 파생 표시 뷰 (UI 호환용).
 * 실체가 아니라 IntelState + knowsClass 로부터 매 렌더 시 계산되는 순수 파생값이다.
 */
export type FogLevelView = "unknown" | "classRevealed" | "statsRevealed" | "fullyRevealed";
