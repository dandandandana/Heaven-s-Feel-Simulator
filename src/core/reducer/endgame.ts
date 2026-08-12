// OWNED BY T10 (통합) — 밤 종료 정산 / 배신 / 종결 판정 / 기록서(회고록) 데이터 조립.
//
// 스펙 §3(매크로 루프 종결) / 설계원칙 2 "승리 조건은 격파가 아니라 생존".
//
// 종결 규칙 [R1 확정]
//   · 플레이어 서번트 또는 마스터 사망      → 패배 (기록서는 패배 경로로 출력)
//   · 다른 진영의 서번트가 전멸             → 승리 (성배 도달)
//   · 14일차(MAX_DAYS) 밤이 끝날 때 생존    → **생존 승리** (여러 진영이 함께 살아남아도 무방)
//
// 산문은 전혀 만들지 않는다 — 회고록 문장 생성(memoirGenerator)은 렌더 레이어(T10b/T16) 몫이고
// 여기서는 키·params·중요도만 뽑는다.

import { DIE } from "../../data/config/dice";
import { QUIET_NIGHT_DELTA } from "../../data/config/affection";
import { MAX_DAYS } from "../coreConfig";
import type { LogEntry, Segment } from "../base";
import type { GameState } from "../state";
import { factionById, playerFaction, updateFaction } from "../state";
import { makeRng } from "../rng";
import type { Rng } from "../rng";
import type {
  MemoirData,
  MemoirMilestone,
  MemoirRollStats,
  MilestoneType,
} from "../operationsTypes";
import { emptyOperationsRuntime } from "../operationsTypes";
import {
  affectionFromForceSeal,
  affectionFromIntent,
  affectionTier,
  applyAffectionDelta,
  personalityOfFaction,
  rollBetrayal,
} from "../systems/affection";
import { leylineRegenFor } from "../systems/movement";
import type { SkillPrefixes } from "../systems/classSkillFx";
import { independentActionDaysOf } from "./aiTurn";

// ─────────────────────────────── 소도구 ───────────────────────────────

export function opsOf(state: GameState) {
  return state.ops ?? emptyOperationsRuntime();
}

export function withOps(
  state: GameState,
  patch: Partial<ReturnType<typeof opsOf>>,
): GameState {
  return { ...state, ops: { ...opsOf(state), ...patch } };
}

