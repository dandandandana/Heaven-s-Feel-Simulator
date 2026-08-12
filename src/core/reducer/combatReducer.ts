// OWNED BY T6/T7/T8 (전투) — **T6 = 셸 / T7 = 피해·보구·퇴장(현재 단계)**.
//
// 스펙 §7 CBT-08~CBT-23 / 플랜 §3. 리듀서 안의 전투 서브 상태머신.
//
//   combatIntro → combatActionSelect ──(판정이 필요하면)──→ diceResult(pendingRoll)
//        ↑                                    │ confirmRoll
//        └──────── 턴 종료 ←── 스텝 재개 ←────┘
//                     │ ended
//                     └──→ combatEnd
//
// ── 턴 스텝 머신 (T7) ────────────────────────────────────────────────────
//   한 턴은  [거리 대항] → [선공측 행동] → [후공측 행동] → [턴 종료]  의 스텝 열이다.
//   플레이어 판정(명중/방어/관측/행운)은 매 스텝에서 pendingRoll 로 **파킹**될 수 있고,
//   남은 스텝은 TurnContinuation 에 실려 상태와 함께 왕복한다(세이브/로드 안전).
//   인라인 경로(AI전·헤드리스·테스트)는 interactive=false 로 같은 스텝을 즉시 해석한다.
//   → 굴림 해석은 combatMath 의 순수 함수 한 벌뿐이라 두 경로가 갈라질 수 없다.
//
// ── 남은 자리 (SEAM) ─────────────────────────────────────────────────────
//   SEAM(T8) tickStatuses()      → 상태이상 7종 (CBT-19/20) / combatMath.statusMods()
//   SEAM(T8) pickEnemyCommand()  → systems/combatAi.ts 정책으로 교체
//   SEAM(T9) 스킬 스텝           → 효과 프리미티브 해석 + 마력 소모
//
// ── 오케스트레이터에게 (T7) ──────────────────────────────────────────────
//   reducer/resume.ts 의 resolvePendingRoll 스위치에 `case "luckSave":` 1줄이 필요하다.
//   추가 전까지는 config/combat.ts 의 LUCK_SAVE_INTERACTIVE=false 가 행운 세이브를
//   인라인으로 해석한다(수치 동일). 1줄이 들어오면 플래그만 true 로 뒤집으면 된다.

import type { PersonalityTag } from "../../data/servantPersonality";
import { getPersonality } from "../../data/servantPersonality";
import { canAttackAt } from "../../data/config/classes";
import {
  AUTO_COMBAT_MAX_TURNS,
  DISENGAGE_DISTANCE,
  DISENGAGE_HOLD_TURNS,
  DISTANCE_NEAR_TIE_MARGIN,
  HP_MAX,
  NP_GAUGE_FULL,
  POSTURE_BREAK_TURNS,
  PROPOSE_ENABLED,
  PROPOSE_PERSUASION_STUB,
} from "../../data/config/combat";
import { DC_STANDARD, OVERWHELM_MARGIN } from "../../data/config/dice";
import type { LogEntry } from "../base";
import type { RollModifier, RollRecord } from "../diceTypes";
import { beginRoll, resolveRollNow, statBonus } from "../dice";
import type { Rng } from "../rng";
import { makeRng } from "../rng";
import type { GameState, RollSpec } from "../state";
import { factionById, playerFaction, updateFaction } from "../state";
import {
  isPostureBroken,
  postureBreakMods,
  stanceAllowsAttack,
  stanceMods,
} from "../systems/stances";
import {
  OTHER,
  applyAttackFromRecord,
  applyEscapePenalty,
  applyLuckSaveResult,
  applyObserveFromRecord,
  attackRollSpec,
  availableNpResponses,
  clampDistance,
  cloneCombat,
  computeAttackOutcome,
  consumeCombatBuff,
  endOfTurnRegen,
  entry,
  hasStatus,
  initiativeBySpeed,
  isParked,
  observeRollMeta,
  observeRollSpec,
  pickNpResponse,
  profileOf,
  readAttackRecord,
  resolveNp,
  servantOf,
  sideOf,
  statScore,
  turnOrder,
  withCombat,
} from "../systems/combatMath";
import type { Side } from "../systems/combatMath";
// SEAM(T8): 상태이상(CBT-19/20) + 전투 AI 정책. T6의 pickEnemyCommand 플레이스홀더는
// systems/combatAi.pickCombatCommand 로 교체됐다(파일 하단 참고).
import {
  applyStatusToSide,
  bleedOnEvent,
  downgradeDazedRecord,
  forcedMove,
  statusRollMods,
  tickStatuses,
} from "../systems/statuses";
import {
  CASTER_HIT_INFLICT_CURSE_STACKS,
  CASTER_HIT_INFLICT_CURSE_TURNS,
  CRIT_INFLICT_BLEED_STACKS,
  CRIT_INFLICT_BLEED_TURNS,
} from "../../data/config/statuses";
import { pickCombatCommand } from "../systems/combatAi";
import type {
  CombatAction,
  CombatCommand,
  CombatResume,
  CombatState,
  CombatantState,
  Distance,
  DistanceMove,
  NpResponse,
  NpResponseResolved,
  Stance,
  TurnContinuation,
} from "../combatTypes";

// 셸이 T6 시절 노출하던 술어 — 소유는 combatMath 로 옮겼다.
export { hasStatus };

// ─────────────────────────────── 소도구 ───────────────────────────────

function pushLog(state: GameState, ...entries: LogEntry[]): GameState {
  if (entries.length === 0) return state;
  return { ...state, log: [...state.log, ...entries] };
}

function isPlayerSide(state: GameState, combat: CombatState, side: Side): boolean {
  return factionById(state, sideOf(combat, side).factionId)?.isPlayer === true;
}

function commandFor(cont: TurnContinuation, side: Side): CombatCommand {
  return side === "player" ? cont.playerCommand : cont.enemyCommand;
}

/**
 * 정책(AI 커맨드 선택)용 난수.
 * 주입 rng 가 있으면 그것만 쓰고 state.rng 는 건드리지 않는다 (헤드리스 하네스용).
 * 없으면 state.rng 에서 파생해 반드시 되돌려 쓴다 — 결정성 유지.
 * NOTE: 실제 **판정**은 언제나 dice.ts(beginRoll/resolveRollNow)가 state.rng 로 굴린다.
 */
