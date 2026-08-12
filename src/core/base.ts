// OWNED BY T1 (core foundation)
// 도메인 중립 프리미티브. 어떤 도메인 파일도 여기서만 import 하면 순환이 생기지 않는다.

/** 맵 노드 식별자 (branded string). 데이터 주도 맵(T3)이 실제 id를 정의한다. */
export type NodeId = string & { readonly __node: unique symbol };
export function nodeId(s: string): NodeId {
  return s as NodeId;
}

/** 구역 식별자 (branded string). */
export type DistrictId = string & { readonly __district: unique symbol };
export function districtId(s: string): DistrictId {
  return s as DistrictId;
}

/** 낮(마스터 행동) / 밤(서번트 행동) */
export type Segment = "day" | "night";

/**
 * 영주 사용처.
 * 구 엔진의 madControl은 폐기, forceCommand/npFullPower 불일치는 이 유니온으로 일원화.
 * summonServant = 소환/재소환 계열 (MAP-09 참수 대응 포함).
 */
export type CommandSealUse = "boost" | "escape" | "npFull" | "summonServant";

/**
 * 로그 엔트리 — **절대 지역화된 문자열을 담지 않는다.** i18n 키 + params만.
 * 구 engine/types.ts LogEntry 계약을 유지하되 segment(낮/밤)와 rollRef를 추가.
 * rollRef = GameState.rollLog 인덱스 (해당 로그를 만든 판정으로의 역참조).
 */
export interface LogEntry {
  day: number;
  segment: Segment;
  phase: string;
  key: string;
  params: Record<string, string | number>;
  servantRefs?: Record<string, number>;
  rollRef?: number;
}
