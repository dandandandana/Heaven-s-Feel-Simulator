// OWNED BY T3 (MAP) — 이동 그래프 / AP / 미개방 슬롯 / 영맥 (스펙 §9, MAP-03/04/11).
//
// 그래프는 **모듈 로드 시 1회** data/map/fuyuki.ts 로부터 조립된다 (정적 데이터).
//   · 구역 내부 간선 = fuyuki.ts 의 명시적 edges
//   · 구역 간 간선   = 관문(gateway) 노드 ↔ 인접 구역의 가장 가까운 관문 노드
//
// AP 규약 (MAP-11):
//   구역 **내부** 노드 이동 = 0 AP  /  인접 구역 이동 = 1 AP  /  도하 = 2 AP(총액)
//   기승 ≥ C → 세그먼트당 첫 구역이동 1회 무료 (MAP-04)
//
// GameState.mapState 타입 처리: mapTypes.ts 를 T3가 소유하므로 state.mapState 는
// 이미 `MapRuntimeState | null` 로 정확히 좁혀진다. **캐스팅이 필요 없다.**
// null(초기화 전)일 때는 mapRuntime() 이 빈 런타임을 돌려주고, 쓰기 경로는 항상
// 새 객체를 만들어 state.mapState 에 넣는다.

import type { DistrictId, LogEntry, NodeId } from "../base";
import type { MapAction, MapResume, MapRuntimeState, SlotContent } from "../mapTypes";
import type { RollModifier, RollRecord } from "../diceTypes";
import type { Rng } from "../rng";
import type { GameState } from "../state";
import { factionById } from "../state";
import { beginRoll } from "../dice";
import { DC_STANDARD } from "../../data/config/dice";
import {
  AP_COSTS,
  INTRA_DISTRICT_MOVE_COST,
  LEYLINE_REGEN,
  RIDING_FREE_MOVE_MIN_SCORE,
  SLOT_POOL,
  SLOT_TRAP_MANA_DAMAGE,
} from "../../data/config/map";
import {
  ALL_NODES,
  DISTRICT_BY_ID,
  DISTRICT_OF_NODE,
  FUYUKI_DISTRICTS,
  INTRA_DISTRICT_EDGES,
  NODE_BY_ID,
  SLOT_NODES,
} from "../../data/map/fuyuki";

// ─────────────────────────────── 그래프 조립 ───────────────────────────────

export interface GraphEdge {
  to: NodeId;
  /** 구역 간 간선인가 (구역 내부면 false) */
  inter: boolean;
  /** 미온 강을 건너는가 */
  crossRiver: boolean;
}

function euclid(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return Math.sqrt(dx * dx + dy * dy);
}

function buildGraph(): Map<NodeId, GraphEdge[]> {
  const adj = new Map<NodeId, GraphEdge[]>();
  for (const node of ALL_NODES) adj.set(node.id, []);

  const seen = new Set<string>();
  const link = (a: NodeId, b: NodeId, inter: boolean, crossRiver: boolean): void => {
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) return;
    seen.add(key);
    adj.get(a)?.push({ to: b, inter, crossRiver });
    adj.get(b)?.push({ to: a, inter, crossRiver });
  };

  // ① 구역 내부
  for (const district of FUYUKI_DISTRICTS) {
    for (const [a, b] of INTRA_DISTRICT_EDGES[String(district.id)] ?? []) {
      link(a, b, false, false);
    }
  }

  // ② 구역 간 — 관문 ↔ 가장 가까운 상대 관문
  for (const district of FUYUKI_DISTRICTS) {
    for (const adjacency of district.adjacent) {
      const other = DISTRICT_BY_ID.get(adjacency.to);
      if (!other) continue;
      const mine = district.nodes.filter((n) => n.gateway?.includes(other.id));
      const theirs = other.nodes.filter((n) => n.gateway?.includes(district.id));
      if (mine.length === 0 || theirs.length === 0) continue;

      let best: [NodeId, NodeId] | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const m of mine) {
        for (const t of theirs) {
          const d = euclid(m.x, m.y, t.x, t.y);
          if (d < bestDist) {
            bestDist = d;
            best = [m.id, t.id];
          }
        }
      }
      if (best) link(best[0], best[1], true, adjacency.crossRiver === true);
    }
  }

  return adj;
}

