// OWNED BY T10 (통합) — 적 진영의 **오버월드 정책** (전투 안쪽 정책은 systems/combatAi.ts).
//
// 낮: 마스터가 문헌조사(단서)를 하거나 서번트와 합류한다.
// 밤: 의도(사냥/경계/은신)를 굴리고 → 이동 → 영맥 점거 → 마력 공급.
//
// SOURCE: src/engine/intent.ts(가중치) / madEnhancement.ts(항명) / commandSeal.ts(영주 판단).
// engine 은 frozen 이라 값은 data/config/{ai,skills}.ts 로 복제해 두고 여기서 소비한다.
//
// 결정성: 모든 무작위는 인자로 받은 Rng 하나만 쓴다. 판정(굴림)은 dice.ts 를 통과해
// rollLog 에 남는다 — 정책 선택(어디로 갈까)은 굴림이 아니므로 Rng 직접 소비다.

import type { Servant } from "../../data/types";
import { AI_INFO_CAP } from "../../data/config/info";
import {
  AI_MASTER_REUNITE_DISTANCE,
  AI_RESEARCH_CHANCE,
  AI_SUPPLY_DIRECT_AFFECTION,
  AI_SUPPLY_INPUT,
  AI_SUPPLY_MIN_MANA,
  AI_SUPPLY_SKIP_NP_GAUGE,
  AI_WANDER_CHANCE,
  FORCED_HUNT_DAY,
  INTENT_WEIGHTS,
} from "../../data/config/ai";
import { AP_COSTS, AP_PER_SEGMENT } from "../../data/config/map";
import {
  INDEPENDENT_ACTION_DAYS,
  INDEPENDENT_MANIFESTATION_EXTRA_DAYS,
  MAD_DISOBEY_CHANCES,
} from "../../data/config/skills";
import { DC_STANDARD } from "../../data/config/dice";
import { DISTRICT_BY_ID, NODE_BY_ID } from "../../data/map/fuyuki";
import type { LogEntry, NodeId } from "../base";
import type { Distance } from "../combatTypes";
import type { FactionState, Intent } from "../factionTypes";
import type { Rng } from "../rng";
import type { GameState } from "../state";
import { factionById } from "../state";
import { resolveRollNow } from "../dice";
import { profileOf } from "../systems/combatMath";
import type { SkillPrefixes } from "../systems/classSkillFx";
import { findClassSkillRank } from "../systems/classSkillFx";
import { addClue, getIntel, nextMissingAxis } from "../systems/intel";
import {
  applyMove,
  applyOccupyLeyline,
  districtOf,
  leylineLevel,
  mapRuntime,
  moveCost,
  nodeDistance,
  reachableNodes,
} from "../systems/movement";
import { resolveAISupply } from "./manaReducer";

// ─────────────────────────────── 소도구 ───────────────────────────────

function servantOfFaction(state: GameState, faction: FactionState): Servant | null {
  return state.servantMap[faction.servantId] ?? null;
}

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

export function ridingScoreOf(servant: Servant | null, prefixes?: SkillPrefixes): number {
  if (!servant || !prefixes) return 0;
  return findClassSkillRank(servant, prefixes.riding)?.score ?? 0;
}

/** 노드의 은폐 적합도 (노드 보정 + 구역 은폐 보정) */
function concealScore(node: NodeId): number {
  const nodeMod = NODE_BY_ID.get(node)?.concealMod ?? 0;
  const district = districtOf(node);
  const districtMod = (district && DISTRICT_BY_ID.get(district)?.stealthMod) ?? 0;
  return nodeMod + districtMod;
}

// ─────────────────────────────── 의도 (INTENT) ───────────────────────────────

/** SOURCE: engine/intent.ts rollIntent — 전역 난수 대신 시드 RNG 를 쓴다. */
export function rollIntent(rng: Rng, servant: Servant | null, day: number): Intent {
  if (day >= FORCED_HUNT_DAY) return "hunt";
  const weights = (servant && INTENT_WEIGHTS[servant.class]) ?? [40, 40, 20];
  const [hunt, guard] = weights;
  const roll = rng.next() * 100;
  if (roll < hunt) return "hunt";
  if (roll < hunt + guard) return "guard";
  return "hide";
}

