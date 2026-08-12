// OWNED BY T1 (core foundation)
// GameState v2 + 초기화 + 직렬화(세이브/로드).
//
// **합성 지점(composition point)**: 도메인 슬롯/페이즈/재개컨텍스트는 전부
// 각 도메인 타입 파일(combatTypes/intelTypes/mapTypes/manaTypes)에서 import 해 "합성"만 한다.
// 따라서 T3~T8은 자기 파일만 고치면 되고 **state.ts는 다시 수정할 필요가 없다.**
//
// 저장소 IO(localStorage)는 core 밖(UI 레이어)의 일이다. 여기엔 순수 변환만 있다.

import type { Servant } from "../data/types";
import type { LogEntry, NodeId, Segment } from "./base";
import type { RngState } from "./rng";
import { seedFromString } from "./rng";
import type { RollModifier, RollRecord } from "./diceTypes";
import type { FactionState } from "./factionTypes";
import type { CombatPhase, CombatResume, CombatState } from "./combatTypes";
import type { IntelMatrix, IntelResume } from "./intelTypes";
import type { MapResume, MapRuntimeState } from "./mapTypes";
import type { ManaResume, ManaRuntimeState } from "./manaTypes";
import type { SkillPrefixes } from "./systems/classSkillFx";
import type { OperationsRuntimeState } from "./operationsTypes";
import { emptyOperationsRuntime } from "./operationsTypes";
import {
  AP_PER_SEGMENT,
  COMMAND_SEAL_COUNT,
  INITIAL_AFFECTION,
  MANA_MAX,
  MANA_REGEN,
  MASTER_HP,
  PLACEHOLDER_NODE,
  ROLL_LOG_MAX,
  SAVE_SCHEMA_VERSION,
} from "./coreConfig";

// ─────────────────────────────── 페이즈 ───────────────────────────────

/** T1 소유. 전투 외 코어 흐름. */
export type CorePhase =
  | "summon"
  | "intro"
  | "dayActions"
  | "nightActions"
  | "diceResult"        // pendingRoll 표시 — 확정/재굴림 대기 (운명점)
  | "encounterPrompt"
  | "manaSupplyPrompt"
  | "beheadPrompt"      // MAP-09: 적 서번트가 단독 마스터 노드 도달
  | "betrayalPrompt"    // T10: 친밀도 파탄 → 계약 파기 위기 (영주로 진압 가능)
  | "nightEnd"
  | "grailWish"
  | "memoir"
  | "gameOver";

/** 합성: 코어 + 전투(T6). 다른 도메인이 페이즈를 추가하려면 자기 파일에 유니온을 만들고 여기 1줄 append. */
export type GamePhase = CorePhase | CombatPhase;

// ─────────────────────────── pendingRoll (운명점) ───────────────────────────

/**
 * 재굴림 시 T2의 dice.ts가 **동일 조건으로 재실행**하기 위한 원본 스펙.
 * (핸들러를 되감지 않고 굴림만 다시 하기 위해 필요)
 */
export interface RollSpec {
  /** 행위측(a = record.actorFactionId) 보정 — T2 규약 */
  mods: RollModifier[];
  dc?: number;
  /** 대항 판정이면 상대(b) 보정. 있으면 대항, 없으면 단일 판정으로 갈린다. */
  opposedMods?: RollModifier[];
  /** 동점 시 우세측 (DICE-05). 미지정 시 "b" — 행위측이 동점 이득을 보지 않는다. */
  advantaged?: "a" | "b";
}

/**
 * 재개 컨텍스트 — discriminated union.
 * 각 도메인은 자기 타입 파일의 `XxxResume`(현재 `never`)을 실제 유니온으로 바꾸고,
 * reducer/resume.ts 에 case 하나를 추가하는 것으로 continuation을 등록한다.
 * (`never`는 유니온에서 소거되므로 이 줄은 영원히 그대로 둬도 된다.)
 */
export type ResumeContext =
  | { kind: "debug" }
  | CombatResume
  | IntelResume
  | MapResume
  | ManaResume;