function policyRng(
  state: GameState,
  injected?: Rng,
): { rng: Rng; commit: (s: GameState) => GameState } {
  if (injected) return { rng: injected, commit: (s) => s };
  const rng = makeRng(state.rng);
  return { rng, commit: (s) => ({ ...s, rng: rng.state() }) };
}

// ─────────────────────────────── 전투 개시 ───────────────────────────────

export interface InitCombatOptions {
  enemyFactionId: number;
  /** CBT-23: 발견 판정의 결과로 정해진 초기 거리 */
  initialDistance: Distance;
  /** 초기 거리를 고른 측 (서로 모르면 null = 중립 2) */
  chooser: Side | null;
  playerStance?: Stance;
  /**
   * T10: "player" 슬롯에 앉힐 진영. 미지정 시 실제 플레이어 진영.
   * AI vs AI 헤드리스 전투(runAutoCombat)는 여기에 AI 진영을 넣어 같은 셸을 재사용한다 —
   * isPlayer 는 FactionState 가 들고 있으므로 파킹/보정 은닉은 자동으로 올바르게 갈린다.
   */
  selfFactionId?: number;
}

function mkCombatant(factionId: number, npGauge: number, stance: Stance): CombatantState {
  return {
    factionId,
    // R1 기본값: HP는 전투마다 만피 (전투 간 이월 없음). 이월이 필요해지면 여기 한 줄.
    hp: HP_MAX,
    npGauge,
    stance,
    statuses: [],
    npUnveiled: false,
    postureBrokenTurns: 0,
    luckSaveUsed: false,
    distanceHeld4: 0,
  };
}

/**
 * 조우 → 전투 진입. FactionState 에서 npGauge 만 이월한다 (MANA-01).
 * INTEGRATION(orchestrator): 호출자(T10 encounter)는 initialDistance/chooser 를
 * MAP-05 발견 판정 결과(CBT-23 표)에서 계산해 넘긴다.
 */
export function initCombat(state: GameState, opts: InitCombatOptions): GameState {
  const player =
    opts.selfFactionId !== undefined
      ? factionById(state, opts.selfFactionId)
      : playerFaction(state);
  const enemy = factionById(state, opts.enemyFactionId);
  if (!player || !enemy || player.id === enemy.id) return state;

  const combat: CombatState = {
    turn: 1,
    distance: clampDistance(opts.initialDistance),
    player: mkCombatant(player.id, player.npGauge, opts.playerStance ?? "offense"),
    enemy: mkCombatant(enemy.id, enemy.npGauge, "offense"),
    pendingNp: null,
    truce: false,
    ended: null,
    initialDistanceChooser: opts.chooser,
    initiative: "player",
  };
  combat.initiative = initiativeBySpeed(state, combat);

  const intro = entry(
    state,
    "log.combat.begin",
    { distance: combat.distance, chooser: opts.chooser ?? "none" },
    { A: player.servantId, B: enemy.servantId },
  );

  return { ...state, combat, phase: "combatIntro", log: [...state.log, intro] };
}

/** combatIntro → combatActionSelect (UI가 인트로 연출을 끝냈을 때) */
export function startCombatActions(state: GameState): GameState {
  if (!state.combat || state.combat.ended) return state;
  if (state.phase !== "combatIntro") return state;
  return { ...state, phase: "combatActionSelect" };
}

// ─────────────────────────── 커맨드 검증 (CBT-11/15) ───────────────────────────

export type CommandValidation = { ok: true } | { ok: false; reasonKey: string };

const OK: CommandValidation = { ok: true };
function reject(reasonKey: string): CommandValidation {
  return { ok: false, reasonKey };
}

/**
 * 플레이어 입력의 합법성. **UI 게이트용** — AI 커맨드는 여기를 타지 않고,
 * 해석 단계에서 "간합 밖이면 헛손질"로 처리된다(로그가 남아 학습이 된다).
 */
export function validateCommand(state: GameState, command: CombatCommand): CommandValidation {
  const combat = state.combat;
  if (!combat) return reject("combat.reject.noCombat");
  if (combat.ended) return reject("combat.reject.ended");

  const me = combat.player;
  const servant = servantOf(state, me.factionId);
  const profile = profileOf(servant);

  switch (command.kind) {
    case "attack": {
      if (!stanceAllowsAttack(me.stance)) return reject("combat.reject.observeStance");
      if (!canAttackAt(profile, combat.distance)) return reject("combat.reject.rangeBlocked");
      return OK;
    }
    case "skill": {
      if (hasStatus(me, "skillSeal")) return reject("combat.reject.skillSeal");
      return OK;
    }
    case "npUnveil": {
      if (combat.pendingNp) return reject("combat.reject.npPending");
      if (hasStatus(me, "npSeal")) return reject("combat.reject.npSeal");
      if (me.npGauge < NP_GAUGE_FULL) return reject("combat.reject.npGauge");
      return OK;
    }
    case "propose": {
      if (!PROPOSE_ENABLED) return reject("combat.reject.proposeDisabled");
      if (combat.truce) return reject("combat.reject.alreadyTruce");
      return OK;
    }
    case "sealEscape": {
      const faction = playerFaction(state);
      if (!faction || faction.commandSeals < 1) return reject("combat.reject.noSeal");
      return OK;
    }
    default:
      // evade / stance / disengage 는 언제나 제출 가능 (태세 붕괴·스턴은 해석 단계에서 무행동)
      return OK;
  }
}

// ─────────────────────────── 액션 진입점 ───────────────────────────

/**
 * 전투 액션 처리.
 * @param rng 선택적 주입 — **AI 정책 선택에만** 쓰인다(굴림 아님). 미지정 시 state.rng 파생.
 */
export function handleCombatAction(
  state: GameState,
  action: CombatAction,
  rng?: Rng,
): GameState {
  const combat = state.combat;
  if (!combat || combat.ended) return state;

  if (action.type === "npResponse") {
    if (state.phase !== "npResponsePrompt") return state;
    return handleNpResponse(state, action.choice);
  }

  // combatCommand
  if (state.phase !== "combatActionSelect" && state.phase !== "combatIntro") return state;
  if (!validateCommand(state, action.command).ok) return state;

  switch (action.command.kind) {
    case "sealEscape":
      return handleSealEscape(state);
    case "propose":
      return handlePropose(state);
    case "npUnveil":
      return handleNpUnveil(state);
    default:
      return startTurnResolution(state, action.command, rng);
  }
}