/** 광화 항명 (SOURCE: engine/madEnhancement.ts) — 명령을 무시하고 사냥에 나선다. */
export function rollMadDisobey(
  rng: Rng,
  servant: Servant | null,
  prefixes: SkillPrefixes | undefined,
  intent: Intent,
): boolean {
  if (!servant || !prefixes || intent === "hunt") return false;
  const found = findClassSkillRank(servant, prefixes.madEnhancement);
  if (!found) return false;
  const chance = MAD_DISOBEY_CHANCES[found.rank] ?? 0;
  return chance > 0 && rng.next() < chance;
}

/** 생존 AI 전 진영의 의도를 굴린다 (플레이어 의도는 setIntent 액션이 담당). */
export function rollAiIntents(
  state: GameState,
  rng: Rng,
  prefixes?: SkillPrefixes,
): GameState {
  let next = state;

  for (const faction of state.factions) {
    if (faction.isPlayer || !faction.servantAlive) continue;
    const servant = servantOfFaction(next, faction);
    let intent = rollIntent(rng, servant, next.day);

    if (rollMadDisobey(rng, servant, prefixes, intent)) {
      intent = "hunt";
      next = withLog(
        next,
        logEntry(next, "log.ai.madDisobey", { factionId: faction.id, intent }, { A: faction.servantId }),
      );
    }

    next = {
      ...next,
      factions: next.factions.map((f) => (f.id === faction.id ? { ...f, intent } : f)),
    };
  }

  return next;
}

// ─────────────────────────────── 이동 목표 선정 ───────────────────────────────

/** 이 AI 가 아는 적 위치 중 가장 가까운 것 (INFO 행렬 기반 — 커닝 없음) */
function knownTargetNode(state: GameState, faction: FactionState): NodeId | null {
  if (!state.intel) return null;
  let best: NodeId | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const other of state.factions) {
    if (other.id === faction.id || !other.servantAlive) continue;
    const intel = getIntel(state.intel, faction.id, other.id);
    if (!intel.lastKnownNode) continue;
    const distance = nodeDistance(faction.servantNode, intel.lastKnownNode);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = intel.lastKnownNode;
    }
  }
  return best;
}

/** AP 안에서 갈 수 있는 노드들 */
function affordableNodes(from: NodeId, ap: number): NodeId[] {
  return reachableNodes(from, { crossRiver: true }).filter((node) => moveCost(from, node) <= ap);
}

function pickHuntNode(state: GameState, faction: FactionState, rng: Rng, ap: number): NodeId | null {
  const target = knownTargetNode(state, faction);
  const options = affordableNodes(faction.servantNode, ap);
  if (options.length === 0) return null;

  if (!target) {
    return rng.next() < AI_WANDER_CHANCE ? rng.pick(options) : null;
  }

  let best: NodeId | null = null;
  let bestDistance = nodeDistance(faction.servantNode, target);
  for (const node of options) {
    const distance = nodeDistance(node, target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = node;
    }
  }
  return best;
}

function pickHideNode(faction: FactionState, ap: number): NodeId | null {
  const options = affordableNodes(faction.servantNode, ap);
  let best: NodeId | null = null;
  let bestScore = concealScore(faction.servantNode);
  for (const node of options) {
    const score = concealScore(node);
    if (score > bestScore) {
      bestScore = score;
      best = node;
    }
  }
  return best;
}

function pickGuardNode(state: GameState, faction: FactionState, ap: number): NodeId | null {
  const runtime = mapRuntime(state);
  if (leylineLevel(runtime, faction.servantNode) > 0) return null;

  let best: NodeId | null = null;
  let bestLevel = 0;
  for (const node of affordableNodes(faction.servantNode, ap)) {
    const level = leylineLevel(runtime, node);
    const owner = runtime.leylineOccupants[node];
    if (level > bestLevel && owner === undefined) {
      bestLevel = level;
      best = node;
    }
  }
  return best;
}

// ─────────────────────────────── 밤 (서번트 행동) ───────────────────────────────

