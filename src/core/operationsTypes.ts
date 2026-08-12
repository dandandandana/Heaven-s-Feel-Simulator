// OWNED BY T10 (통합 — 운영 루프) — 낮/밤 매크로 루프의 타입 + 런타임 상태 + 액션.
// 로직은 src/core/reducer/{operations,encounter,aiTurn,endgame}.ts.
//
// 스펙 §3(매크로 루프) / §7.7 CBT-23(조우 초기 거리) / §9.4 MAP-08~10(분리 운용·참수).

import type { NodeId, Segment } from "./base";
import type { Distance } from "./combatTypes";
import type { Intent } from "./factionTypes";

// ─────────────────────────────── 조우 (MAP-06 → CBT-23) ───────────────────────────────

/**
 * 발견의 방향. 시야 판정(systems/vision.runVisionPhase)의 EncounterSeed 를
 * **플레이어 시점**으로 정규화한 것이다.
 *   mutual        서로 발견 → 거리 2 중립
 *   playerDetects 나만 발견 → 내가 초기 거리를 고른다 (정보의 보상)
 *   enemyDetects  상대만 발견 → 상대가 유리한 거리를 고른다 (거부 불가)
 */
export type EncounterKind = "mutual" | "playerDetects" | "enemyDetects";

export interface PendingEncounter {
  enemyFactionId: number;
  kind: EncounterKind;
  node: NodeId;
  /** CBT-23: 초기 거리를 고르는 측 (양측이 서로 모르면 null = 중립 2) */
  chooser: "player" | "enemy" | null;
  /** chooser === "enemy" 일 때 적이 고른 간합 (적 클래스 최적 간합의 중앙) */
  enemyDistance: Distance;
  /** 회피(거절)가 가능한가. 일방적으로 발견당했고 상대가 사냥 중이면 false */
  canDecline: boolean;
  /** 참수 대응(영주 소환)으로 성립한 조우인가 (연출·회고록 표시용) */
  fromBehead?: boolean;
}

// ─────────────────────────────── 런타임 ───────────────────────────────

/**
 * GameState.ops 의 실체 — **밤 해석 파이프라인이 왕복하는 상태**.
 * 전부 JSON 안전한 값만 담는다 (세이브/로드 도중 조우 큐가 살아남아야 한다).
 */
export interface OperationsRuntimeState {
  /** 플레이어 결정을 기다리는 조우 큐 */
  pendingEncounters: PendingEncounter[];
  /** 지금 전투 중인 조우 (combatEnd 후 큐 재개용) */
  activeEncounter: PendingEncounter | null;
  /** MAP-09 참수 위기 — 플레이어 마스터 노드에 도달한 적 진영 id */
  beheadThreat: number | null;
  /** 배신 프롬프트 대기 중 */
  betrayalPending: boolean;
  /** 이 밤에 이미 전투를 치른 진영 (1진영 1전투) */
  foughtTonight: number[];
  /** 매복 설치 (MAP-11) — 통과자 강제 조우 */
  ambushes: { factionId: number; node: NodeId }[];
  /** 진지 설치 (CBT-13) — 맵 잔류 */
  territories: { factionId: number; node: NodeId }[];
  /** 공방 강화 누적 (마스터 전용, 참수 저항) */
  workshopLevel: Record<number, number>;
  /** 이번 밤에 벌어진 사건 수 — 0 이면 「고요한 밤」 */
  nightEvents: number;
  /** 종결 결과 (null = 진행 중) */
  outcome: "victory" | "defeat" | null;
}

export function emptyOperationsRuntime(): OperationsRuntimeState {
  return {
    pendingEncounters: [],
    activeEncounter: null,
    beheadThreat: null,
    betrayalPending: false,
    foughtTonight: [],
    ambushes: [],
    territories: [],
    workshopLevel: {},
    nightEvents: 0,
    outcome: null,
  };
}

// ─────────────────────────────── 액션 ───────────────────────────────

/**
 * 운영 루프 액션. reducer/index.ts 의 GameAction 에 합성된다.
 *
 *   endSegment  = "이 화면 다 봤다, 매크로 루프를 한 칸 굴려라"
 *                 낮 → 밤 / 밤 → 해석 파이프라인 / nightEnd → 다음 날
 */
export type OperationsAction =
  | { type: "setIntent"; intent: Intent }
  | { type: "research"; targetFactionId: number }
  | { type: "workshopFortify" }
  | { type: "ambush" }
  | { type: "buildTerritory" }
  | { type: "endSegment" }
  | { type: "acceptEncounter"; seedIndex: number; initialDistance?: Distance }
  | { type: "declineEncounter"; seedIndex: number }
  | { type: "beheadDecision"; useSeal: boolean }
  | { type: "betrayalDecision"; useSeal: boolean }
  | { type: "closeCombat" };

// ─────────────────────────────── 회고록 (기록서) ───────────────────────────────

/**
 * 구 engine/memoirExtractor.ts MilestoneType 14종을 그대로 계승한다
 * (렌더 레이어 템플릿이 이 유니온에 1:1 대응한다).
 */
export type MilestoneType =
  | "firstEncounter"
  | "victory"
  | "defeat"
  | "draw"
  | "npDeploy"
  | "elimination"
  | "sealUse"
  | "sealEscape"
  | "manaSupply"
  | "alliance"
  | "betrayal"
  | "quietNight"
  | "escape"
  | "commandRefusal";

export interface MemoirMilestone {
  type: MilestoneType;
  day: number;
  segment: Segment;
  importance: number;
  /** 원본 LogEntry 키 — 렌더 레이어가 더 구체적인 문장을 고를 수 있게 남긴다 */
  sourceKey: string;
  params: Record<string, string | number>;
  servantRefs: Record<string, number>;
  rollRef?: number;
}

/** 기록서 헤더의 판정 통계 (§6.2 / 운명점 표기) */
export interface MemoirRollStats {
  /** rollLog 링버퍼에 남은 판정 수 (최근 300건 창) */
  total: number;
  /** 자연 32 */
  crits: number;
  /** 자연 1 */
  fumbles: number;
  /** 행운 세이브 성공 횟수 (DICE-13) */
  luckSaves: number;
  /** 운명점 재굴림 누적 사용량 */
  rerolls: number;
}

export interface MemoirData {
  outcome: "victory" | "defeat" | "unfinished";
  /** 종료 시점의 일차 */
  days: number;
  wish: string | null;
  playerServantId: number;
  /** 최종 친밀도 값 + 티어 */
  affection: number;
  affectionTier: string;
  /** 운명점: 설정값 / 총 사용량 */
  fate: { setting: number; totalRerolls: number };
  rollStats: MemoirRollStats;
  /** 생존한 서번트 id (플레이어 포함) */
  survivors: number[];
  /** 탈락한 서번트 id */
  defeated: number[];
  milestones: MemoirMilestone[];
}