/**
 * INTEGRATION(orchestrator): reducer/index.ts 의 gameReducer 에
 *   case "combatCommand":
 *   case "npResponse":
 *     return combatReducer(state, action);
 * 2줄만 추가하면 배선이 끝난다 (T1 규약: import 1 + case 1). — 배선 완료
 */
export function combatReducer(state: GameState, action: CombatAction): GameState {
  return handleCombatAction(state, action);
}

/**
 * pendingRoll 확정 후 재개. reducer/resume.ts 가 전투 kind 전부를 여기로 위임한다.
 * ⚠️ "luckSave" 만 아직 resume.ts 에 case 가 없다 (LUCK_SAVE_INTERACTIVE 참조).
 */
export function resumeCombatRoll(
  state: GameState,
  record: RollRecord,
  resume: CombatResume,
): GameState {
  if (!state.combat || state.combat.ended) return state;

  switch (resume.kind) {
    case "distanceContest": {
      const moved = applyDistanceFromRecord(state, record, resume.playerMove, resume.enemyMove);
      return continueTurnAfterDistance(moved, resume.playerCommand, resume.enemyCommand, true);
    }
    case "proposeCheck":
      return continueProposeAfterRoll(state, record);

    // ── T7: 명중 대항 재개 ──
    // combatAttack = 플레이어가 때린다(a=공격측) / combatDefense = 플레이어가 맞는다(a=방어측)
    case "combatAttack":
    case "combatDefense": {
      const aIsAttacker = resume.kind === "combatAttack";
      const defenderCommand = commandFor(resume.turn, OTHER[resume.attacker]);
      const applied = applyAttackWithStatuses(
        state,
        resume.attacker,
        record,
        aIsAttacker,
        defenderCommand.kind === "evade",
        resume.turn,
      );
      if (isParked(applied)) return applied;
      return runTurnSteps(applied, resume.turn);
    }

    // ── T7: 관측 스탠스 단서 채굴 재개 (INFO) ──
    case "observeCheck": {
      const combatBefore = state.combat;
      const downgraded = combatBefore
        ? downgradeDazedRecord(sideOf(combatBefore, resume.side), record)
        : record;
      const applied = applyObserveFromRecord(state, resume.side, downgraded);
      return runTurnSteps(applied, resume.turn);
    }

    // ── T7: 행운 세이브 재개 (DICE-13) ──
    case "luckSave": {
      const applied = applyLuckSaveResult(state, resume.side, record);
      return resume.turn ? runTurnSteps(applied, resume.turn) : finishTurn(applied, null, null);
    }

    default:
      return state;
  }
}

// ─────────────────────────── 거리 대항 (CBT-09) ───────────────────────────

function moveDelta(move: DistanceMove): number {
  if (move === "advance") return -1;
  if (move === "retreat") return 1;
  return 0;
}

/**
 * 커맨드에 실린 거리 의도. 태세 붕괴/스턴이면 강제 "hold"(무행동) — 이 전면 강제가
 * statuses.forcedMove(공포 ≥2스택 "접근"→"유지")보다 **먼저** 걸리므로 이중 적용이 없다.
 */
function effectiveMove(combatant: CombatantState, command: CombatCommand): DistanceMove {
  if (isPostureBroken(combatant) || hasStatus(combatant, "stun")) return "hold";
  let move: DistanceMove;
  switch (command.kind) {
    case "attack":
    case "skill":
    case "disengage":
      move = command.move;
      break;
    // 회피 = 공격 포기 + 후퇴 1칸 (§7.4)
    case "evade":
      move = "retreat";
      break;
    default:
      move = "hold";
  }
  return forcedMove(combatant, move);
}

/**
 * SEAM(T8): 거리 의도 확정 + 출혈("전진" 커맨드) 트리거를 한데 묶는다.
 * bleedOnEvent는 상태이상 유발 피해라 항상 인라인으로 해석되므로(statuses.ts 설계 노트)
 * 파킹 걱정 없이 여기서 바로 스레딩할 수 있다.
 */
function computeEffectiveMoves(
  state: GameState,
  combat: CombatState,
  playerCommand: CombatCommand,
  enemyCommand: CombatCommand,
): { state: GameState; playerMove: DistanceMove; enemyMove: DistanceMove } {
  const playerMove = effectiveMove(combat.player, playerCommand);
  const enemyMove = effectiveMove(combat.enemy, enemyCommand);

  let next = state;
  if (playerMove === "advance") next = bleedOnEvent(next, "player", "advance");
  if (enemyMove === "advance") next = bleedOnEvent(next, "enemy", "advance");

  return { state: next, playerMove, enemyMove };
}

/**
 * 거리 대항 보정 = 민첩 스탯 + 스탠스(거리) + 클래스 거리 지배(라이더 +2) + 태세 붕괴.
 * CBT-04: 민첩 → 거리 대항·선공권·회피.
 */
export function distanceContestMods(
  state: GameState,
  combat: CombatState,
  side: Side,
): RollModifier[] {
  const combatant = sideOf(combat, side);
  const servant = servantOf(state, combatant.factionId);
  const profile = profileOf(servant);

  const mods: RollModifier[] = [
    { key: "mod.stat.agility", kind: "stat", value: statBonus(statScore(servant, "agility")) },
    ...stanceMods(combatant.stance, "distance"),
    ...postureBreakMods(combatant),
    // SEAM(T8): 저주는 "전 판정"이라 거리 대항도 포함된다(공포/현혹은 attack/defense 전용).
    ...statusRollMods(combatant, "distance"),
  ];

  if (profile.distanceContestBonus) {
    mods.push({
      key: "mod.class.distanceContest",
      kind: "situation",
      value: profile.distanceContestBonus,
    });
  }
  return mods;
}