/**
 * AI 진영들의 밤 행동. **state.ap 는 호출자가 복원한다** —
 * 여기서는 진영마다 자기 예산으로 갈아끼우며 기존 맵/마력 리듀서를 그대로 재사용한다
 * (AP 검증·로그가 플레이어 경로와 완전히 같은 코드를 타게 하기 위함).
 */
export function runAiNight(state: GameState, rng: Rng, prefixes?: SkillPrefixes): GameState {
  const playerAp = state.ap;
  let next = state;

  for (const snapshot of state.factions) {
    if (snapshot.isPlayer || !snapshot.servantAlive) continue;

    const penalized = next.manaRuntime?.apPenaltyNextNight.includes(snapshot.id) === true;
    next = { ...next, ap: Math.max(0, AP_PER_SEGMENT - (penalized ? 1 : 0)) };

    const faction = factionById(next, snapshot.id);
    if (!faction) continue;
    const servant = servantOfFaction(next, faction);
    const riding = ridingScoreOf(servant, prefixes);

    // ① 이동
    const destination =
      faction.intent === "hunt"
        ? pickHuntNode(next, faction, rng, next.ap)
        : faction.intent === "hide"
          ? pickHideNode(faction, next.ap)
          : pickGuardNode(next, faction, next.ap);

    if (destination) {
      next = applyMove(next, { type: "moveServant", factionId: faction.id, to: destination }, riding);
    }

    // ② 영맥 점거 (기회주의)
    const moved = factionById(next, snapshot.id);
    if (moved) {
      const runtime = mapRuntime(next);
      const level = leylineLevel(runtime, moved.servantNode);
      if (
        level > 0 &&
        runtime.leylineOccupants[moved.servantNode] !== moved.id &&
        next.ap >= AP_COSTS.occupyLeyline
      ) {
        next = applyOccupyLeyline(next, {
          type: "occupyLeyline",
          factionId: moved.id,
          node: moved.servantNode,
        });
      }
    }

    // ③ 마력 공급
    const supplier = factionById(next, snapshot.id);
    if (
      supplier &&
      supplier.masterAlive &&
      next.ap >= 1 &&
      supplier.mana >= AI_SUPPLY_MIN_MANA &&
      supplier.npGauge < AI_SUPPLY_SKIP_NP_GAUGE
    ) {
      const method = supplier.affection >= AI_SUPPLY_DIRECT_AFFECTION ? "direct" : "ritual";
      next = resolveAISupply(next, rng, supplier.id, method, AI_SUPPLY_INPUT);
    }
  }

  return { ...next, ap: playerAp };
}

// ─────────────────────────────── 낮 (마스터 행동) ───────────────────────────────

/**
 * AI 마스터의 낮 행동 — 문헌조사(단서 획득) 또는 서번트와 합류.
 * 조사 성공은 곧 AI 의 정보 보정이지만 effectiveInfoBonus 가 AI_INFO_CAP(+2)로 눌러 주므로
 * 주인공 보정(INFO-06)은 자동으로 유지된다.
 */
export function runAiDay(state: GameState, rng: Rng, prefixes?: SkillPrefixes): GameState {
  // prefixes 는 시그니처 호환을 위해 유지한다 (AI 낮 행동은 아직 클래스 스킬을 보지 않는다).
  void prefixes;
  const playerAp = state.ap;
  let next = state;

  for (const snapshot of state.factions) {
    if (snapshot.isPlayer || !snapshot.masterAlive) continue;

    next = { ...next, ap: AP_PER_SEGMENT };
    const faction = factionById(next, snapshot.id);
    if (!faction) continue;

    // 서번트와 너무 멀면 합류를 우선한다 (참수 리스크 회피)
    const separation = nodeDistance(faction.masterNode, faction.servantNode);
    if (Number.isFinite(separation) && separation >= AI_MASTER_REUNITE_DISTANCE) {
      const options = affordableNodes(faction.masterNode, next.ap);
      let best: NodeId | null = null;
      let bestDistance = separation;
      for (const node of options) {
        const distance = nodeDistance(node, faction.servantNode);
        if (distance < bestDistance) {
          bestDistance = distance;
          best = node;
        }
      }
      if (best) {
        next = applyMove(next, { type: "moveMaster", factionId: faction.id, to: best }, 0);
      }
    }

    // 문헌조사
    if (next.ap >= AP_COSTS.research && rng.next() < AI_RESEARCH_CHANCE) {
      next = runAiResearch(next, rng, faction.id);
    }
  }

  return { ...next, ap: playerAp };
}