/** 노드 인접 리스트 (양방향). 정적 데이터라 모듈당 1회만 만든다. */
export const NODE_GRAPH: Map<NodeId, GraphEdge[]> = buildGraph();

/** 구역 인접표: A → (B → crossRiver 여부) */
const DISTRICT_ADJ: Map<DistrictId, Map<DistrictId, boolean>> = (() => {
  const out = new Map<DistrictId, Map<DistrictId, boolean>>();
  for (const district of FUYUKI_DISTRICTS) {
    const inner = new Map<DistrictId, boolean>();
    for (const a of district.adjacent) inner.set(a.to, a.crossRiver === true);
    out.set(district.id, inner);
  }
  return out;
})();

// ─────────────────────────────── 거리 ───────────────────────────────

const DIST_CACHE = new Map<NodeId, Map<NodeId, number>>();

function bfsFrom(source: NodeId): Map<NodeId, number> {
  const dist = new Map<NodeId, number>();
  if (!NODE_GRAPH.has(source)) return dist;
  dist.set(source, 0);
  const queue: NodeId[] = [source];
  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    const d = dist.get(current) ?? 0;
    for (const edge of NODE_GRAPH.get(current) ?? []) {
      if (dist.has(edge.to)) continue;
      dist.set(edge.to, d + 1);
      queue.push(edge.to);
    }
  }
  return dist;
}

/**
 * 노드 BFS 홉 거리 (MAP-05 시야 판정의 기준자).
 * 도달 불가면 Infinity. 결과는 출발 노드별로 캐시된다 (그래프가 정적이므로 안전).
 */
export function nodeDistance(a: NodeId, b: NodeId): number {
  if (a === b) return 0;
  let table = DIST_CACHE.get(a);
  if (!table) {
    table = bfsFrom(a);
    DIST_CACHE.set(a, table);
  }
  return table.get(b) ?? Number.POSITIVE_INFINITY;
}

export function districtOf(node: NodeId): DistrictId | undefined {
  return DISTRICT_OF_NODE.get(node);
}

export function sameDistrict(a: NodeId, b: NodeId): boolean {
  const da = districtOf(a);
  const db = districtOf(b);
  return da !== undefined && da === db;
}

/**
 * 마력 전달 효율(MANA-02)이 쓰는 구역 거리 등급.
 * same = 동일 구역 / adjacent = 인접 구역(도하 포함) / far = 그 외.
 */
export function districtDistanceTier(a: NodeId, b: NodeId): "same" | "adjacent" | "far" {
  const da = districtOf(a);
  const db = districtOf(b);
  if (da === undefined || db === undefined) return "far";
  if (da === db) return "same";
  return DISTRICT_ADJ.get(da)?.has(db) ? "adjacent" : "far";
}

/** 두 노드가 다른 구역이면서 인접일 때 그 변이 도하인가 */
export function isCrossRiverMove(from: NodeId, to: NodeId): boolean {
  const da = districtOf(from);
  const db = districtOf(to);
  if (da === undefined || db === undefined || da === db) return false;
  return DISTRICT_ADJ.get(da)?.get(db) === true;
}

// ─────────────────────────────── 이동 비용 / 도달 범위 ───────────────────────────────

/**
 * 이동 1회의 AP 비용.
 *   동일 구역 → 0 / 인접 구역 → 1 / 도하 → 2 / 그 외 → Infinity(불가)
 * 구역 내부가 무료이므로 "인접 구역의 아무 노드"나 1회 이동의 목적지가 될 수 있다.
 */
