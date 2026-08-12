// OWNED BY T10 (통합) — 밤 해석 파이프라인: **AI 행동 → 시야 → 조우 → 전투 진입**.
//
// 스펙 §3 (동시 해석) / §9.3 MAP-05·06 (시야) / §7.7 CBT-23 (조우 초기 거리 = 정보의 보상)
//      / §9.4 MAP-08·09·10 (분리 운용 · 참수).
//
// ── 파이프라인 (endSegment@nightActions 이 진입점) ───────────────────────────
//   ① AI 의도 굴림 + AI 밤 행동(이동/영맥/공급)
//   ② 시야 판정 (systems/vision.runVisionPhase) — 스킬 보정은 T9 mapSkillBonuses 로 주입
//   ③ 발견 결과 → 정보 갱신 (lastKnown / 근거리 목격 = 성별 단서)
//   ④ 참수 검사 (양방향)
//   ⑤ AI vs AI 조우 → runAutoCombat 헤드리스 즉시 해석
//   ⑥ 플레이어 관여 조우 → 큐에 쌓고 encounterPrompt 로 넘긴다
//   ⑦ 큐가 비면 endgame.enterNightEnd
//
// 플레이어 판정 주의: 시야 대항은 **인라인 해석**이다(운명점 재굴림 없음). 한 밤에 최대
// 6쌍 × 2방향의 굴림이 한꺼번에 나오므로 매 굴림마다 파킹하면 밤이 끝나지 않는다.
// 대신 굴림은 전부 rollLog 에 남아 기록서/리플레이에서 확인 가능하다 [R1 결정].

import { ATTUNE_VULNERABLE_DETECT_BONUS } from "../../data/config/mana";
import { AUTO_DETECT_RANGE } from "../../data/config/map";
import type { NodeId } from "../base";
import type { Distance } from "../combatTypes";
import type { PendingEncounter } from "../operationsTypes";
import type { GameState } from "../state";
import { factionById, playerFaction, updateFaction } from "../state";
import type { SkillPrefixes } from "../systems/classSkillFx";
import { mapSkillBonuses } from "../systems/classSkillFx";
import { addClue, getIntel, grantTrueNameToAll, updateLastKnown } from "../systems/intel";
import { nodeDistance } from "../systems/movement";
import { runAutoCombat } from "../systems/combatAi";
import type { EncounterSeed, VisionSkillBonus } from "../systems/vision";
import { runVisionPhase } from "../systems/vision";
import { affectionFromBattle, applyAffectionDelta, personalityOfFaction } from "../systems/affection";
import type { BattleOutcome } from "../systems/affection";
import { estimateWinRate } from "../systems/winrateEstimate";
import { infoBonus } from "../systems/intel";
import { initCombat } from "./combatReducer";
import {
  aiEngages,
  aiPreferredDistance,
  aiUsesBeheadSeal,
  rollAiIntents,
  runAiNight,
} from "./aiTurn";
import {
  enterNightEnd,
  killMaster,
  logOf,
  opsOf,
  pushLog,
  withOps,
  withStateRng,
} from "./endgame";

// ─────────────────────────────── 시야 스킬 보정 ───────────────────────────────

/**
 * 진영별 은폐/발견/시야 보정. prefixes(지역화 스킬 접두사)가 없으면 스킬 탐지를 건너뛴다
 * — core 는 스킬명을 스스로 해석하지 않는다(주입 패턴).
 * 동조(attune) 공급을 한 진영은 그날 밤 은폐가 무너진다 (MANA-04).
 */
export function buildVisionBonuses(
  state: GameState,
  prefixes?: SkillPrefixes,
): Record<number, VisionSkillBonus> {
  const bonuses: Record<number, VisionSkillBonus> = {};
  const vulnerable = state.manaRuntime?.vulnerableTonight ?? [];

  for (const faction of state.factions) {
    if (!faction.servantAlive) continue;
    const servant = state.servantMap[faction.servantId];
    const base =
      servant && prefixes
        ? mapSkillBonuses(servant, prefixes)
        : { conceal: 0, detect: 0, vision: 0, move: 0 };

    bonuses[faction.id] = {
      conceal: base.conceal - (vulnerable.includes(faction.id) ? ATTUNE_VULNERABLE_DETECT_BONUS : 0),
      detect: base.detect,
      visionBonus: base.vision,
    };
  }

  return bonuses;
}

// ─────────────────────────────── 정보 갱신 ───────────────────────────────

