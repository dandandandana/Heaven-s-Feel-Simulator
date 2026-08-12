// OWNED BY T10 (통합) — **낮/밤 매크로 루프** (스펙 §3). 운영 루프의 단일 진입점.
//
// ── 페이즈 흐름 ────────────────────────────────────────────────────────────
//
//   intro ──endSegment──▶ dayActions(낮: 마스터)
//                              │ endSegment
//                              ▼
//                        nightActions(밤: 서번트)
//                              │ endSegment  → 명령 거부 판정 → 밤 해석 파이프라인
//                              ▼
//     ┌──────────── encounter.runNightResolution ────────────┐
//     │ AI 의도·행동 → 시야 → 정보 → 참수 → AI전 → 조우 큐   │
//     └──────┬───────────────┬────────────────┬──────────────┘
//            ▼               ▼                ▼
//      beheadPrompt    encounterPrompt   (사건 없음)
//            │               │ accept          │
//            │               ▼                 │
//            │        combatIntro … combatEnd ─┤ closeCombat → finalizeCombat
//            └───────────────┴─────────────────▼
//                                          nightEnd  (틱·친밀도·배신·종결 판정)
//                                              │ endSegment
//                                              ▼
//                                     day+1 dayActions … (최대 14일)
//                                              │
//                                   grailWish → memoir → gameOver
//
// AP: 세그먼트마다 AP_PER_SEGMENT(3) 로 리필된다. 마력 대실패/각인 부담(25↑ 전달)이 있으면
//     그 다음 **밤** 에 1 깎인다(ManaRuntimeState.apPenaltyNextNight → 새벽에 소멸).

import { APTITUDE_MOD } from "../../data/config/mana";
import { AP_COSTS, AP_PER_SEGMENT } from "../../data/config/map";
import { DC_STANDARD } from "../../data/config/dice";
import { MAX_DAYS } from "../coreConfig";
import type { Segment } from "../base";
import type { RollRecord } from "../diceTypes";
import type { Intent } from "../factionTypes";
import type { IntelResume } from "../intelTypes";
import type { OperationsAction } from "../operationsTypes";
import type { GameState } from "../state";
import { factionById, playerFaction, updateFaction } from "../state";
import { beginRoll } from "../dice";
import { addClue, getIntel, nextMissingAxis } from "../systems/intel";
import type { ClueAxis } from "../intelTypes";
import { resetSegmentMapFlags } from "../systems/movement";
import type { SkillPrefixes } from "../systems/classSkillFx";
import {
  personalityOfFaction,
  refusalOverrideIntent,
  rollRefusal,
} from "../systems/affection";
import { runAiDay } from "./aiTurn";
import {
  continueResolution,
  finalizeCombat,
  handleAcceptEncounter,
  handleBeheadDecision,
  handleDeclineEncounter,
  runNightResolution,
} from "./encounter";
import {
  checkEndConditions,
  handleBetrayalDecision,
  logOf,
  opsOf,
  pushLog,
  withOps,
  withStateRng,
} from "./endgame";

/** 문헌조사 분리 운용 보정 (MAP-08 "분리 시 조사 효율 ×2" 의 판정측 표현) */
const RESEARCH_SEPARATED_MOD = 3;

// ─────────────────────────────── AP ───────────────────────────────

/** 이번 세그먼트 플레이어 AP. 각인 부담(다음 밤 −1)은 밤에만 적용된다. */
export function segmentAp(state: GameState, segment: Segment): number {
  const player = playerFaction(state);
  const penalized =
    segment === "night" &&
    player !== undefined &&
    state.manaRuntime?.apPenaltyNextNight.includes(player.id) === true;
  return Math.max(0, AP_PER_SEGMENT - (penalized ? 1 : 0));
}

function spendAp(state: GameState, cost: number): GameState | null {
  if (state.ap < cost) return null;
  return { ...state, ap: state.ap - cost };
}

// ─────────────────────────────── 세그먼트 전환 ───────────────────────────────