/** AI 문헌조사 1회 — 무작위 생존 대상에 대해 즉시 판정한다(인라인, DICE-06). */
export function runAiResearch(state: GameState, rng: Rng, factionId: number): GameState {
  const faction = factionById(state, factionId);
  if (!faction || !state.intel) return state;

  const targets = state.factions.filter((f) => f.id !== factionId && f.servantAlive);
  if (targets.length === 0) return state;
  const target = rng.pick(targets);

  const separated = faction.masterNode !== faction.servantNode;
  const spent: GameState = { ...state, ap: Math.max(0, state.ap - AP_COSTS.research) };

  const rolled = resolveRollNow(
    spent,
    {
      mods: [
        { key: "mod.stat.aptitude", kind: "stat", value: 1.5 },
        ...(separated
          ? [{ key: "mod.situation.separated", kind: "situation" as const, value: 3 }]
          : []),
      ],
      dc: DC_STANDARD,
    },
    { actorFactionId: factionId, purposeKey: "roll.purpose.research", hideMods: true },
  );

  const success =
    rolled.record.result.outcome === "success" || rolled.record.result.outcome === "critSuccess";
  if (!success) return rolled.state;

  const intel = getIntel(rolled.state.intel ?? {}, factionId, target.id);
  const axis = nextMissingAxis(intel, ["origin", "gender", "weapon", "trait"]);
  if (!axis) return rolled.state;

  const added = addClue(rolled.state.intel ?? {}, factionId, target.id, axis);
  // AI 는 이미 AI_INFO_CAP 로 눌리므로 단서가 넘쳐도 판정 이득은 +2 를 넘지 않는다.
  void AI_INFO_CAP;
  return { ...rolled.state, intel: added.matrix };
}

// ─────────────────────────────── 조우/참수 판단 ───────────────────────────────

/** CBT-23: 일방 발견한 AI 는 자기 클래스 최적 간합의 중앙을 고른다. */
export function aiPreferredDistance(state: GameState, factionId: number): Distance {
  const faction = factionById(state, factionId);
  const servant = faction ? servantOfFaction(state, faction) : null;
  const profile = profileOf(servant);
  const mid = Math.round((profile.optimal[0] + profile.optimal[1]) / 2);
  return Math.max(0, Math.min(4, mid)) as Distance;
}

/** 발견한 AI 가 실제로 덤빌 것인가 (사냥 의도이거나 강제 사냥일 시점) */
export function aiEngages(state: GameState, factionId: number): boolean {
  const faction = factionById(state, factionId);
  if (!faction || !faction.servantAlive) return false;
  return faction.intent === "hunt" || state.day >= FORCED_HUNT_DAY;
}

/**
 * MAP-09 참수 대응 (AI 마스터). 영주가 남아 있으면 서번트를 불러 목을 지킨다.
 * SOURCE: engine/commandSeal.ts decideAISealUse 의 "궁지 = 영주" 임계 정신.
 */
export function aiUsesBeheadSeal(state: GameState, factionId: number): boolean {
  const faction = factionById(state, factionId);
  if (!faction) return false;
  return faction.commandSeals > 0 && faction.servantAlive;
}

/**
 * 마스터가 죽은 진영의 서번트 잔존 일수 (MAP-10 "단독행동 카운트다운").
 * SOURCE: data/config/skills.ts INDEPENDENT_ACTION_DAYS (구 engine/config.ts 복제).
 */
export function independentActionDaysOf(
  servant: Servant | null,
  prefixes?: SkillPrefixes,
): number {
  if (!servant || !prefixes) return 1;
  const action = findClassSkillRank(servant, prefixes.independentAction);
  const manifestation = findClassSkillRank(servant, prefixes.independentManifestation);
  const base = action ? (INDEPENDENT_ACTION_DAYS[action.rank] ?? 1) : 1;
  return base + (manifestation ? INDEPENDENT_MANIFESTATION_EXTRA_DAYS : 0);
}