function applySeedIntel(state: GameState, seed: EncounterSeed): GameState {
  if (!state.intel) return state;
  const detector = factionById(state, seed.detectorId);
  const detected = factionById(state, seed.detectedId);
  if (!detector || !detected) return state;

  let matrix = updateLastKnown(state.intel, seed.detectorId, seed.detectedId, seed.node, state.day);
  if (seed.mutual) {
    matrix = updateLastKnown(
      matrix,
      seed.detectedId,
      seed.detectorId,
      detector.servantNode,
      state.day,
    );
  }

  // 근거리 목격 → 성별 단서 (INFO-01 획득 경로)
  const distance = nodeDistance(detector.servantNode, detected.servantNode);
  if (distance <= AUTO_DETECT_RANGE) {
    matrix = addClue(matrix, seed.detectorId, seed.detectedId, "gender").matrix;
    if (seed.mutual) matrix = addClue(matrix, seed.detectedId, seed.detectorId, "gender").matrix;
  }

  return { ...state, intel: matrix };
}

/** 전투 진입 = 무장을 봤다 (INFO-01 자동 획득) */
function grantMutualWeaponClue(state: GameState, a: number, b: number): GameState {
  if (!state.intel) return state;
  let matrix = addClue(state.intel, a, b, "weapon").matrix;
  matrix = addClue(matrix, b, a, "weapon").matrix;
  return { ...state, intel: matrix };
}

// ─────────────────────────────── 조우 씨앗 → 큐 ───────────────────────────────

function toPendingEncounter(
  state: GameState,
  playerId: number,
  seed: EncounterSeed,
): { encounter: PendingEncounter | null; passedBy: boolean } {
  const enemyId = seed.detectorId === playerId ? seed.detectedId : seed.detectorId;
  const playerDetected = seed.detectorId === playerId;
  const node = seed.node;

  if (seed.mutual) {
    return {
      encounter: {
        enemyFactionId: enemyId,
        kind: "mutual",
        node,
        chooser: null,
        enemyDistance: 2,
        canDecline: true,
      },
      passedBy: false,
    };
  }

  if (playerDetected) {
    // CBT-23: 내가 일방적으로 발견했다 → 초기 거리를 내가 고른다
    return {
      encounter: {
        enemyFactionId: enemyId,
        kind: "playerDetects",
        node,
        chooser: "player",
        enemyDistance: 2,
        canDecline: true,
      },
      passedBy: false,
    };
  }

  // 상대만 나를 봤다 — 사냥 중이면 피할 수 없다. 아니면 미행당한 채 스쳐 지나간다.
  if (!aiEngages(state, enemyId)) return { encounter: null, passedBy: true };

  return {
    encounter: {
      enemyFactionId: enemyId,
      kind: "enemyDetects",
      node,
      chooser: "enemy",
      enemyDistance: aiPreferredDistance(state, enemyId),
      canDecline: false,
    },
    passedBy: false,
  };
}

// ─────────────────────────────── AI vs AI 충돌 ───────────────────────────────

/** 헤드리스 실엔진 전투 1건. 종료 후 combat 슬롯을 비우고 페이즈를 되돌린다. */
function resolveAiClash(state: GameState, aId: number, bId: number): GameState {
  const phaseBefore = state.phase;
  const a = factionById(state, aId);
  const b = factionById(state, bId);
  if (!a || !b) return state;

  const chooserIsA = aiEngages(state, aId);
  const result = runAutoCombat(state, bId, {
    quiet: true,
    selfFactionId: aId,
    initialDistance: chooserIsA ? aiPreferredDistance(state, aId) : aiPreferredDistance(state, bId),
    chooser: chooserIsA ? "player" : "enemy",
  });

  let next: GameState = { ...result.state, combat: null, phase: phaseBefore };

  next = pushLog(
    next,
    logOf(
      next,
      "log.war.aiClash",
      {
        reason: result.summary.reason,
        turns: result.summary.turns,
        node: String(a.servantNode),
      },
      { A: a.servantId, B: b.servantId },
    ),
  );

  // 보구 개방 → 전 진영에 진명 공개 (MANA-01)
  if (next.intel) {
    let matrix = next.intel;
    for (const fired of result.summary.npFired) {
      matrix = grantTrueNameToAll(matrix, fired.factionId);
    }
    // 서로 무장은 봤다
    matrix = addClue(matrix, aId, bId, "weapon").matrix;
    matrix = addClue(matrix, bId, aId, "weapon").matrix;
    next = { ...next, intel: matrix };
  }

  for (const factionId of result.summary.eliminated) {
    const loser = factionById(next, factionId);
    if (!loser) continue;
    next = pushLog(
      next,
      logOf(next, "log.war.elimination", { factionId, cause: "aiClash" }, { A: loser.servantId }),
    );
  }

  const ops = opsOf(next);
  return withOps(next, {
    foughtTonight: [...ops.foughtTonight, aId, bId],
    nightEvents: ops.nightEvents + 1,
  });
}