/**
 * CBT-09 실제 변화량.
 *   압도(margin ≥ 10) → 승자 의도 2칸, 패자 의도 무시
 *   근소차(margin < 3) → 상쇄, 순변화 0
 *   그 외              → 승자 의도 1칸, 패자 의도 무시
 * (승자 의도가 "hold" 면 어차피 순변화 0 — 상대 의도를 "무시"했다는 뜻)
 */
export function computeDistanceOutcome(
  current: Distance,
  playerMove: DistanceMove,
  enemyMove: DistanceMove,
  playerWon: boolean,
  margin: number,
): Distance {
  if (playerMove === "hold" && enemyMove === "hold") return current;
  if (margin < DISTANCE_NEAR_TIE_MARGIN) return current;

  const winnerMove = playerWon ? playerMove : enemyMove;
  const steps = margin >= OVERWHELM_MARGIN ? 2 : 1;
  return clampDistance(current + moveDelta(winnerMove) * steps);
}

function applyDistanceFromRecord(
  state: GameState,
  record: RollRecord,
  playerMove: DistanceMove,
  enemyMove: DistanceMove,
): GameState {
  const combat = state.combat;
  if (!combat) return state;

  // 굴림 규약: a = 행위측 = 플레이어 (startTurnResolution/resolveTurnInline 이 그렇게 세운다)
  const playerWon = record.opposed ? record.opposed.won : true;
  const margin = Math.abs(record.result.margin);
  const distance = computeDistanceOutcome(combat.distance, playerMove, enemyMove, playerWon, margin);

  // T7 선공권: 간합을 잡은 쪽이 그 턴의 주도권을 갖는다 (추가 굴림 없음)
  const next = cloneCombat(combat);
  next.distance = distance;
  next.initiative = playerWon ? "player" : "enemy";

  const log =
    distance === combat.distance
      ? entry(state, "log.combat.distanceHeld", { distance })
      : entry(state, "log.combat.distanceShift", {
          distance,
          winner: playerWon ? "player" : "enemy",
          overwhelming: margin >= OVERWHELM_MARGIN ? 1 : 0,
        });

  return { ...state, combat: next, log: [...state.log, log] };
}

// ─────────────────────────── 턴 파이프라인 ───────────────────────────

function distanceContestSpec(state: GameState, combat: CombatState): RollSpec {
  return {
    mods: distanceContestMods(state, combat, "player"),
    opposedMods: distanceContestMods(state, combat, "enemy"),
    // 동점은 상대 우세 — 행위측(플레이어)이 동점으로 이득 보지 않는다 (DICE-05)
    advantaged: "b",
  };
}

function distanceRollMeta(combat: CombatState) {
  return {
    turn: combat.turn,
    actorFactionId: combat.player.factionId,
    vsFactionId: combat.enemy.factionId,
    purposeKey: "roll.purpose.distanceContest",
  };
}

/**
 * 이 측이 이번 턴 보구를 깔았는가 (게이지·봉쇄 검사 포함).
 * SEAM(T8): 헤드리스 AI전(resolveTurnHeadless)은 "player" 슬롯도 AI일 수 있어
 * 양측 모두 검사해야 한다 — enemyUnveils(구 T6/T7)를 side 매개변수로 일반화했다.
 */
function sideUnveils(combat: CombatState, side: Side, command: CombatCommand): boolean {
  return (
    command.kind === "npUnveil" &&
    !combat.pendingNp &&
    !hasStatus(sideOf(combat, side), "npSeal") &&
    sideOf(combat, side).npGauge >= NP_GAUGE_FULL
  );
}

/**
 * 인터랙티브 경로 — 거리 대항을 pendingRoll 로 띄운다 (운명점 재굴림 가능).
 * 이후 명중/방어/관측/행운 판정도 같은 방식으로 스텝마다 파킹된다.
 */
export function startTurnResolution(
  state: GameState,
  playerCommand: CombatCommand,
  injectedRng?: Rng,
): GameState {
  const combat = state.combat;
  if (!combat || combat.ended) return state;

  const { rng, commit } = policyRng(state, injectedRng);
  const enemyCommand = pickCombatCommand(state, "enemy", rng);
  const staged = commit(state);

  // 적의 보구 개방 선언 → 플레이어에게 대응 1턴을 준다 (§7.6). 턴을 통째로 쓴다.
  if (sideUnveils(combat, "enemy", enemyCommand)) return declareNp(staged, "enemy", true);

  const { state: bled, playerMove, enemyMove } = computeEffectiveMoves(
    staged,
    combat,
    playerCommand,
    enemyCommand,
  );
  if (isParked(bled)) return bled;

  // 양측 모두 유지 → 굴릴 게 없다 (CBT-09). 선공권은 민첩 비교로 정한다.
  if (playerMove === "hold" && enemyMove === "hold") {
    const settled = withCombat(bled, (c) => {
      c.initiative = initiativeBySpeed(bled, c);
    });
    return continueTurnAfterDistance(settled, playerCommand, enemyCommand, true);
  }

  return beginRoll(bled, distanceContestSpec(bled, combat), distanceRollMeta(combat), {
    kind: "distanceContest",
    playerMove,
    enemyMove,
    playerCommand,
    enemyCommand,
  });
}

/**
 * 헤드리스 경로 — 양측 커맨드가 이미 확정된 상태에서 거리 대항부터 즉시 해석한다.
 * resolveTurnInline(단일 AI 적)과 runAutoCombat(양측 AI)가 **이 함수 하나**로 수렴한다
 * (플랜 §3 "AI전 = 실 엔진 헤드리스" — 로직 중복 없음).
 */
