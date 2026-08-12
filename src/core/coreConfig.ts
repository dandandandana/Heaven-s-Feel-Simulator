// OWNED BY T1 (core foundation)
// GameState 초기화·직렬화에 필요한 최소 상수만 둔다.
// NOTE: 플랜 §1은 밸런스 상수를 src/data/config/{dice,combat,map,mana,...}.ts 로 분할하도록
//       한다. T1은 src/core/** 밖을 건드리지 않으므로 여기 임시로 둔다.
//       T3/T4가 data/config를 만들면 이 파일은 그쪽 re-export 로 축소하면 된다.

import { nodeId } from "./base";
import { AP_PER_SEGMENT as AP_PER_SEGMENT_DATA } from "../data/config/map";

/** 세이브 스키마 버전 */
export const SAVE_SCHEMA_VERSION = 1;

/** 성배전쟁 총 일수 */
export const MAX_DAYS = 14;

/**
 * 세그먼트(낮/밤)당 행동 포인트 (MAP-11).
 * **단일 소스는 data/config/map.ts** — 여기선 재수출만 한다 (T10 중복 정리).
 */
export const AP_PER_SEGMENT = AP_PER_SEGMENT_DATA;

/** 시작 영주 개수 */
export const COMMAND_SEAL_COUNT = 3;

/** 마스터 HP (MAP-09 참수 / 회로 역류) */
export const MASTER_HP = 30;

/** 마력풀 R1 스텁 */
export const MANA_MAX = 40;
export const MANA_REGEN = 4;

/** rollLog 링버퍼 상한 */
export const ROLL_LOG_MAX = 300;

/**
 * 초기 호감도.
 * TODO(T10 통합): data/servantPersonality.ts 의 INITIAL_AFFECTION(성격별)로 교체.
 *   core는 i18n/데이터 의존을 피하려고 지금은 중립값 고정.
 */
export const INITIAL_AFFECTION = 40;

/** 운명점 기본 설정값 (시작 화면 스테퍼 0~5, 기본 3) */
export const DEFAULT_FATE_SETTING = 3;

/**
 * T3의 실제 맵 데이터가 들어오기 전까지 모든 진영이 서 있는 임시 노드.
 * TODO(T3): createInitialState 에서 진영별 시작 노드를 fuyuki 맵에서 배정.
 */
export const PLACEHOLDER_NODE = nodeId("miyama-res:crossroads");