export function moveCost(from: NodeId, to: NodeId): number {
  if (from === to) return 0;
  if (!NODE_BY_ID.has(from) || !NODE_BY_ID.has(to)) return Number.POSITIVE_INFINITY;
  if (sameDistrict(from, to)) return INTRA_DISTRICT_MOVE_COST;
  const tier = districtDistanceTier(from, to);
  if (tier !== "adjacent") return Number.POSITIVE_INFINITY;
  return isCrossRiverMove(from, to) ? AP_COSTS.moveCrossRiver : AP_COSTS.move;
}

/**
 * 1회 이동으로 갈 수 있는 노드 전부 (자기 자신 제외).
 * opts.crossRiver === false 면 도하 변을 막는다 (AP 부족·강 봉쇄 표시용).
 */
export function reachableNodes(from: NodeId, opts: { crossRiver: boolean }): NodeId[] {
  const home = districtOf(from);
  if (home === undefined) return [];
  const out: NodeId[] = [];

  for (const node of DISTRICT_BY_ID.get(home)?.nodes ?? []) {
    if (node.id !== from) out.push(node.id);
  }
  for (const [to, crossRiver] of DISTRICT_ADJ.get(home) ?? []) {
    if (crossRiver && !opts.crossRiver) continue;
    for (const node of DISTRICT_BY_ID.get(to)?.nodes ?? []) out.push(node.id);
  }
  return out;
}

// ─────────────────────────────── 런타임 상태 ───────────────────────────────

export function emptyMapRuntime(): MapRuntimeState {
  return {
    slotContents: {},
    revealedSlots: [],
    claimedSlots: [],
    leylineOccupants: {},
    leylineBoosts: {},
    ridingMoveUsed: [],
  };
}

/** state.mapState 가 아직 없으면 빈 런타임을 돌려준다 (읽기 전용 용도) */
export function mapRuntime(state: GameState): MapRuntimeState {
  return state.mapState ?? emptyMapRuntime();
}

/**
 * 시드 기반 슬롯 배정 (MAP-03). 같은 시드 → 같은 배치.
 * INTEGRATION(orchestrator): createInitialState 직후 1회 호출해
 *   state.mapState = initMapRuntime(rng) 로 넣고 rng 상태를 되돌려 쓸 것.
 */
export function initMapRuntime(rng: Rng): MapRuntimeState {
  const runtime = emptyMapRuntime();
  const totalWeight = SLOT_POOL.reduce((sum, entry) => sum + entry.weight, 0);

  for (const node of SLOT_NODES) {
    let ticket = rng.int(totalWeight);
    let chosen = SLOT_POOL[SLOT_POOL.length - 1];
    for (const entry of SLOT_POOL) {
      if (ticket < entry.weight) {
        chosen = entry;
        break;
      }
      ticket -= entry.weight;
    }
    const content: SlotContent = { kind: chosen.kind, magnitude: chosen.magnitude };
    runtime.slotContents[node.id] = content;
  }

  return runtime;
}

/** 세그먼트(낮↔밤) 전환 시 초기화되는 플래그 */
export function resetSegmentMapFlags(runtime: MapRuntimeState): MapRuntimeState {
  return runtime.ridingMoveUsed.length === 0 ? runtime : { ...runtime, ridingMoveUsed: [] };
}

/** 기본 영맥 + 슬롯으로 얻은 영맥 */
export function leylineLevel(runtime: MapRuntimeState, node: NodeId): number {
  const base = NODE_BY_ID.get(node)?.leyline ?? 0;
  return base + (runtime.leylineBoosts[node] ?? 0);
}

/**
 * 진영이 점거 중인 영맥의 세그먼트 마력 재생 보너스.
 * INTEGRATION(orchestrator): MANA 태스크의 재생 계산에 더할 것 —
 *   regen = faction.manaRegen + leylineRegenFor(state, faction.id)
 */