export function resolveTurnHeadless(
  state: GameState,
  playerCommand: CombatCommand,
  enemyCommand: CombatCommand,
): GameState {
  const combat = state.combat;
  if (!combat || combat.ended) return state;

  // 개방 선언은 그 턴을 통째로 먹으므로, **양측이 동시에 깔면 누가 먼저인지가 승패를 가른다**
  // (측정: 먼저 깐 쪽이 그 전투를 73~90% 가져간다). 어느 쪽이든 고정하면 구조적 편향이
  // 생기므로 — 적 우선 고정은 미러 매치를 적 쪽으로, 플레이어 우선 고정은 반대로 기울였다 —
  // 민첩 우위(CBT-04 선공권)로 가리고, **완전 동률은 시드 RNG 동전던지기**로 끊는다.
  const playerUnveils = sideUnveils(combat, "player", playerCommand);
  const enemyUnveils = sideUnveils(combat, "enemy", enemyCommand);
  if (playerUnveils || enemyUnveils) {
    if (!playerUnveils) return declareNp(state, "enemy", false);
    if (!enemyUnveils) return declareNp(state, "player", false);

    const agiPlayer = statBonus(statScore(servantOf(state, combat.player.factionId), "agility"));
    const agiEnemy = statBonus(statScore(servantOf(state, combat.enemy.factionId), "agility"));
    if (agiPlayer !== agiEnemy) {
      return declareNp(state, agiPlayer > agiEnemy ? "player" : "enemy", false);
    }
    const rng = makeRng(state.rng);
    const first: Side = rng.next() < 0.5 ? "player" : "enemy";
    return declareNp({ ...state, rng: rng.state() }, first, false);
  }

  const { state: bled, playerMove, enemyMove } = computeEffectiveMoves(
    state,
    combat,
    playerCommand,
    enemyCommand,
  );
  if (isParked(bled)) return bled;

  let staged = bled;
  if (playerMove !== "hold" || enemyMove !== "hold") {
    const rolled = resolveRollNow(
      staged,
      distanceContestSpec(staged, combat),
      distanceRollMeta(combat),
    );
    staged = applyDistanceFromRecord(rolled.state, rolled.record, playerMove, enemyMove);
  } else {
    staged = withCombat(staged, (c) => {
      c.initiative = initiativeBySpeed(state, c);
    });
  }

  return continueTurnAfterDistance(staged, playerCommand, enemyCommand, false);
}

/**
 * 인라인 경로 — 단일 AI 적(pickCombatCommand)의 커맨드를 뽑아 resolveTurnHeadless 로
 * 위임한다. 실제 파이프라인은 헤드리스 경로와 완전히 동일하다(리듀서 경로 포함 3자 합류).
 */
export function resolveTurnInline(
  state: GameState,
  playerCommand: CombatCommand,
  injectedRng?: Rng,
): GameState {
  const combat = state.combat;
  if (!combat || combat.ended) return state;

  const { rng, commit } = policyRng(state, injectedRng);
  const enemyCommand = pickCombatCommand(state, "enemy", rng);
  const staged = commit(state);

  return resolveTurnHeadless(staged, playerCommand, enemyCommand);
}

/**
 * 거리 확정 이후의 턴 나머지. 인터랙티브/인라인 두 경로가 여기서 합류한다.
 * 선공권(CBT-04)은 그 턴 거리 대항의 승자 — 굴림을 더 쓰지 않는다.
 */
function continueTurnAfterDistance(
  state: GameState,
  playerCommand: CombatCommand,
  enemyCommand: CombatCommand,
  interactive: boolean,
): GameState {
  const combat = state.combat;
  if (!combat || combat.ended) return state;

  return runTurnSteps(state, {
    playerCommand,
    enemyCommand,
    remaining: turnOrder(combat.initiative) as Side[],
    interactive,
  });
}

/**
 * 남은 행동 스텝을 차례로 해석한다. 판정이 파킹되면 즉시 반환하고,
 * confirmRoll → resumeCombatRoll 이 **같은 continuation** 으로 이 함수를 다시 부른다.
 */
function runTurnSteps(state: GameState, cont: TurnContinuation): GameState {
  let current = state;
  let remaining = [...cont.remaining];

  while (remaining.length > 0) {
    const combat = current.combat;
    // 쓰러진 뒤에는 반격이 없다 — 선공권이 승패를 가르는 지점 (CBT-04)
    if (!combat || combat.ended || combat.player.hp <= 0 || combat.enemy.hp <= 0) break;

    const side = remaining[0];
    const rest = remaining.slice(1);
    const stepped = resolveActionStep(current, side, commandFor(cont, side), {
      ...cont,
      remaining: rest,
    });
    if (isParked(stepped)) return stepped;
    current = stepped;
    remaining = rest;
  }

  return finishTurn(current, cont.playerCommand, cont.enemyCommand);
}

/** 한 측의 행동 1스텝 */
function resolveActionStep(
  state: GameState,
  side: Side,
  command: CombatCommand,
  cont: TurnContinuation,
): GameState {
  const combat = state.combat;
  if (!combat || combat.ended) return state;
  const me = sideOf(combat, side);

  // OPEN-03 태세 붕괴 / 스턴 = 1턴 무행동
  if (isPostureBroken(me)) return pushLog(state, entry(state, "log.combat.postureBroken", { side }));
  if (hasStatus(me, "stun")) return pushLog(state, entry(state, "log.combat.stunned", { side }));

  // 관측 스탠스는 그 턴의 행동 자체가 「단서 채굴」이다 (§7.4 — 딜을 포기한다).
  // 스탠스 변경(관측에서 빠져나오기)과 이탈 시도만 예외.
  if (me.stance === "observe" && command.kind !== "stance" && command.kind !== "disengage") {
    return resolveObserveStep(state, side, cont);
  }

  switch (command.kind) {
    case "stance": {
      const next = withCombat(state, (c) => {
        sideOf(c, side).stance = command.stance;
      });
      return pushLog(next, entry(next, "log.combat.stance", { side, stance: command.stance }));
    }

    case "evade":
      // 회피는 상대 명중 대항의 **방어측 보정**(민첩 + 회피)으로 해석된다.
      // 성공 시 후퇴 1칸까지 applyAttackFromRecord 가 처리한다 (CBT-15).
      return pushLog(state, entry(state, "log.combat.evade", { side }));

    case "skill":
      // SEAM(T9): 효과 프리미티브 해석 + 마력 소모 + 시전 중 방어 취약
      return pushLog(state, entry(state, "log.combat.skill", { side, skillId: command.skillId }));

    case "disengage":
      return pushLog(
        state,
        entry(state, "log.combat.disengageAttempt", { side, distance: combat.distance }),
      );

    case "attack":
      return resolveStrikeStep(state, side, cont);

    default:
      // npUnveil / propose / sealEscape 는 턴 파이프라인 밖(결단)에서 처리된다.
      return state;
  }
}