// ─────────────────────────────── 참수 (MAP-08/09/10) ───────────────────────────────

/** 양방향 참수 검사. 플레이어가 위협받으면 beheadThreat 를 세운다. */
function checkBehead(state: GameState, prefixes?: SkillPrefixes): GameState {
  const player = playerFaction(state);
  if (!player) return state;
  let next = state;

  // ① 플레이어 마스터가 단독으로 노출됐는가
  if (player.masterAlive && player.masterNode !== player.servantNode) {
    const threat = next.factions.find(
      (f) =>
        !f.isPlayer &&
        f.servantAlive &&
        f.servantNode === player.masterNode &&
        aiEngages(next, f.id),
    );
    if (threat) {
      const ops = opsOf(next);
      const workshop = ops.workshopLevel[player.id] ?? 0;

      // 공방 강화가 남아 있으면 결계가 1회 버텨준다 (영주를 아낄 수 있다)
      if (workshop > 0) {
        next = withOps(next, {
          workshopLevel: { ...ops.workshopLevel, [player.id]: workshop - 1 },
          nightEvents: ops.nightEvents + 1,
        });
        next = pushLog(
          next,
          logOf(
            next,
            "log.ops.workshopHeld",
            { factionId: threat.id, level: workshop - 1 },
            { B: threat.servantId },
          ),
        );
      } else {
        next = withOps(next, { beheadThreat: threat.id, nightEvents: ops.nightEvents + 1 });
        next = pushLog(
          next,
          logOf(
            next,
            "log.war.behead.threat",
            { factionId: threat.id, node: String(player.masterNode) },
            { B: threat.servantId },
          ),
        );
      }
    }
  }

  // ② 플레이어가 적 마스터의 목을 노리는가 (MAP-10 — 사냥 의도일 때만)
  if (player.servantAlive && player.intent === "hunt") {
    const victim = next.factions.find(
      (f) =>
        !f.isPlayer &&
        f.masterAlive &&
        f.masterNode === player.servantNode &&
        f.masterNode !== f.servantNode,
    );
    if (victim) {
      next = resolveEnemyBeheadAttempt(next, victim.id, prefixes);
    }
  }

  return next;
}

/** 적 마스터를 잡았다 — 적 AI 는 영주로 서번트를 부르거나(조우 발생) 죽는다. */
function resolveEnemyBeheadAttempt(
  state: GameState,
  victimId: number,
  prefixes?: SkillPrefixes,
): GameState {
  const victim = factionById(state, victimId);
  const player = playerFaction(state);
  if (!victim || !player) return state;

  const ops = opsOf(state);

  if (aiUsesBeheadSeal(state, victimId)) {
    let next = updateFaction(state, victimId, {
      commandSeals: victim.commandSeals - 1,
      servantNode: victim.masterNode,
    });
    next = pushLog(
      next,
      logOf(
        next,
        "log.war.seal.summonServant",
        { factionId: victimId, seals: victim.commandSeals - 1 },
        { B: victim.servantId },
      ),
    );
    next = pushLog(
      next,
      logOf(next, "log.war.behead.sealCall", { factionId: victimId }, { B: victim.servantId }),
    );

    const encounter: PendingEncounter = {
      enemyFactionId: victimId,
      kind: "mutual",
      node: victim.masterNode,
      chooser: null,
      enemyDistance: 2,
      canDecline: true,
      fromBehead: true,
    };
    return withOps(next, {
      pendingEncounters: [encounter, ...opsOf(next).pendingEncounters],
      nightEvents: opsOf(next).nightEvents + 1,
    });
  }

  // 영주가 없다 — 마스터는 죽는다 (정식 승리 경로)
  let next = killMaster(state, victimId, "behead", prefixes);
  next = pushLog(
    next,
    logOf(
      next,
      "log.war.behead.masterSlain",
      { factionId: victimId },
      { A: player.servantId, B: victim.servantId },
    ),
  );
  return withOps(next, { nightEvents: ops.nightEvents + 1 });
}