export function leylineRegenFor(state: GameState, factionId: number): number {
  const runtime = mapRuntime(state);
  let bonus = 0;
  for (const [node, owner] of Object.entries(runtime.leylineOccupants)) {
    if (owner === factionId) bonus += leylineLevel(runtime, node as NodeId) * LEYLINE_REGEN;
  }
  return bonus;
}

// ─────────────────────────────── 로그 헬퍼 ───────────────────────────────

function logEntry(
  state: GameState,
  key: string,
  params: Record<string, string | number>,
  servantRefs?: Record<string, number>,
): LogEntry {
  const entry: LogEntry = {
    day: state.day,
    segment: state.segment,
    phase: String(state.phase),
    key,
    params,
  };
  if (servantRefs) entry.servantRefs = servantRefs;
  return entry;
}

function withLog(state: GameState, entry: LogEntry): GameState {
  return { ...state, log: [...state.log, entry] };
}

// ─────────────────────────────── 이동 (MAP-04/11) ───────────────────────────────

export interface MoveOptions {
  /** 기승 랭크 점수 (statRankToScore 결과). 없으면 0 */
  ridingScore?: number;
}

/**
 * 이동 액션 처리. 검증 실패 시 **동일 참조**를 그대로 돌려준다(리듀서 규약).
 *
 * 검증: 노드 존재 / 인접(또는 동일 구역) / AP 충분.
 * 기승 ≥ C(점수 5): 세그먼트당 첫 **구역 간** 서번트 이동 1회 무료 (MAP-04).
 */
export function applyMove(
  state: GameState,
  action: Extract<MapAction, { type: "moveServant" | "moveMaster" }>,
  ridingScore = 0,
): GameState {
  const faction = factionById(state, action.factionId);
  if (!faction) return state;
  if (!NODE_BY_ID.has(action.to)) return state;

  const isServant = action.type === "moveServant";
  if (isServant && !faction.servantAlive) return state;
  if (!isServant && !faction.masterAlive) return state;

  const from = isServant ? faction.servantNode : faction.masterNode;
  if (from === action.to) return state;

  let cost = moveCost(from, action.to);
  if (!Number.isFinite(cost)) return state;

  const runtime = mapRuntime(state);
  let ridingFree = false;
  if (
    isServant &&
    cost > 0 &&
    ridingScore >= RIDING_FREE_MOVE_MIN_SCORE &&
    !runtime.ridingMoveUsed.includes(action.factionId)
  ) {
    ridingFree = true;
    cost = 0;
  }

  if (cost > state.ap) return state;

  const factions = state.factions.map((f) =>
    f.id === action.factionId
      ? isServant
        ? { ...f, servantNode: action.to }
        : { ...f, masterNode: action.to }
      : f,
  );

  // 기승 무료 이동을 쓴 경우에만 런타임을 건드린다 (미초기화 상태를 임의로 만들지 않는다)
  const moved: GameState = {
    ...state,
    factions,
    ap: state.ap - cost,
    mapState: ridingFree
      ? { ...runtime, ridingMoveUsed: [...runtime.ridingMoveUsed, action.factionId] }
      : state.mapState,
  };

  return withLog(
    moved,
    logEntry(
      moved,
      isServant ? "log.map.move.servant" : "log.map.move.master",
      {
        from: String(from),
        to: String(action.to),
        ap: cost,
        riding: ridingFree ? 1 : 0,
      },
      isServant ? { A: faction.servantId } : undefined,
    ),
  );
}

// ─────────────────────────────── 영맥 점거 (MAP-11) ───────────────────────────────