/**
 * SEAM(T8) R1 발생원 — combatMath.applyAttackFromRecord 호출을 감싸 상태이상을 얹는다:
 *   크리티컬(자연 32) 피격 → 대상 출혈 1스택/2턴
 *   캐스터 평타 명중    → 대상 저주 1스택/2턴
 *   (기존에 출혈이 있었다면) 피격 시 출혈 도트도 함께 발동 — bleedOnEvent(hitTaken)
 * 인라인(resolveStrikeStep)과 재개(resumeCombatRoll의 combatAttack/combatDefense)
 * 두 경로가 **이 함수 하나**로 수렴한다(중복 없음).
 */
function applyAttackWithStatuses(
  state: GameState,
  attacker: Side,
  record: RollRecord,
  aIsAttacker: boolean,
  defenderEvading: boolean,
  turn?: TurnContinuation | null,
): GameState {
  const combat = state.combat;
  if (!combat) return state;

  const attackerServant = servantOf(state, sideOf(combat, attacker).factionId);
  const roll = readAttackRecord(record, aIsAttacker);
  const outcome = computeAttackOutcome(roll, profileOf(attackerServant), combat.distance);

  const next = applyAttackFromRecord(state, attacker, record, aIsAttacker, defenderEvading, turn);
  if (isParked(next) || !outcome.hit) return next;

  const defender = OTHER[attacker];
  let withStatuses = bleedOnEvent(next, defender, "hitTaken");
  if (outcome.crit) {
    withStatuses = applyStatusToSide(
      withStatuses,
      defender,
      "bleed",
      CRIT_INFLICT_BLEED_STACKS,
      CRIT_INFLICT_BLEED_TURNS,
    );
  }
  if (attackerServant?.class === "Caster") {
    withStatuses = applyStatusToSide(
      withStatuses,
      defender,
      "curse",
      CASTER_HIT_INFLICT_CURSE_STACKS,
      CASTER_HIT_INFLICT_CURSE_TURNS,
    );
  }
  return withStatuses;
}

/**
 * 평타 1회 — 명중 대항 → 피해 → 피해 감소 → (치명 시) 행운 세이브.
 * 플레이어가 관여하는 굴림은 인터랙티브 경로에서 pendingRoll 로 파킹된다.
 */
function resolveStrikeStep(state: GameState, attacker: Side, cont: TurnContinuation): GameState {
  const combat = state.combat;
  if (!combat) return state;

  const me = sideOf(combat, attacker);
  const servant = servantOf(state, me.factionId);

  // 관측 스탠스는 딜을 포기하고 단서를 캔다 (§7.4)
  if (!stanceAllowsAttack(me.stance)) return resolveObserveStep(state, attacker, cont);

  if (!canAttackAt(profileOf(servant), combat.distance)) {
    return pushLog(
      state,
      entry(state, "log.combat.outOfRange", { side: attacker, distance: combat.distance }),
    );
  }

  const defender = OTHER[attacker];
  const defenderEvading = commandFor(cont, defender).kind === "evade";

  const playerIsAttacker = isPlayerSide(state, combat, attacker);
  const playerIsDefender = isPlayerSide(state, combat, defender);
  // 플레이어 눈을 언제나 a측에 둔다 (운명점 재굴림이 "내 주사위"에만 걸리도록)
  const actor: Side = playerIsDefender && !playerIsAttacker ? defender : attacker;
  const aIsAttacker = actor === attacker;

  const spec = attackRollSpec(state, combat, attacker, defenderEvading, actor);
  const meta = {
    turn: combat.turn,
    actorFactionId: sideOf(combat, actor).factionId,
    vsFactionId: sideOf(combat, OTHER[actor]).factionId,
    purposeKey: aIsAttacker ? "roll.purpose.attack" : "roll.purpose.defend",
    hideMods: !isPlayerSide(state, combat, actor),
  };

  if (cont.interactive && (playerIsAttacker || playerIsDefender)) {
    return beginRoll(state, spec, meta, {
      kind: playerIsAttacker ? "combatAttack" : "combatDefense",
      attackerId: sideOf(combat, attacker).factionId,
      attacker,
      turn: cont,
    });
  }

  const rolled = resolveRollNow(state, spec, meta);
  return applyAttackWithStatuses(
    rolled.state,
    attacker,
    rolled.record,
    aIsAttacker,
    defenderEvading,
    cont,
  );
}

/** 관측 스탠스 — 딜 포기 + 단서 채굴 판정 (성공 1단서 / 대성공 2단서 + 적 보정 공개) */
function resolveObserveStep(state: GameState, side: Side, cont: TurnContinuation): GameState {
  const combat = state.combat;
  if (!combat) return state;

  const logged = pushLog(state, entry(state, "log.combat.observe", { side }));
  const spec = observeRollSpec(logged, combat, side);
  const meta = observeRollMeta(logged, combat, side);

  if (cont.interactive && isPlayerSide(logged, combat, side)) {
    return beginRoll(logged, spec, meta, { kind: "observeCheck", side, turn: cont });
  }

  const rolled = resolveRollNow(logged, spec, meta);
  // 현혹(daze) — 관측 대성공을 성공으로 강등("관측 결과 불신")
  const record = downgradeDazedRecord(sideOf(combat, side), rolled.record);
  return applyObserveFromRecord(rolled.state, side, record);
}