// ─────────────────────────────── 해석 파이프라인 ───────────────────────────────

/** 밤 행동이 끝났다 — 전 진영 동시 해석을 시작한다. */
export function runNightResolution(state: GameState, prefixes?: SkillPrefixes): GameState {
  // ① AI 의도 + 밤 행동
  let next = withStateRng(state, (rng, s) => runAiNight(rollAiIntents(s, rng, prefixes), rng, prefixes));

  // ② 시야
  const vision = runVisionPhase(next, buildVisionBonuses(next, prefixes));
  next = vision.state;

  // ③ 정보 갱신
  for (const seed of vision.encounters) next = applySeedIntel(next, seed);

  // ④ 참수 (양방향)
  next = checkBehead(next, prefixes);

  const player = playerFaction(next);
  if (!player) return enterNightEnd(next, prefixes);

  // ⑤ AI vs AI + ⑥ 플레이어 조우 큐
  const queued: PendingEncounter[] = [...opsOf(next).pendingEncounters];

  for (const seed of vision.encounters) {
    const involvesPlayer = seed.detectorId === player.id || seed.detectedId === player.id;

    if (involvesPlayer) {
      const { encounter, passedBy } = toPendingEncounter(next, player.id, seed);
      if (encounter) {
        if (!queued.some((q) => q.enemyFactionId === encounter.enemyFactionId)) queued.push(encounter);
      } else if (passedBy) {
        const enemyId = seed.detectorId === player.id ? seed.detectedId : seed.detectorId;
        const enemy = factionById(next, enemyId);
        next = pushLog(
          next,
          logOf(
            next,
            "log.war.encounter.passedBy",
            { factionId: enemyId },
            enemy ? { B: enemy.servantId } : undefined,
          ),
        );
      }
      continue;
    }

    // AI vs AI — 한쪽이라도 사냥 중이어야 붙는다. 1진영 1전투.
    const ops = opsOf(next);
    if (ops.foughtTonight.includes(seed.detectorId) || ops.foughtTonight.includes(seed.detectedId)) {
      continue;
    }
    const a = factionById(next, seed.detectorId);
    const b = factionById(next, seed.detectedId);
    if (!a?.servantAlive || !b?.servantAlive) continue;
    if (!aiEngages(next, seed.detectorId) && !(seed.mutual && aiEngages(next, seed.detectedId))) {
      continue;
    }
    next = resolveAiClash(next, seed.detectorId, seed.detectedId);
  }

  // 매복 (MAP-11) — 설치 노드를 지나가는 자는 무조건 걸린다. 매복자가 간합을 고른다.
  for (const ambush of opsOf(next).ambushes) {
    if (ambush.factionId !== player.id) continue;
    for (const enemy of next.factions) {
      if (enemy.isPlayer || !enemy.servantAlive) continue;
      if (enemy.servantNode !== ambush.node) continue;
      if (queued.some((q) => q.enemyFactionId === enemy.id)) continue;
      queued.push({
        enemyFactionId: enemy.id,
        kind: "playerDetects",
        node: ambush.node,
        chooser: "player",
        enemyDistance: 2,
        canDecline: true,
      });
      next = pushLog(
        next,
        logOf(next, "log.ops.ambush.sprung", { factionId: enemy.id, node: String(ambush.node) }, { B: enemy.servantId }),
      );
    }
  }

  next = withOps(next, { pendingEncounters: queued });
  return continueResolution(next, prefixes);
}

/**
 * 해석 재개 지점 — 참수 프롬프트 → 조우 큐 → 밤 종료 순서.
 * 전투가 끝날 때마다(finalizeCombat) 다시 이 함수로 돌아온다.
 */
export function continueResolution(state: GameState, prefixes?: SkillPrefixes): GameState {
  const ops = opsOf(state);

  if (ops.beheadThreat !== null) return { ...state, phase: "beheadPrompt" };
  if (ops.pendingEncounters.length > 0) return { ...state, phase: "encounterPrompt" };
  return enterNightEnd(state, prefixes);
}

// ─────────────────────────────── 전투 진입/퇴장 ───────────────────────────────