/** 새벽 — 날짜를 넘기고 밤 런타임을 청소한다. */
function advanceDay(state: GameState, prefixes?: SkillPrefixes): GameState {
  const ended = checkEndConditions(state);
  if (ended) return ended;

  const day = state.day + 1;
  const cleaned: GameState = {
    ...state,
    day,
    manaRuntime: state.manaRuntime
      ? { vulnerableTonight: [], apPenaltyNextNight: [], exposedByTransfer: [] }
      : state.manaRuntime,
  };

  return beginDaySegment(
    withOps(cleaned, {
      pendingEncounters: [],
      activeEncounter: null,
      beheadThreat: null,
      betrayalPending: false,
      foughtTonight: [],
      ambushes: [],
      nightEvents: 0,
    }),
    prefixes,
  );
}

/** 낮 시작 — AP 리필 + AI 마스터의 낮 행동(문헌조사/합류). */
export function beginDaySegment(state: GameState, prefixes?: SkillPrefixes): GameState {
  const mapState = state.mapState ? resetSegmentMapFlags(state.mapState) : state.mapState;
  let next: GameState = {
    ...state,
    segment: "day",
    phase: "dayActions",
    mapState,
    ap: segmentAp(state, "day"),
  };
  next = pushLog(next, logOf(next, "log.war.dayBegin", { day: next.day }));
  return withStateRng(next, (rng, s) => runAiDay(s, rng, prefixes));
}

/** 밤 시작 — AP 리필 (각인 부담 반영). */
export function beginNightSegment(state: GameState): GameState {
  const mapState = state.mapState ? resetSegmentMapFlags(state.mapState) : state.mapState;
  const next: GameState = {
    ...state,
    segment: "night",
    phase: "nightActions",
    mapState,
    ap: segmentAp(state, "night"),
  };
  return pushLog(next, logOf(next, "log.war.nightBegin", { day: next.day }));
}

/**
 * 명령 거부 (친밀도 하위 티어) — 밤 행동을 마감하는 순간 1회만 굴린다.
 * 거부당하면 서번트가 제 성격대로 움직인다 (SOURCE: engine/trpgLoop.ts handleSelectIntent).
 */
function applyCommandRefusal(state: GameState): GameState {
  const player = playerFaction(state);
  if (!player || !player.servantAlive) return state;

  return withStateRng(state, (rng, s) => {
    if (!rollRefusal(rng, player.affection)) return s;
    const personality = personalityOfFaction(s, player.id);
    const forced: Intent = refusalOverrideIntent(rng, personality);
    if (forced === player.intent) return s;

    const next = updateFaction(s, player.id, { intent: forced });
    return pushLog(
      next,
      logOf(
        next,
        "log.war.commandRefusal",
        { from: player.intent, to: forced },
        { A: player.servantId },
      ),
    );
  });
}

/** endSegment — 매크로 루프를 한 칸 굴린다. */
export function handleEndSegment(state: GameState, prefixes?: SkillPrefixes): GameState {
  switch (state.phase) {
    case "intro":
      return beginDaySegment(state, prefixes);
    case "dayActions":
      return beginNightSegment(state);
    case "nightActions":
      return runNightResolution(applyCommandRefusal(state), prefixes);
    case "nightEnd":
      return advanceDay(state, prefixes);
    case "combatEnd":
      return finalizeCombat(state, prefixes);
    case "encounterPrompt":
    case "beheadPrompt":
      // 프롬프트는 명시적 결단으로만 빠져나간다 (오조작 방지)
      return state;
    default:
      return state;
  }
}

// ─────────────────────────────── 의도 ───────────────────────────────

function handleSetIntent(state: GameState, intent: Intent): GameState {
  if (state.phase !== "dayActions" && state.phase !== "nightActions") return state;
  const player = playerFaction(state);
  if (!player || player.intent === intent) return state;

  const next = updateFaction(state, player.id, { intent });
  return pushLog(next, logOf(next, "log.war.intent", { intent }, { A: player.servantId }));
}