/** 턴 종료 — 이탈 성립 / 지속시간 감소 / NP 자연 축적 / 격파 판정 / 턴 증가 */
function finishTurn(
  state: GameState,
  playerCommand: CombatCommand | null,
  enemyCommand: CombatCommand | null,
): GameState {
  const source = state.combat;
  if (!source) return state;

  const combat = cloneCombat(source);
  const logs: LogEntry[] = [];

  // ── 이탈 성립 (CBT-10): 거리 4 + 직전 턴까지 유지 + 이탈 명령 ──
  if (!combat.ended && combat.distance === DISENGAGE_DISTANCE) {
    if (
      playerCommand?.kind === "disengage" &&
      combat.player.distanceHeld4 >= DISENGAGE_HOLD_TURNS
    ) {
      combat.ended = "playerEscaped";
      logs.push(entry(state, "log.combat.disengaged", { side: "player" }));
    } else if (
      enemyCommand?.kind === "disengage" &&
      combat.enemy.distanceHeld4 >= DISENGAGE_HOLD_TURNS
    ) {
      combat.ended = "enemyEscaped";
      logs.push(entry(state, "log.combat.disengaged", { side: "enemy" }));
    }
  }

  if (combat.distance === DISENGAGE_DISTANCE) {
    combat.player.distanceHeld4 += 1;
    combat.enemy.distanceHeld4 += 1;
  } else {
    combat.player.distanceHeld4 = 0;
    combat.enemy.distanceHeld4 = 0;
  }

  combat.player.postureBrokenTurns = Math.max(0, combat.player.postureBrokenTurns - 1);
  combat.enemy.postureBrokenTurns = Math.max(0, combat.enemy.postureBrokenTurns - 1);

  // MANA-01: NP 자연 축적 (마력−5)×2
  endOfTurnRegen(state, combat);

  let next: GameState = {
    ...state,
    combat,
    log: [...state.log, ...logs],
    phase: combat.ended ? state.phase : "combatActionSelect",
  };

  // SEAM(T8): 상태이상 틱 — 저주 도트 + 지속 감소/만료 (CBT-19/20).
  // tickStatuses는 행운 세이브를 항상 인라인으로 해석해 파킹하지 않는다(statuses.ts 설계
  // 노트) — 그래서 여기선 isParked 분기 없이 그대로 이어갈 수 있다.
  // 이미 이탈 등으로 ended 인 턴에는 틱을 걸지 않는다(전투 간 HP 이월이 없어 무의미하고,
  // 종료된 전투에 도트 사망을 덧씌우는 혼란을 피한다).
  if (!combat.ended) {
    next = tickStatuses(next, "player");
    next = tickStatuses(next, "enemy");
  }

  const finalCombat = cloneCombat(next.combat!);
  if (!finalCombat.ended) {
    if (finalCombat.player.hp <= 0) finalCombat.ended = "enemyWin";
    else if (finalCombat.enemy.hp <= 0) finalCombat.ended = "playerWin";
  }
  finalCombat.turn += 1;
  if (!finalCombat.ended && finalCombat.turn > AUTO_COMBAT_MAX_TURNS) finalCombat.ended = "turnCap";

  next = { ...next, combat: finalCombat };
  return finalCombat.ended ? endCombat(next) : next;
}

// ─────────────────────────── 결단: 보구 개방 (§7.6) ───────────────────────────

/**
 * 플레이어의 보구 개방. 적은 정책으로 즉시 대응한다(대응 1턴 = 이 턴 전체).
 * 개방하면 **전 진영에 진명이 공개**된다 — 그것이 개방의 진짜 비용이다.
 */
function handleNpUnveil(state: GameState): GameState {
  const combat = state.combat;
  if (!combat) return state;
  // 플레이어 개방은 항상 즉시 해석된다 — 상대(적)는 언제나 AI라 npResponsePrompt로
  // 빠질 필요가 없다(declareNp의 interactive=false 경로와 동일 규약).
  return declareNp(state, "player", false);
}

/**
 * 보구 개방 선언 → 상대에게 대응 1턴.
 * SEAM(T8): unveiler를 매개변수화해 헤드리스 AI전(양측 모두 AI)에서도 재사용한다
 * (구 declareEnemyNp를 일반화 — 단일 진영 하드코딩 제거).
 * interactive=true 인 경우는 실제 UI 플레이어가 응답자일 때만 의미가 있다
 * (1인 플레이 경로는 언제나 unveiler="enemy" 로 호출되므로 응답자는 항상 플레이어).
 */
function declareNp(state: GameState, unveiler: Side, interactive: boolean): GameState {
  const responder = OTHER[unveiler];
  let next = withCombat(state, (c) => {
    c.pendingNp = { by: unveiler };
  });
  next = pushLog(next, entry(next, "log.combat.npDeclare", { side: unveiler }));

  if (interactive) return { ...next, phase: "npResponsePrompt" };
  return applyNpResponse(next, pickNpResponse(next, responder));
}

/**
 * 개방 선언에 대한 대응 1턴의 해석.
 *   회피/방어/맞보구 → combatMath.resolveNp
 *   영주/이탈        → 충돌 전 전투 종료
 */
function applyNpResponse(state: GameState, choice: NpResponseResolved): GameState {
  const combat = state.combat;
  if (!combat || !combat.pendingNp) return state;

  const unveiler: Side = combat.pendingNp.by;
  const responder = OTHER[unveiler];

  let next = pushLog(
    state,
    entry(state, "log.combat.npResponse", { side: responder, choice }),
  );
  next = withCombat(next, (c) => {
    c.pendingNp = null;
  });

  if (choice === "sealEscape") return handleSealEscape(next);

  if (choice === "disengage") {
    next = withCombat(next, (c) => {
      c.ended = responder === "player" ? "playerEscaped" : "enemyEscaped";
    });
    next = pushLog(
      next,
      entry(next, "log.combat.disengaged", { side: responder, beforeNp: 1 }),
    );
    return endCombat(next);
  }

  next = resolveNp(next, unveiler, choice, null);
  if (isParked(next)) return next;
  return finishTurn(next, null, null);
}

/** 플레이어의 대응 선택 (INFO-10 잠금 목록으로 검증) */
function handleNpResponse(state: GameState, choice: NpResponse): GameState {
  const combat = state.combat;
  if (!combat || !combat.pendingNp) return state;
  if (!availableNpResponses(state, OTHER[combat.pendingNp.by]).includes(choice)) return state;
  return applyNpResponse(state, choice);
}

/**
 * UI(T13) 게이트용 재수출 — 진명 미특정 시 「방어」·「맞보구」가 잠긴다 (INFO-10).
 */
export { availableNpResponses };

// ─────────────────────────── 결단: 영주 도주 (CBT-18) ───────────────────────────

/** 영주 1획 = 즉시 이탈. 판정 없음. */
function handleSealEscape(state: GameState): GameState {
  const source = state.combat;
  const faction = playerFaction(state);
  if (!source || !faction || faction.commandSeals < 1) return state;

  const combat = cloneCombat(source);
  combat.ended = "playerEscaped";
  combat.pendingNp = null;

  const spent = updateFaction(state, faction.id, { commandSeals: faction.commandSeals - 1 });
  const next: GameState = {
    ...spent,
    combat,
    log: [
      ...spent.log,
      entry(state, "log.combat.sealEscape", { seals: faction.commandSeals - 1 }),
    ],
  };
  return endCombat(next);
}