export interface PendingRoll {
  record: RollRecord;
  /** 이번 판정 기회에서 소모한 재굴림 수 (매 판정마다 0으로 리셋) */
  rerollsUsed: number;
  resume: ResumeContext;
  spec: RollSpec;
}

// ─────────────────────────────── GameState ───────────────────────────────

export interface GameState {
  schema: 1;
  seed: string;
  rng: RngState;

  /** 1..MAX_DAYS(14) */
  day: number;
  segment: Segment;
  phase: GamePhase;

  /** 플레이어는 isPlayer === true 인 원소 (id === 배열 인덱스) */
  factions: FactionState[];
  /** 런타임 전용 — 직렬화 시 id 배열로 축약하고 ServantDataContext로 재수화 */
  servantMap: Record<number, Servant>;

  /** 현재 세그먼트 행동 측(낮=마스터/밤=서번트)의 잔여 AP */
  ap: number;

  log: LogEntry[];
  /** 링버퍼 (ROLL_LOG_MAX=300) */
  rollLog: RollRecord[];
  nextRollId: number;
  pendingRoll: PendingRoll | null;

  /** 운명점: setting = 판정 기회당 허용 재굴림 수, totalRerolls = 누적 사용량(기록서) */
  fate: { setting: number; totalRerolls: number };

  wish: string | null;

  // 도메인 슬롯 — 실체는 각 도메인 타입 파일이 소유한다.
  combat: CombatState | null;
  intel: IntelMatrix | null;
  mapState: MapRuntimeState | null;
  manaRuntime: ManaRuntimeState | null;
  /** T10 운영 루프 런타임 (조우 큐 / 참수·배신 프롬프트 / 밤 사건 카운터) */
  ops: OperationsRuntimeState | null;

  /**
   * T10: UI 가 디스패치마다 주입하는 **지역화된 클래스 스킬 접두사**.
   * core 는 스킬명을 스스로 해석하지 않으므로(순수성), 이 표가 있어야만
   * 기승/기척차단/대마력 같은 클래스 스킬이 판정에 반영된다. 없으면 스킬 탐지를 생략한다.
   * (단순 문자열 표라 직렬화 안전 — 언어를 바꾸면 다음 디스패치에서 새 표로 덮인다)
   */
  prefixes?: SkillPrefixes;
}

// ─────────────────────────────── 헬퍼 ───────────────────────────────

export function playerFaction(state: GameState): FactionState | undefined {
  return state.factions.find((f) => f.isPlayer);
}

export function factionById(state: GameState, id: number): FactionState | undefined {
  return state.factions.find((f) => f.id === id);
}

/** 진영 1개를 불변 갱신 */
export function updateFaction(
  state: GameState,
  id: number,
  patch: Partial<FactionState>,
): GameState {
  return {
    ...state,
    factions: state.factions.map((f) => (f.id === id ? { ...f, ...patch } : f)),
  };
}

/**
 * rollLog 링버퍼 적재. 넘치면 앞에서 잘라낸다.
 * NOTE: 잘림이 발생하면 기존 LogEntry.rollRef 인덱스가 밀리므로,
 *       rollRef는 "최근 300건 창" 안에서만 유효한 표시용 참조로 취급한다.
 */
export function appendRollRecord(
  state: GameState,
  record: RollRecord,
): Pick<GameState, "rollLog" | "nextRollId"> {
  const rollLog = [...state.rollLog, record];
  if (rollLog.length > ROLL_LOG_MAX) rollLog.splice(0, rollLog.length - ROLL_LOG_MAX);
  return {
    rollLog,
    nextRollId: Math.max(state.nextRollId, record.id + 1),
  };
}

// ─────────────────────────────── 초기화 ───────────────────────────────