// ─────────────────────────────── 문헌조사 (INFO / MAP-08) ───────────────────────────────

/**
 * 마스터 낮 행동. 1 AP. 마스터가 서번트와 떨어져 있으면 판정 보정 + 단서 2배(MAP-08).
 * 판정은 플레이어 몫이므로 pendingRoll(운명점 재굴림 가능)로 파킹된다.
 */
function handleResearch(state: GameState, targetFactionId: number): GameState {
  if (state.phase !== "dayActions") return state;
  const player = playerFaction(state);
  const target = factionById(state, targetFactionId);
  if (!player || !player.masterAlive || !target || target.id === player.id) return state;
  if (!target.servantAlive) return state;

  const spent = spendAp(state, AP_COSTS.research);
  if (!spent) return state;

  const separated = player.masterNode !== player.servantNode;

  return beginRoll(
    spent,
    {
      mods: [
        { key: "mod.stat.aptitude", kind: "stat", value: APTITUDE_MOD[player.aptitude] },
        ...(separated
          ? [{ key: "mod.situation.separated", kind: "situation" as const, value: RESEARCH_SEPARATED_MOD }]
          : []),
      ],
      dc: DC_STANDARD,
    },
    { actorFactionId: player.id, purposeKey: "roll.purpose.research", vsFactionId: target.id },
    { kind: "researchRoll", factionId: player.id, targetId: target.id },
  );
}

/**
 * 문헌조사 continuation (reducer/resume.ts 의 `case "researchRoll"`).
 *   성공        → 시대·지역(origin) 단서 1개
 *   분리 운용   → +1개 (MAP-08 조사 효율 ×2)
 *   대성공      → +1개
 * 4축이 다 모이면 intel.addClue 가 진명을 자동 특정한다 (INFO-05).
 */
export function continueResearch(
  state: GameState,
  record: RollRecord,
  resume: Extract<IntelResume, { kind: "researchRoll" }>,
): GameState {
  const restored: GameState = { ...state, phase: "dayActions" };
  const faction = factionById(restored, resume.factionId);
  const target = factionById(restored, resume.targetId);
  if (!faction || !target || !restored.intel) return restored;

  const rollRef = restored.rollLog.length - 1;
  const outcome = record.result.outcome;
  const success = outcome === "success" || outcome === "critSuccess";

  if (!success) {
    return pushLog(
      restored,
      { ...logOf(restored, "log.intel.research.failed", { targetId: target.id }), rollRef },
    );
  }

  const separated = faction.masterNode !== faction.servantNode;
  let grants = 1 + (separated ? 1 : 0) + (outcome === "critSuccess" ? 1 : 0);

  let matrix = restored.intel;
  const gained: ClueAxis[] = [];
  let trueName = false;

  while (grants > 0) {
    const intel = getIntel(matrix, faction.id, target.id);
    const axis = nextMissingAxis(intel, ["origin", "gender", "weapon", "trait"]);
    if (!axis) break;
    const result = addClue(matrix, faction.id, target.id, axis);
    matrix = result.matrix;
    if (result.gained) gained.push(axis);
    if (result.trueNameUnlocked) trueName = true;
    grants -= 1;
  }

  let next: GameState = { ...restored, intel: matrix };
  next = pushLog(next, {
    ...logOf(
      next,
      "log.intel.research.success",
      { targetId: target.id, clues: gained.length, separated: separated ? 1 : 0 },
      { B: target.servantId },
    ),
    rollRef,
  });

  for (const axis of gained) {
    next = pushLog(
      next,
      logOf(next, "log.intel.clue", { axis, targetId: target.id }, { B: target.servantId }),
    );
  }
  if (trueName) {
    next = pushLog(
      next,
      logOf(next, "log.intel.trueName", { targetId: target.id }, { B: target.servantId }),
    );
  }

  return next;
}