// ─────────────────────────── 결단: 제안 (CBT-16) ───────────────────────────

/**
 * 성향 저항 (§7.4 표).
 *   공격적(광화·복수자) −9 / 수비적 ±0 / 정보형(암살자) +3
 * 기존 성격 태그 8종을 이 3분류에 매핑한다.
 */
export function personalityResistMod(tag: PersonalityTag): number {
  switch (tag) {
    case "berserker":
    case "avenger":
      return -9;
    case "assassin":
      return 3;
    default:
      // cool / royal / tsundere / cheerful / saint = 수비적 ±0
      return 0;
  }
}

/** 제안 판정 보정 조립 (0 값은 UI 노이즈라 버린다) */
export function buildProposeMods(state: GameState, combat: CombatState): RollModifier[] {
  const enemyServant = servantOf(state, combat.enemy.factionId);
  const tag: PersonalityTag = enemyServant
    ? getPersonality(enemyServant.id, enemyServant.class)
    : "cool";

  const mods: RollModifier[] = [
    // R1 스텁: 설득력 스탯 없음 (R2 마스터 로스터가 채운다)
    { key: "mod.propose.persuasion", kind: "stat", value: PROPOSE_PERSUASION_STUB },
    { key: `mod.propose.resist.${tag}`, kind: "situation", value: personalityResistMod(tag) },
    // INTEGRATION(T5/T10): 관계·상황 보정(동기 정보 보유, 친밀도)은 여기에 push 된다.
  ];
  return mods.filter((mod) => mod.value !== 0);
}

function handlePropose(state: GameState): GameState {
  const combat = state.combat;
  if (!combat || !PROPOSE_ENABLED) return state;

  const spec: RollSpec = { mods: buildProposeMods(state, combat), dc: DC_STANDARD };
  return beginRoll(
    state,
    spec,
    {
      turn: combat.turn,
      actorFactionId: combat.player.factionId,
      vsFactionId: combat.enemy.factionId,
      purposeKey: "roll.purpose.propose",
    },
    { kind: "proposeCheck" },
  );
}

/** 성공 → 즉시 종료 + 임시 불가침 / 실패 → 1턴 무방비(태세 붕괴) */
function continueProposeAfterRoll(state: GameState, record: RollRecord): GameState {
  const source = state.combat;
  if (!source) return state;

  const success =
    record.result.outcome === "success" || record.result.outcome === "critSuccess";
  const combat = cloneCombat(source);

  if (success) {
    combat.truce = true;
    combat.ended = "truce";
    const next: GameState = {
      ...state,
      combat,
      log: [...state.log, entry(state, "log.combat.proposeSuccess", {})],
    };
    return endCombat(next);
  }

  // 말 걸다 맞는다 — 다음 턴 무행동 + 방어 −6
  combat.player.postureBrokenTurns = POSTURE_BREAK_TURNS;
  return {
    ...state,
    combat,
    phase: "combatActionSelect",
    log: [...state.log, entry(state, "log.combat.proposeFailure", {})],
  };
}

// ─────────────────────────── 전투 종료 ───────────────────────────

/**
 * 결과 되쓰기 + 페이즈 전환. `combat.ended` 가 세워진 뒤에만 의미가 있다.
 * 멱등 — 이미 combatEnd 면 아무것도 하지 않는다.
 *
 * T7 추가분:
 *   · 마력공급 대성공 버프(nextCombatBuff) 소모 — "다음 전투 1회" 의 실제 소비 지점
 *   · 이탈한 진영에 2일 스탯 페널티 플래그 (적용은 T10 오버월드)
 *
 * INTEGRATION(orchestrator): 페이즈는 "combatEnd" 에서 멈춘다.
 *   오버월드(T10 operations/encounter)가 결과 연출을 끝낸 뒤
 *   state.combat 을 null 로 비우고 nightActions/nightEnd 등으로 진행시킨다.
 */
export function endCombat(state: GameState): GameState {
  const combat = state.combat;
  if (!combat || !combat.ended) return state;
  if (state.phase === "combatEnd") return state;

  // NP 게이지는 전투 사이에도 지속된다 (MANA-01)
  let next = updateFaction(state, combat.player.factionId, { npGauge: combat.player.npGauge });
  next = updateFaction(next, combat.enemy.factionId, { npGauge: combat.enemy.npGauge });

  // MANA-04: 다음 전투 1회 한정 버프는 이 전투로 소모됐다
  next = consumeCombatBuff(next, combat.player.factionId);
  next = consumeCombatBuff(next, combat.enemy.factionId);

  // 도주 후 2일 스탯 페널티 (영주 도주 / 이탈권 도주 / 보구 앞 이탈 전부 포함)
  if (combat.ended === "playerEscaped") next = applyEscapePenalty(next, combat.player.factionId);
  if (combat.ended === "enemyEscaped") next = applyEscapePenalty(next, combat.enemy.factionId);

  // 격파 — 행운 세이브(DICE-13)까지 통과한 뒤의 HP 0 만이 죽음이다
  if (combat.player.hp <= 0) {
    next = updateFaction(next, combat.player.factionId, { servantAlive: false });
  }
  if (combat.enemy.hp <= 0) {
    next = updateFaction(next, combat.enemy.factionId, { servantAlive: false });
  }

  const closing = entry(state, "log.combat.end", {
    reason: combat.ended,
    turns: combat.turn,
    playerHp: combat.player.hp,
    enemyHp: combat.enemy.hp,
  });

  return { ...next, phase: "combatEnd", log: [...next.log, closing] };
}

// ─────────────────────────── 적 정책 (T8) ───────────────────────────
//
// T6-era pickEnemyCommand 플레이스홀더는 systems/combatAi.pickCombatCommand 로
// 대체됐다(파일 상단 import 참고) — 규칙 기반 정책 + runAutoCombat 헤드리스 하네스는
// 그 파일 소관이다. 이 파일(combatReducer.ts)은 pickCombatCommand(state, side, rng)
// 를 호출만 한다(startTurnResolution/resolveTurnInline).