export function logOf(
  state: GameState,
  key: string,
  params: Record<string, string | number> = {},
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

export function pushLog(state: GameState, ...entries: LogEntry[]): GameState {
  if (entries.length === 0) return state;
  return { ...state, log: [...state.log, ...entries] };
}

/** state.rng 를 파생해 쓰고 반드시 되돌려 쓴다 (결정성) */
export function withStateRng(
  state: GameState,
  run: (rng: Rng, state: GameState) => GameState,
): GameState {
  const rng = makeRng(state.rng);
  const next = run(rng, state);
  return { ...next, rng: rng.state() };
}

// ─────────────────────────────── 밤 정산 틱 ───────────────────────────────

/**
 * 마력 재생 (영맥 보너스 포함) + 이탈 페널티 일수 감소 + 마스터 잃은 서번트의 단독행동 카운트다운.
 * 전 진영 공통 — 플레이어 특권 없음.
 */
export function applyNightlyTicks(state: GameState, prefixes?: SkillPrefixes): GameState {
  let next = state;

  for (const snapshot of state.factions) {
    const faction = factionById(next, snapshot.id);
    if (!faction) continue;

    const patch: Partial<typeof faction> = {};

    // ① 마력 재생 (MANA / MAP 영맥)
    if (faction.masterAlive) {
      const regen = faction.manaRegen + leylineRegenFor(next, faction.id);
      const mana = Math.min(faction.manaMax, faction.mana + regen);
      if (mana !== faction.mana) patch.mana = mana;
    }

    // ② 이탈 페널티 (2일)
    if (faction.escapePenaltyDaysLeft > 0) {
      const daysLeft = faction.escapePenaltyDaysLeft - 1;
      patch.escapePenaltyDaysLeft = daysLeft;
      if (daysLeft === 0 && faction.isPlayer) {
        next = pushLog(next, logOf(next, "log.war.escapeRecovery", {}, { A: faction.servantId }));
      }
    }

    // ③ 마스터를 잃은 서번트 — 단독행동 카운트다운 (MAP-10)
    if (!faction.masterAlive && faction.servantAlive) {
      const daysLeft = faction.independentActionDays - 1;
      patch.independentActionDays = Math.max(0, daysLeft);
      if (daysLeft <= 0) {
        patch.servantAlive = false;
        next = pushLog(
          next,
          logOf(next, "log.war.servantFaded", { factionId: faction.id }, { A: faction.servantId }),
        );
        next = pushLog(
          next,
          logOf(next, "log.war.elimination", { factionId: faction.id, cause: "manaLoss" }, { A: faction.servantId }),
        );
      }
    }

    if (Object.keys(patch).length > 0) next = updateFaction(next, faction.id, patch);
  }

  void prefixes;
  return next;
}

/** 마스터 사망 처리 (참수/역류 공통) — 단독행동 일수를 세워 카운트다운을 시작한다. */
export function killMaster(
  state: GameState,
  factionId: number,
  causeKey: string,
  prefixes?: SkillPrefixes,
): GameState {
  const faction = factionById(state, factionId);
  if (!faction || !faction.masterAlive) return state;

  const servant = state.servantMap[faction.servantId] ?? null;
  const next = updateFaction(state, factionId, {
    masterAlive: false,
    masterHp: 0,
    independentActionDays: independentActionDaysOf(servant, prefixes),
  });

  return pushLog(
    next,
    logOf(next, "log.war.masterSlain", { factionId, cause: causeKey }, { A: faction.servantId }),
  );
}

// ─────────────────────────────── 밤 종료 ───────────────────────────────

/**
 * 밤 해석이 전부 끝난 뒤 호출된다.
 *   틱 → 의도 선호 친밀도 → 고요한 밤 → 배신 판정 → 종결 판정 → phase
 */
export function enterNightEnd(state: GameState, prefixes?: SkillPrefixes): GameState {
  let next = applyNightlyTicks(state, prefixes);
  const ops = opsOf(next);

  next = withStateRng(next, (rng, s) => {
    let inner = s;
    const player = playerFaction(inner);
    if (player && player.servantAlive) {
      // ① 그 밤의 의도가 성격과 맞았는가
      const personality = personalityOfFaction(inner, player.id);
      inner = applyAffectionDelta(
        inner,
        player.id,
        affectionFromIntent(rng, player.intent, personality),
        `intent.${player.intent}`,
      );

      // ② 고요한 밤 — 아무 사건도 없던 밤은 관계가 조금 좋아진다
      if (ops.nightEvents === 0) {
        inner = pushLog(inner, logOf(inner, "log.war.quietNight", { day: inner.day }));
        inner = applyAffectionDelta(inner, player.id, QUIET_NIGHT_DELTA, "quietNight");
      }
    }
    return inner;
  });

  // ③ 배신 판정 (친밀도 파탄) — 종결 판정보다 먼저 온다
  const betrayal = checkBetrayal(next);
  next = betrayal.state;
  if (betrayal.triggered) return next;

  // ④ 종결
  const ended = checkEndConditions(next);
  if (ended) return ended;

  return { ...next, phase: "nightEnd" };
}

// ─────────────────────────────── 배신 (계약 파탄) ───────────────────────────────

/** hostile 40% / wary 20% — 발동 시 betrayalPrompt 로 빠진다. */
function checkBetrayal(state: GameState): { state: GameState; triggered: boolean } {
  const player = playerFaction(state);
  if (!player || !player.servantAlive || !player.masterAlive) {
    return { state, triggered: false };
  }

  let triggered = false;
  const rolled = withStateRng(state, (rng, s) => {
    triggered = rollBetrayal(rng, player.affection);
    return s;
  });
  if (!triggered) return { state: rolled, triggered: false };

  const logged = pushLog(
    rolled,
    logOf(rolled, "log.war.betrayal", { affection: player.affection }, { A: player.servantId }),
  );
  return {
    state: { ...withOps(logged, { betrayalPending: true }), phase: "betrayalPrompt" },
    triggered: true,
  };
}

/**
 * 배신 대응. 영주 1획으로 억누르면 살아남되 친밀도가 크게 깎이고,
 * 쓰지 않으면(또는 영주가 없으면) 계약이 끊겨 서번트를 잃는다 = 패배.
 * SOURCE: engine/trpgLoop.ts handleBetrayalDecision.
 */
export function handleBetrayalDecision(state: GameState, useSeal: boolean): GameState {
  if (state.phase !== "betrayalPrompt") return state;
  const player = playerFaction(state);
  if (!player) return state;

  if (useSeal && player.commandSeals > 0) {
    let next = updateFaction(state, player.id, { commandSeals: player.commandSeals - 1 });
    next = pushLog(
      next,
      logOf(next, "log.war.seal.forceCommand", {
        seals: player.commandSeals - 1,
        sealNumber: 4 - player.commandSeals,
      }, { A: player.servantId }),
    );
    next = withStateRng(next, (rng, s) =>
      applyAffectionDelta(s, player.id, affectionFromForceSeal(rng, personalityOfFaction(s, player.id)), "forceCommand"),
    );
    next = withOps(next, { betrayalPending: false });

    const ended = checkEndConditions(next);
    return ended ?? { ...next, phase: "nightEnd" };
  }

  // 계약 파기 — 서번트가 떠난다 (격파와 동일 취급: 마스터는 서번트를 잃었다)
  let next = updateFaction(state, player.id, { servantAlive: false });
  next = pushLog(
    next,
    logOf(next, "log.war.contractBroken", { factionId: player.id }, { A: player.servantId }),
  );
  next = withOps(next, { betrayalPending: false });
  return finishDefeat(next, "contractBroken");
}

// ─────────────────────────────── 종결 판정 ───────────────────────────────

/** 종결이면 phase 가 바뀐 state, 아니면 null */
export function checkEndConditions(state: GameState): GameState | null {
  const player = playerFaction(state);
  if (!player) return null;

  if (!player.servantAlive) return finishDefeat(state, "servantLost");
  if (!player.masterAlive) return finishDefeat(state, "masterSlain");

  const rivals = state.factions.filter((f) => !f.isPlayer && f.servantAlive);
  if (rivals.length === 0) return finishVictory(state, "lastOneStanding");

  if (state.day >= MAX_DAYS) return finishVictory(state, "survival");

  return null;
}

export function finishVictory(state: GameState, reasonKey: string): GameState {
  const player = playerFaction(state);
  const logged = pushLog(
    state,
    logOf(
      state,
      "log.war.victory",
      { reason: reasonKey, day: state.day },
      player ? { A: player.servantId } : undefined,
    ),
  );
  return { ...withOps(logged, { outcome: "victory" }), phase: "grailWish" };
}

export function finishDefeat(state: GameState, reasonKey: string): GameState {
  const player = playerFaction(state);
  const logged = pushLog(
    state,
    logOf(
      state,
      "log.war.playerDefeated",
      { reason: reasonKey, day: state.day },
      player ? { A: player.servantId } : undefined,
    ),
  );
  // 패배도 기록서를 남긴다 (grailWish 만 건너뛴다)
  return { ...withOps(logged, { outcome: "defeat" }), phase: "memoir" };
}

/** 소원 입력 확정 → 회고록. (소원 문자열 자체는 T1 의 setWish 가 이미 담는다) */
export function handleWishConfirmed(state: GameState): GameState {
  if (state.phase !== "grailWish") return state;
  return { ...state, phase: "memoir" };
}

// ─────────────────────────────── 회고록 (기록서) ───────────────────────────────

interface Classification {
  type: MilestoneType;
  importance: number;
}

/**
 * SOURCE: engine/memoirExtractor.ts classify() — **신 로그 키 네임스페이스로 재사상**한다.
 * 산문은 만들지 않는다: 타입 + 중요도 + 원본 params 만 넘긴다.
 */
function classify(entry: LogEntry, playerServantId: number): Classification | null {
  const refs = entry.servantRefs ?? {};
  const involvesPlayer = Object.values(refs).includes(playerServantId);

  switch (entry.key) {
    case "log.war.combatResult": {
      switch (entry.params.result) {
        case "playerWin":
          return { type: "victory", importance: 5 };
        case "enemyWin":
          return { type: "defeat", importance: 5 };
        case "playerEscaped":
          return { type: "escape", importance: 4 };
        case "enemyEscaped":
          return { type: "escape", importance: 3 };
        default:
          return { type: "draw", importance: 3 };
      }
    }
    case "log.war.npDeploy":
      return { type: "npDeploy", importance: involvesPlayer ? 8 : 4 };
    case "log.war.elimination":
      return { type: "elimination", importance: involvesPlayer ? 7 : 5 };
    case "log.war.aiClash":
      return { type: "elimination", importance: 3 };
    case "log.war.seal.forceCommand":
    case "log.war.seal.summonServant":
      return { type: "sealUse", importance: 6 };
    case "log.combat.sealEscape":
      return { type: "sealEscape", importance: 7 };
    case "log.mana.supply":
      return { type: "manaSupply", importance: 3 };
    case "log.war.betrayal":
    case "log.war.contractBroken":
      return { type: "betrayal", importance: 8 };
    case "log.war.quietNight":
      return { type: "quietNight", importance: 1 };
    case "log.war.commandRefusal":
      return { type: "commandRefusal", importance: 4 };
    case "log.war.behead.masterSlain":
    case "log.war.masterSlain":
      return { type: "elimination", importance: 7 };
    default:
      return null;
  }
}

const MAX_MILESTONES = 14;
const MIN_MILESTONES = 3;
const MAX_QUIET_NIGHTS = 1;

function extractMilestones(state: GameState, playerServantId: number): MemoirMilestone[] {
  const finalDay = state.day;
  const raw: MemoirMilestone[] = [];
  let quietCount = 0;
  let firstCombatFound = false;

  for (const entry of state.log) {
    const classified = classify(entry, playerServantId);
    if (!classified) continue;

    if (classified.type === "quietNight") {
      if (quietCount >= MAX_QUIET_NIGHTS) continue;
      quietCount += 1;
    }

    let importance = classified.importance;
    if (entry.day === 1) importance += 1;
    if (entry.day === finalDay) importance += 2;

    let type = classified.type;
    if (
      !firstCombatFound &&
      (type === "victory" || type === "defeat" || type === "draw")
    ) {
      type = "firstEncounter";
      importance += 2;
      firstCombatFound = true;
    }

    const milestone: MemoirMilestone = {
      type,
      day: entry.day,
      segment: entry.segment as Segment,
      importance,
      sourceKey: entry.key,
      params: entry.params,
      servantRefs: entry.servantRefs ?? {},
    };
    if (entry.rollRef !== undefined) milestone.rollRef = entry.rollRef;
    raw.push(milestone);
  }

  raw.sort((a, b) => b.importance - a.importance);
  const selected = raw.slice(0, MAX_MILESTONES);

  while (selected.length < MIN_MILESTONES) {
    selected.push({
      type: "quietNight",
      day: Math.min(selected.length + 1, finalDay),
      segment: "night",
      importance: 0,
      sourceKey: "log.war.quietNight",
      params: {},
      servantRefs: {},
    });
  }

  selected.sort((a, b) => a.day - b.day || a.importance - b.importance);
  return selected;
}

function collectRollStats(state: GameState): MemoirRollStats {
  let crits = 0;
  let fumbles = 0;
  let luckSaves = 0;

  for (const record of state.rollLog) {
    if (record.result.natural === DIE) crits += 1;
    if (record.result.natural === 1) fumbles += 1;
    if (
      record.purposeKey === "roll.purpose.luckSave" &&
      (record.result.outcome === "success" || record.result.outcome === "critSuccess")
    ) {
      luckSaves += 1;
    }
  }

  return {
    total: state.rollLog.length,
    crits,
    fumbles,
    luckSaves,
    rerolls: state.fate.totalRerolls,
  };
}

/**
 * 기록서 데이터 조립 (순수 셀렉터). 렌더 레이어가 이 구조를 받아 문장을 만든다.
 * i18n 문자열은 전혀 굽지 않는다 — 키/타입/수치만.
 */
export function buildMemoirData(state: GameState): MemoirData {
  const player = playerFaction(state);
  const playerServantId = player?.servantId ?? -1;
  const ops = opsOf(state);

  const survivors: number[] = [];
  const defeated: number[] = [];
  for (const faction of state.factions) {
    (faction.servantAlive ? survivors : defeated).push(faction.servantId);
  }

  return {
    outcome: ops.outcome ?? "unfinished",
    days: state.day,
    wish: state.wish,
    playerServantId,
    affection: player?.affection ?? 0,
    affectionTier: player ? affectionTier(player.affection) : "neutral",
    fate: { setting: state.fate.setting, totalRerolls: state.fate.totalRerolls },
    rollStats: collectRollStats(state),
    survivors,
    defeated,
    milestones: extractMilestones(state, playerServantId),
  };
}