// ─────────────────────────────── 그 밖의 행동 ───────────────────────────────

/** 공방 강화 (마스터 낮 행동, 2 AP) — 참수 시도 1회를 영주 없이 막아낸다. */
function handleWorkshopFortify(state: GameState): GameState {
  if (state.phase !== "dayActions") return state;
  const player = playerFaction(state);
  if (!player || !player.masterAlive) return state;

  const spent = spendAp(state, AP_COSTS.workshopFortify);
  if (!spent) return state;

  const ops = opsOf(spent);
  const level = (ops.workshopLevel[player.id] ?? 0) + 1;
  const next = withOps(spent, { workshopLevel: { ...ops.workshopLevel, [player.id]: level } });
  return pushLog(next, logOf(next, "log.ops.workshopFortify", { level }));
}

/** 매복 (서번트 밤 행동, 2 AP) — 그 노드를 지나는 자를 강제 조우시킨다 (MAP-11). */
function handleAmbush(state: GameState): GameState {
  if (state.phase !== "nightActions") return state;
  const player = playerFaction(state);
  if (!player || !player.servantAlive) return state;

  const spent = spendAp(state, AP_COSTS.ambush);
  if (!spent) return state;

  const ops = opsOf(spent);
  const next = withOps(spent, {
    ambushes: [
      ...ops.ambushes.filter((a) => a.factionId !== player.id),
      { factionId: player.id, node: player.servantNode },
    ],
  });
  return pushLog(next, logOf(next, "log.ops.ambush.set", { node: String(player.servantNode) }));
}

/** 진지 설치 (서번트 밤 행동, 2 AP) — 맵에 잔류한다 (CBT-13). */
function handleBuildTerritory(state: GameState): GameState {
  if (state.phase !== "nightActions") return state;
  const player = playerFaction(state);
  if (!player || !player.servantAlive) return state;

  const spent = spendAp(state, AP_COSTS.territory);
  if (!spent) return state;

  const ops = opsOf(spent);
  if (ops.territories.some((t) => t.factionId === player.id && t.node === player.servantNode)) {
    return state;
  }

  const next = withOps(spent, {
    territories: [...ops.territories, { factionId: player.id, node: player.servantNode }],
  });
  return pushLog(next, logOf(next, "log.ops.territory", { node: String(player.servantNode) }));
}

// ─────────────────────────────── 디스패처 ───────────────────────────────

/** reducer/index.ts 가 위임하는 운영 루프 진입점. */
export function operationsReducer(
  state: GameState,
  action: OperationsAction,
  prefixes?: SkillPrefixes,
): GameState {
  switch (action.type) {
    case "endSegment":
      return handleEndSegment(state, prefixes);
    case "setIntent":
      return handleSetIntent(state, action.intent);
    case "research":
      return handleResearch(state, action.targetFactionId);
    case "workshopFortify":
      return handleWorkshopFortify(state);
    case "ambush":
      return handleAmbush(state);
    case "buildTerritory":
      return handleBuildTerritory(state);
    case "acceptEncounter":
      return handleAcceptEncounter(state, action.seedIndex, action.initialDistance);
    case "declineEncounter":
      return handleDeclineEncounter(state, action.seedIndex, prefixes);
    case "beheadDecision":
      return handleBeheadDecision(state, action.useSeal, prefixes);
    case "betrayalDecision":
      return handleBetrayalDecision(state, action.useSeal);
    case "closeCombat":
      return finalizeCombat(state, prefixes);
    default:
      return state;
  }
}

/** MAX_DAYS 도달 여부 (UI 표시용) */
export function isFinalDay(state: GameState): boolean {
  return state.day >= MAX_DAYS;
}

/** 조우 큐가 비고 프롬프트도 없으면 해석을 이어갈 수 있다 (UI 가드용) */
export function canContinueResolution(state: GameState): boolean {
  const ops = opsOf(state);
  return ops.beheadThreat === null && ops.pendingEncounters.length === 0;
}

export { continueResolution };