function startEncounterCombat(
  state: GameState,
  encounter: PendingEncounter,
  distance: Distance,
): GameState {
  const player = playerFaction(state);
  const enemy = factionById(state, encounter.enemyFactionId);
  if (!player || !enemy) return state;

  let next = grantMutualWeaponClue(state, player.id, enemy.id);
  const ops = opsOf(next);
  next = withOps(next, {
    activeEncounter: encounter,
    pendingEncounters: ops.pendingEncounters.filter(
      (q) => q.enemyFactionId !== encounter.enemyFactionId,
    ),
    foughtTonight: [...ops.foughtTonight, player.id, enemy.id],
    nightEvents: ops.nightEvents + 1,
  });

  next = pushLog(
    next,
    logOf(
      next,
      "log.war.encounter.engage",
      { factionId: enemy.id, distance, chooser: encounter.chooser ?? "none", kind: encounter.kind },
      { A: player.servantId, B: enemy.servantId },
    ),
  );

  return initCombat(next, {
    enemyFactionId: enemy.id,
    initialDistance: distance,
    chooser: encounter.chooser,
  });
}

/** 조우 수락 — chooser 가 플레이어면 initialDistance 를 그대로 쓴다 (CBT-23). */
export function handleAcceptEncounter(
  state: GameState,
  seedIndex: number,
  initialDistance?: Distance,
): GameState {
  if (state.phase !== "encounterPrompt") return state;
  const ops = opsOf(state);
  const encounter = ops.pendingEncounters[seedIndex];
  if (!encounter) return state;

  const distance: Distance =
    encounter.chooser === "player" ? (initialDistance ?? 2) : encounter.enemyDistance;

  return startEncounterCombat(state, encounter, distance);
}

/** 조우 회피 — 상대가 나를 보고 사냥 중이면 회피는 성립하지 않는다. */
export function handleDeclineEncounter(
  state: GameState,
  seedIndex: number,
  prefixes?: SkillPrefixes,
): GameState {
  if (state.phase !== "encounterPrompt") return state;
  const ops = opsOf(state);
  const encounter = ops.pendingEncounters[seedIndex];
  if (!encounter) return state;

  const forced =
    !encounter.canDecline ||
    (encounter.kind !== "playerDetects" && aiEngages(state, encounter.enemyFactionId));

  if (forced) {
    const next = pushLog(
      state,
      logOf(state, "log.war.encounter.forced", { factionId: encounter.enemyFactionId }),
    );
    return startEncounterCombat(next, encounter, encounter.enemyDistance);
  }

  const enemy = factionById(state, encounter.enemyFactionId);
  let next = withOps(state, {
    pendingEncounters: ops.pendingEncounters.filter((_, index) => index !== seedIndex),
  });
  next = pushLog(
    next,
    logOf(
      next,
      "log.war.encounter.avoided",
      { factionId: encounter.enemyFactionId },
      enemy ? { B: enemy.servantId } : undefined,
    ),
  );
  return continueResolution(next, prefixes);
}

// ─────────────────────────────── 참수 결단 ───────────────────────────────

/** MAP-09: 영주 1획으로 서번트를 부르거나, 마스터가 죽는다. */
export function handleBeheadDecision(
  state: GameState,
  useSeal: boolean,
  prefixes?: SkillPrefixes,
): GameState {
  if (state.phase !== "beheadPrompt") return state;
  const ops = opsOf(state);
  const threatId = ops.beheadThreat;
  const player = playerFaction(state);
  if (threatId === null || !player) return state;

  const threat = factionById(state, threatId);
  if (!threat) return withOps(state, { beheadThreat: null });

  if (useSeal && player.commandSeals > 0) {
    let next = updateFaction(state, player.id, {
      commandSeals: player.commandSeals - 1,
      servantNode: player.masterNode,
    });
    next = pushLog(
      next,
      logOf(
        next,
        "log.war.seal.summonServant",
        { seals: player.commandSeals - 1, sealNumber: 4 - player.commandSeals },
        { A: player.servantId },
      ),
    );
    next = pushLog(
      next,
      logOf(next, "log.war.behead.sealCall", { factionId: threatId }, { B: threat.servantId }),
    );
    next = withOps(next, { beheadThreat: null });

    // 불려온 서번트는 적이 고른 간합에서 싸우게 된다 (기습당한 쪽의 대가)
    return startEncounterCombat(
      next,
      {
        enemyFactionId: threatId,
        kind: "enemyDetects",
        node: player.masterNode,
        chooser: "enemy",
        enemyDistance: aiPreferredDistance(next, threatId),
        canDecline: false,
        fromBehead: true,
      },
      aiPreferredDistance(next, threatId),
    );
  }

  // 영주를 쓰지 않았다 — 마스터가 죽는다 (게임 오버)
  let next = killMaster(state, player.id, "behead", prefixes);
  next = pushLog(
    next,
    logOf(
      next,
      "log.war.behead.masterSlain",
      { factionId: player.id },
      { A: player.servantId, B: threat.servantId },
    ),
  );
  next = withOps(next, { beheadThreat: null });
  return continueResolution(next, prefixes);
}