export function applyOccupyLeyline(
  state: GameState,
  action: Extract<MapAction, { type: "occupyLeyline" }>,
): GameState {
  const faction = factionById(state, action.factionId);
  if (!faction) return state;

  const runtime = mapRuntime(state);
  const level = leylineLevel(runtime, action.node);
  if (level <= 0) return state;

  const present = faction.servantNode === action.node || faction.masterNode === action.node;
  if (!present) return state;
  if (runtime.leylineOccupants[action.node] === action.factionId) return state;

  const cost = AP_COSTS.occupyLeyline;
  if (cost > state.ap) return state;

  const occupied: GameState = {
    ...state,
    ap: state.ap - cost,
    mapState: {
      ...runtime,
      leylineOccupants: { ...runtime.leylineOccupants, [action.node]: action.factionId },
    },
  };

  return withLog(
    occupied,
    logEntry(occupied, "log.map.leyline.occupy", {
      node: String(action.node),
      level,
      regen: level * LEYLINE_REGEN,
    }),
  );
}

// ─────────────────────────────── 미개방 슬롯 (MAP-03) ───────────────────────────────

/** 조사 가능 여부 (슬롯 노드 + 미소진) */
export function canInvestigate(state: GameState, node: NodeId): boolean {
  if (NODE_BY_ID.get(node)?.kind !== "slot") return false;
  const runtime = mapRuntime(state);
  if (runtime.claimedSlots.includes(node)) return false;
  return runtime.slotContents[node] !== undefined;
}

/**
 * 슬롯 개봉 결과 적용. `success === false` 면 AP만 쓰고 아무것도 열리지 않는다
 * (판정 경유 경로에서만 발생 — beginInvestigateRoll → resumeMapRoll).
 */
export function resolveInvestigation(
  state: GameState,
  factionId: number,
  node: NodeId,
  success: boolean,
): GameState {
  const runtime = mapRuntime(state);
  const content = runtime.slotContents[node];
  if (!content) return state;

  if (!success) {
    return withLog(state, logEntry(state, "log.map.slot.missed", { node: String(node) }));
  }

  const nextRuntime: MapRuntimeState = {
    ...runtime,
    revealedSlots: runtime.revealedSlots.includes(node)
      ? runtime.revealedSlots
      : [...runtime.revealedSlots, node],
    claimedSlots: runtime.claimedSlots.includes(node)
      ? runtime.claimedSlots
      : [...runtime.claimedSlots, node],
  };

  let next: GameState = { ...state, mapState: nextRuntime };

  switch (content.kind) {
    case "leylineBoost": {
      next = {
        ...next,
        mapState: {
          ...nextRuntime,
          leylineBoosts: { ...nextRuntime.leylineBoosts, [node]: content.magnitude },
        },
      };
      break;
    }
    case "trap": {
      // 함정: 마스터 HP + 마력 피해. (마스터 사망 판정은 T10 운영 루프 몫)
      next = {
        ...next,
        factions: next.factions.map((f) =>
          f.id === factionId
            ? {
                ...f,
                masterHp: Math.max(0, f.masterHp - content.magnitude),
                mana: Math.max(0, f.mana - SLOT_TRAP_MANA_DAMAGE),
              }
            : f,
        ),
      };
      break;
    }
    case "workshopClue":
      // INTEGRATION(orchestrator): INFO 도메인 — 적 공방 단서 1개를 intel 행렬에 추가할 것
      //   (systems/intel.ts 의 단서 부여 API에 { axis: "origin", count: content.magnitude } 전달)
      break;
    case "catalystRelic":
      // INTEGRATION(orchestrator): 운명점 — 재굴림 허용량 +magnitude (state.fate).
      //   fate 는 T1 소유 필드라 여기서 건드리지 않는다.
      break;
    case "neutralMage":
      // INTEGRATION(orchestrator): R2 교섭 도메인. R1 은 로그만 남긴다.
      break;
  }

  return withLog(
    next,
    logEntry(next, `log.map.slot.${content.kind}`, {
      node: String(node),
      magnitude: content.magnitude,
    }),
  );
}

/**
 * 슬롯 조사 액션 (AP 소모 + 즉시 개봉).
 * INTEGRATION(orchestrator): 플레이어 조사에 판정을 붙이고 싶으면
 *   applyInvestigate 대신 beginInvestigateRoll 을 태우면 된다 (동일 검증 후 pendingRoll).
 */
