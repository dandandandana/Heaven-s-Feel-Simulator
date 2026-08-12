// OWNED BY T3 (MAP) — 맵 태스크만 이 파일을 수정한다.
// 2계층 맵(구역 11 × 노드 3~6)의 **타입 + 런타임 상태** 자리.
// 정적 맵 데이터(구역/노드 정의)는 src/data/map/fuyuki.ts 에 따로 산다.
// 로직은 src/core/systems/movement.ts (이동/AP/슬롯) + src/core/systems/vision.ts (시야/은폐).
//
// 스펙 §9: MAP-01~MAP-12.

import type { DistrictId, NodeId } from "./base";

// ─────────────────────────────── 정적 데이터 형태 ───────────────────────────────

/**
 * 구역 특성 (스펙 §9.1 구역 특성표).
 * - leyline    영맥 — 마력 재생 + 캐스터류 이점, 대신 노출도 상승
 * - stealth    은폐 용이 (아인츠베른 숲/항만/미야마 주택가)
 * - crowded    인구 밀집 — 보급 용이 / 은폐 어려움 (신도)
 * - neutral    중립지 (교회 언덕, 류도지 성역)
 * - exposed    개활지 — 은폐 불가 (강변공원, 교량)
 * - chokepoint 도하 경로 — 매복·감시 가치 (대교 2개)
 * - archerFavor 원거리 유리 지형 보정 (강변공원)
 */
export type AreaTrait =
  | "leyline"
  | "stealth"
  | "crowded"
  | "neutral"
  | "exposed"
  | "chokepoint"
  | "archerFavor";

/** 노드 종류. slot = 미개방 슬롯(MAP-03), 조사로 내용물이 열린다. */
export type NodeKind = "landmark" | "street" | "slot";

/** 미온 강 기준 진영. river = 교량 구역(양안을 잇는 유일한 통로) */
export type RiverSide = "miyama" | "river" | "shinto";

/** 영맥 등급 (0 = 없음). 류도지 3 / 토오사카저·학교 2 / 그 외 1 */
export type LeylineLevel = 1 | 2 | 3;

export interface NodeDef {
  id: NodeId;
  district: DistrictId;
  /** i18n 키 — `map:node.<id>` (콘텐츠는 T16 몫) */
  nameKey: string;
  /** 세로형 캔버스 좌표 (0~1000 × 0~1400) */
  x: number;
  y: number;
  kind: NodeKind;
  leyline?: LeylineLevel;
  /** 은폐 판정 보정 (+ = 숨기 좋음). 구역 stealthMod 와 합산된다. */
  concealMod: number;
  /** 이 노드가 관문 역할을 하는 인접 구역들 (구역 간 이동은 관문끼리만 연결) */
  gateway?: DistrictId[];
}

/** 구역 인접 1건. crossRiver = 미온 강을 건너는 변(도하, AP +1) */
export interface DistrictAdjacency {
  to: DistrictId;
  crossRiver?: boolean;
}

export interface DistrictDef {
  id: DistrictId;
  /** i18n 키 — `map:district.<id>` */
  nameKey: string;
  side: RiverSide;
  traits: AreaTrait[];
  /** 은폐측 보정 (+ = 숨기 좋음) */
  stealthMod: number;
  /** 관측측 보정 (+ = 발견하기 좋음) */
  exposureMod: number;
  /** 보급(마력 수급) 보정 — MANA 태스크가 소비 */
  supplyMod: number;
  nodes: NodeDef[];
  adjacent: DistrictAdjacency[];
  /** MapViewport(T12)용 닫힌 폴리곤 path. 캔버스 0~1000 × 0~1400 */
  svgPath: string;
}

// ─────────────────────────────── 미개방 슬롯 (MAP-03) ───────────────────────────────

export type SlotKind =
  | "leylineBoost"
  | "workshopClue"
  | "catalystRelic"
  | "trap"
  | "neutralMage";

/**
 * 슬롯 내용물 1건. 게임 초기화 시 시드 랜덤으로 배정된다(initMapRuntime).
 * magnitude 의 의미는 kind 마다 다르다:
 *   leylineBoost → 부여할 영맥 등급 / trap → 마스터 HP 피해 / workshopClue → 단서 수
 *   catalystRelic → 부여할 운명점(재굴림) 수 / neutralMage → 협상 가치(R2)
 */
export interface SlotContent {
  kind: SlotKind;
  magnitude: number;
}

// ─────────────────────────────── 런타임 상태 ───────────────────────────────

/**
 * GameState.mapState 의 실체.
 *
 * 정적 지형(구역/노드/인접)은 data/map/fuyuki.ts 가 소유하므로 여기엔
 * **판마다 달라지는 것**만 남는다.
 */
export interface MapRuntimeState {
  /** 슬롯 노드 → 내용물 (미개봉이어도 이미 결정되어 있다 — 조사로 "열람"할 뿐) */
  slotContents: Record<NodeId, SlotContent>;
  /** 내용물이 공개된 슬롯 */
  revealedSlots: NodeId[];
  /** 이미 소진된 슬롯 (재조사 불가) */
  claimedSlots: NodeId[];
  /** 영맥 점거 현황: 노드 → 점거 진영 id */
  leylineOccupants: Record<NodeId, number>;
  /** leylineBoost 슬롯으로 새로 생긴 영맥: 노드 → 등급 */
  leylineBoosts: Record<NodeId, number>;
  /**
   * 이번 세그먼트에 기승(≥C) 무료 구역이동을 이미 쓴 진영 id들.
   * INTEGRATION(orchestrator): 세그먼트 전환(낮↔밤) 시 반드시 [] 로 리셋할 것.
   *   → `resetSegmentMapFlags(mapState)` (systems/movement.ts) 사용.
   */
  ridingMoveUsed: number[];
}

// ─────────────────────────────── 액션 ───────────────────────────────

/** AP 표(MAP-11)의 키. AP_COSTS(data/config/map.ts)가 이 유니온을 채운다. */
export type MapActionKind =
  | "move"
  | "moveCrossRiver"
  | "scout"
  | "supply"
  | "ambush"
  | "territory"
  | "occupyLeyline"
  | "workshopFortify"
  | "research";

/**
 * 맵/이동/AP 액션.
 * INTEGRATION(orchestrator): reducer/index.ts 에 import 1줄 + 아래 4 case 위임을 추가할 것 —
 *   case "moveServant": case "moveMaster": case "investigateNode": case "occupyLeyline":
 *     return mapReducer(state, action, { ridingScore });
 * (ridingScore 는 서번트 기승 랭크 점수 — findClassSkillRank 결과. 없으면 0)
 */
export type MapAction =
  | { type: "moveServant"; factionId: number; to: NodeId }
  | { type: "moveMaster"; factionId: number; to: NodeId }
  | { type: "investigateNode"; factionId: number; node: NodeId }
  | { type: "occupyLeyline"; factionId: number; node: NodeId };

/**
 * pendingRoll 재개 컨텍스트의 맵 몫.
 * INTEGRATION(orchestrator): reducer/resume.ts 에 다음 1줄을 추가할 것 —
 *   case "concealContest": case "investigate": return resumeMapRoll(state, record, resume);
 * (resumeMapRoll 은 src/core/systems/movement.ts 에서 export)
 */
export type MapResume =
  | { kind: "concealContest"; observerId: number; hiderId: number }
  | { kind: "investigate"; factionId: number; node: NodeId };