// ─────────────────────────────── 전투 종료 정산 ───────────────────────────────

function battleOutcomeOf(reason: string): BattleOutcome {
  switch (reason) {
    case "playerWin":
      return "win";
    case "enemyWin":
      return "loss";
    case "playerEscaped":
      return "escape";
    default:
      return "draw";
  }
}

/** 열세였는가 (친밀도 정산용 — 정보 보정 포함 승률 추정) */
function wasDisadvantaged(state: GameState, playerId: number, enemyId: number): boolean {
  const player = factionById(state, playerId);
  const enemy = factionById(state, enemyId);
  if (!player || !enemy || !state.intel) return false;
  const mine = state.servantMap[player.servantId];
  const theirs = state.servantMap[enemy.servantId];
  if (!mine || !theirs) return false;
  const bonus = infoBonus(getIntel(state.intel, playerId, enemyId));
  return estimateWinRate(mine, theirs, bonus) < 0.45;
}

/**
 * combatEnd → 오버월드 복귀. 전투 도메인이 세운 결과(생존/이탈 페널티/NP 게이지)는
 * endCombat 이 이미 진영 상태에 되썼으므로 여기서는 **오버월드 정산**만 한다:
 *   결과 로그 / 격파 로그 / 보구 개방 기록 / 친밀도 / 조우 큐 재개.
 */
export function finalizeCombat(state: GameState, prefixes?: SkillPrefixes): GameState {
  const combat = state.combat;
  if (!combat || !combat.ended) return state;

  const player = factionById(state, combat.player.factionId);
  const enemy = factionById(state, combat.enemy.factionId);
  const reason = combat.ended;

  let next: GameState = { ...state, combat: null, phase: "encounterPrompt" };

  if (player && enemy) {
    next = pushLog(
      next,
      logOf(
        next,
        "log.war.combatResult",
        {
          result: reason,
          turns: combat.turn,
          playerHp: combat.player.hp,
          enemyHp: combat.enemy.hp,
        },
        { A: player.servantId, B: enemy.servantId },
      ),
    );

    if (combat.player.npUnveiled) {
      next = pushLog(next, logOf(next, "log.war.npDeploy", {}, { A: player.servantId }));
      if (next.intel) next = { ...next, intel: grantTrueNameToAll(next.intel, player.id) };
    }
    if (combat.enemy.npUnveiled) {
      next = pushLog(next, logOf(next, "log.war.npDeploy", {}, { B: enemy.servantId }));
      if (next.intel) next = { ...next, intel: grantTrueNameToAll(next.intel, enemy.id) };
    }

    if (!enemy.servantAlive) {
      next = pushLog(
        next,
        logOf(next, "log.war.elimination", { factionId: enemy.id, cause: "combat" }, { A: enemy.servantId }),
      );
    }
    if (!player.servantAlive) {
      next = pushLog(
        next,
        logOf(next, "log.war.elimination", { factionId: player.id, cause: "combat" }, { A: player.servantId }),
      );
    }

    // 친밀도 정산 (플레이어 진영에만 — AI 진영의 관계는 R1 스텁)
    if (player.isPlayer) {
      const outcome = battleOutcomeOf(reason);
      const disadvantaged = wasDisadvantaged(next, player.id, enemy.id);
      next = withStateRng(next, (rng, s) =>
        applyAffectionDelta(
          s,
          player.id,
          affectionFromBattle(rng, outcome, disadvantaged, personalityOfFaction(s, player.id)),
          `battle.${outcome}`,
        ),
      );
    }
  }

  next = withOps(next, { activeEncounter: null });
  return continueResolution(next, prefixes);
}

// 매복 노드 조회 (MAP-11 ambush) — 통과자 강제 조우 판정에 쓰인다.
export function ambushNodeOf(state: GameState, factionId: number): NodeId | null {
  const found = opsOf(state).ambushes.find((a) => a.factionId === factionId);
  return found ? found.node : null;
}