export interface CreateInitialStateOptions {
  seed: string;
  participants: Servant[];
  playerServantId: number;
  /** 판정 기회당 허용 재굴림 수 (0~5) */
  fateSetting: number;
  /** TODO(T3): 미지정 시 PLACEHOLDER_NODE */
  startNode?: NodeId;
  /**
   * 촉매 소환으로 부른 서번트 id (있으면 초기 친밀도 +10 — getInitialAffection).
   * 실제 반영은 init.createNewGame 이 한다 (createInitialState 는 중립값 고정 스텁).
   */
  catalystServantId?: number;
}

export function createInitialState(opts: CreateInitialStateOptions): GameState {
  const start = opts.startNode ?? PLACEHOLDER_NODE;

  const factions: FactionState[] = opts.participants.map((servant, index) => ({
    id: index,
    servantId: servant.id,
    isPlayer: servant.id === opts.playerServantId,
    servantAlive: true,
    masterAlive: true,
    commandSeals: COMMAND_SEAL_COUNT,
    masterHp: MASTER_HP,
    mana: MANA_MAX,
    manaMax: MANA_MAX,
    manaRegen: MANA_REGEN,
    aptitude: "B",
    masterNode: start,
    servantNode: start,
    // 중립값 스텁 — 성격별 초기 친밀도는 init.createNewGame 이 덮어쓴다(getInitialAffection).
    affection: INITIAL_AFFECTION,
    nextCombatBuff: 0,
    npGauge: 0,
    escapePenaltyDaysLeft: 0,
    independentActionDays: 0,
    intent: "guard",
  }));

  const servantMap: Record<number, Servant> = {};
  for (const servant of opts.participants) servantMap[servant.id] = servant;

  return {
    schema: SAVE_SCHEMA_VERSION,
    seed: opts.seed,
    rng: seedFromString(opts.seed),
    day: 1,
    segment: "day",
    phase: "intro",
    factions,
    servantMap,
    ap: AP_PER_SEGMENT,
    log: [],
    rollLog: [],
    nextRollId: 1,
    pendingRoll: null,
    fate: { setting: opts.fateSetting, totalRerolls: 0 },
    wish: null,
    combat: null,
    intel: null,
    mapState: null,
    manaRuntime: null,
    ops: emptyOperationsRuntime(),
  };
}

// ─────────────────────────────── 직렬화 ───────────────────────────────

/** servantMap(런타임 객체)만 id 배열로 축약한 형태 — JSON 안전 */
export type SerializedGameState = Omit<GameState, "servantMap"> & { servantIds: number[] };

export interface SaveGameV1 {
  schema: 1;
  /** 호출자가 주입 (core에서 Date.now 금지) */
  savedAt: number;
  seed: string;
  state: SerializedGameState;
}

export function serializeGame(state: GameState, now: number): SaveGameV1 {
  const { servantMap, ...rest } = state;
  return {
    schema: SAVE_SCHEMA_VERSION,
    savedAt: now,
    seed: state.seed,
    state: {
      ...rest,
      servantIds: Object.keys(servantMap).map(Number),
    },
  };
}

/**
 * 세이브 → GameState 재수화.
 * 스키마 불일치 / 서번트 누락(언어 데이터 변경, 데이터 개정 등) 시 null.
 */
export function deserializeGame(
  save: SaveGameV1,
  byId: Map<number, Servant>,
): GameState | null {
  if (!save || save.schema !== SAVE_SCHEMA_VERSION) return null;
  if (!save.state || save.state.schema !== SAVE_SCHEMA_VERSION) return null;

  const { servantIds, ...rest } = save.state;
  const servantMap: Record<number, Servant> = {};
  for (const id of servantIds) {
    const servant = byId.get(id);
    if (!servant) return null;
    servantMap[id] = servant;
  }
  // 진영이 참조하는 서번트가 전부 복원됐는지 검증
  for (const faction of rest.factions) {
    if (!servantMap[faction.servantId]) return null;
  }

  // ops 슬롯은 T10 에서 추가됐다 — 그 이전 세이브도 안전하게 되살린다(스키마 동일).
  return { ...rest, servantMap, ops: rest.ops ?? emptyOperationsRuntime() };
}