export function applyInvestigate(
  state: GameState,
  action: Extract<MapAction, { type: "investigateNode" }>,
): GameState {
  const faction = factionById(state, action.factionId);
  if (!faction) return state;
  if (!canInvestigate(state, action.node)) return state;

  const present =
    faction.servantNode === action.node || faction.masterNode === action.node;
  if (!present) return state;

  const cost = AP_COSTS.scout;
  if (cost > state.ap) return state;

  const spent: GameState = { ...state, ap: state.ap - cost };
  return resolveInvestigation(spent, action.factionId, action.node, true);
}

/**
 * 판정을 거치는 조사 (플레이어 경로). AP 를 먼저 소모하고 pendingRoll 을 세운다.
 * 확정/재굴림 후 resumeMapRoll(kind "investigate") 이 개봉을 마무리한다.
 */
export function beginInvestigateRoll(
  state: GameState,
  action: Extract<MapAction, { type: "investigateNode" }>,
  mods: RollModifier[],
  dc: number = DC_STANDARD,
): GameState {
  const faction = factionById(state, action.factionId);
  if (!faction) return state;
  if (!canInvestigate(state, action.node)) return state;

  const cost = AP_COSTS.scout;
  if (cost > state.ap) return state;

  const spent: GameState = { ...state, ap: state.ap - cost };
  return beginRoll(
    spent,
    { mods, dc },
    { actorFactionId: action.factionId, purposeKey: "roll.purpose.investigate" },
    { kind: "investigate", factionId: action.factionId, node: action.node },
  );
}

// ─────────────────────────────── pendingRoll 재개 ───────────────────────────────

/**
 * 맵 도메인 continuation (운명점 재굴림 이후 재개).
 * INTEGRATION(orchestrator): reducer/resume.ts 에 아래 1줄 추가 —
 *   case "concealContest": case "investigate": return resumeMapRoll(state, record, resume);
 */
export function resumeMapRoll(
  state: GameState,
  record: RollRecord,
  resume: MapResume,
): GameState {
  const success =
    record.opposed !== undefined
      ? record.opposed.won
      : record.result.outcome === "critSuccess" || record.result.outcome === "success";

  switch (resume.kind) {
    case "investigate":
      return resolveInvestigation(state, resume.factionId, resume.node, success);
    case "concealContest": {
      // INTEGRATION(orchestrator): 발견 성공 시 T10 조우 리듀서가
      //   EncounterSeed { detectorId: resume.observerId, detectedId: resume.hiderId } 로
      //   조우 진입을 만들어야 한다. 여기서는 로그만 남긴다.
      const detected = record.opposed ? record.opposed.won : success;
      return withLog(
        state,
        logEntry(state, detected ? "log.map.vision.spotted" : "log.map.vision.missed", {
          observer: resume.observerId,
          hider: resume.hiderId,
          rollRef: state.rollLog.length - 1,
        }),
      );
    }
  }
}

// ─────────────────────────────── 리듀서 진입점 ───────────────────────────────

/**
 * 맵 액션 리듀서.
 * INTEGRATION(orchestrator): reducer/index.ts 에서 4개 case 를 여기로 위임.
 * ridingScore 는 서번트 기승 랭크 점수 — 호출자가 servantMap 에서 뽑아 넘긴다
 * (core 는 스킬 문자열 매칭 접두사를 모르므로 여기서 계산하지 않는다).
 */
export function mapReducer(
  state: GameState,
  action: MapAction,
  opts: MoveOptions = {},
): GameState {
  switch (action.type) {
    case "moveServant":
    case "moveMaster":
      return applyMove(state, action, opts.ridingScore ?? 0);
    case "investigateNode":
      return applyInvestigate(state, action);
    case "occupyLeyline":
      return applyOccupyLeyline(state, action);
  }
}
