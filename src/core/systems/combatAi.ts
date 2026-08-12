// OWNED BY T8 (전투 — combat AI + 헤드리스 하네스) — 플랜 §3 "AI전 = 실 엔진 헤드리스".
//
// pickCombatCommand()가 combatReducer의 T6-era pickEnemyCommand() 플레이스홀더를 대체한다.
// runAutoCombat()은 동일 리듀서 파이프라인(resolveTurnHeadless)을 그대로 반복 호출해
// 1:1 전투를 완결까지 돌린다 — 셸/피해/보구/상태이상이 UI 경로와 완전히 같은 코드를 탄다.
//
// LUCK_SAVE_INTERACTIVE 노트: 플레이어 진영(isPlayer=true)이 치명 피해를 받으면 combatMath가
// pendingRoll을 파킹할 수 있다. 순수 AI-vs-AI(양측 isPlayer=false)에서는 절대 파킹되지 않지만,
// 실제 플레이어 진영을 상대로도 이 하네스를 돌릴 수 있게 drainPendingRoll()로 매 턴 뒤
// confirmRoll을 밀어 넣는다(combat.test.ts의 "player lethal parks..." 확정 루프와 동일 패턴).

import type { Servant } from "../../data/types";
import { getServantTotalScore } from "../../data/types";
import { canAttackAt } from "../../data/config/classes";
import {
  AI_FLEE_HP_THRESHOLD,
  AUTO_COMBAT_MAX_TURNS,
  DISENGAGE_DISTANCE,
  NP_GAUGE_FULL,
} from "../../data/config/combat";
import type { LogEntry } from "../base";
import type { Rng } from "../rng";
import { makeRng } from "../rng";
import type { GameState } from "../state";
import { gameReducer } from "../reducer";
import {
  initCombat,
  resolveTurnHeadless,
  startCombatActions,
  type InitCombatOptions,
} from "../reducer/combatReducer";
import { hasStatus, pickNpResponse, profileOf, servantOf, sideOf } from "./combatMath";
import type { Side } from "./combatMath";
import { stanceAllowsAttack } from "./stances";
import { isActionSkipped } from "./statuses";
import type {
  CombatCommand,
  CombatEndReason,
  Distance,
  DistanceMove,
  Stance,
} from "../combatTypes";

const OTHER: Record<Side, Side> = { player: "enemy", enemy: "player" };

// ── AI 정책 튜닝 상수 ──
// data/config/combat.ts 는 T8 편집 범위 밖(FORBIDDEN 아님이지만 허용 목록 밖)이라
// AI 전용 임계값은 여기 둔다. AI_FLEE_HP_THRESHOLD(25)만 기존 config를 그대로 쓴다.
/** 게이지 만충인데 최적 간합 밖이어도, 이 HP 아래면 궁지에서 그래도 깐다 */
const AI_NP_UNVEIL_HP_THRESHOLD = 35;
/** 이 HP 아래 + 적이 이번 턴 때릴 수 있으면 회피를 최우선한다 */
const AI_EVADE_HP_THRESHOLD = 20;
/** 적 HP가 이 아래로 떨어지면 공세로 전환한다 */
const AI_OFFENSE_SWITCH_FOE_HP = 30;

/** 승산 간이 추정 — hp + 6스탯 합산 점수. "cheap하게 우열만" 가르는 것이 목적이다. */
function estimatePower(hp: number, servant: Servant | null): number {
  return hp + (servant ? getServantTotalScore(servant) : 33);
}

// ─────────────────────────── 전투 커맨드 정책 ───────────────────────────

/**
 * 규칙 기반 1:1 전투 정책. 같은 (state, side) 이면 항상 같은 커맨드를 낸다(결정적) —
 * 현재 분기는 전부 결정적이라 rng 를 소비하지 않는다(시그니처 호환 + 향후 타이브레이크용).
 *
 * 우선순위: 무행동 placeholder → 이탈(궁지+열세) → 보구 개방(만충+적기) → 회피(빈사)
 *          → 스탠스 전환(적 붕괴 직전) → 간합 조정/공격.
 */
export function pickCombatCommand(state: GameState, side: Side, _rng: Rng): CombatCommand {
  const combat = state.combat;
  if (!combat) return { kind: "attack", move: "hold" };

  const me = sideOf(combat, side);

  // ① 무행동 (스턴/태세붕괴) — 리듀서가 어차피 스킵한다
  if (isActionSkipped(me)) return { kind: "attack", move: "hold" };

  const foe = sideOf(combat, OTHER[side]);
  const myServant = servantOf(state, me.factionId);
  const foeServant = servantOf(state, foe.factionId);
  const profile = profileOf(myServant);
  const foeProfile = profileOf(foeServant);
  const distance = combat.distance;
  const inOptimal = distance >= profile.optimal[0] && distance <= profile.optimal[1];

  // ② 이탈 — 저HP + 승산 열세(간이 추정)
  const myPower = estimatePower(me.hp, myServant);
  const foePower = estimatePower(foe.hp, foeServant);
  if (me.hp < AI_FLEE_HP_THRESHOLD && myPower < foePower) {
    return { kind: "disengage", move: distance >= DISENGAGE_DISTANCE ? "hold" : "retreat" };
  }

  // ③ 보구 개방 — 게이지 만충 + (최적 간합 안 or 궁지)
  if (me.npGauge >= NP_GAUGE_FULL && !hasStatus(me, "npSeal") && !combat.pendingNp) {
    if (inOptimal || me.hp < AI_NP_UNVEIL_HP_THRESHOLD) {
      return { kind: "npUnveil" };
    }
  }

  // ④ 회피 — 빈사 + 적이 이번 턴 때릴 수 있는 상황
  if (
    me.hp < AI_EVADE_HP_THRESHOLD &&
    stanceAllowsAttack(foe.stance) &&
    canAttackAt(foeProfile, distance)
  ) {
    return { kind: "evade" };
  }

  // ⑤ 스탠스 — 적이 무너지기 직전이면 공세로 전환
  if (foe.hp < AI_OFFENSE_SWITCH_FOE_HP && me.stance !== "offense") {
    return { kind: "stance", stance: "offense" };
  }

  // ⑥ 간합 조정 — 최적보다 멀면 접근(advance=거리 감소), 가까우면 후퇴(retreat=거리 증가)
  let move: DistanceMove = "hold";
  if (distance > profile.optimal[1]) move = "advance";
  else if (distance < profile.optimal[0]) move = "retreat";

  if (!stanceAllowsAttack(me.stance)) {
    // 관측 스탠스에 갇혀 있었다면 공세로 복귀 — AI는 스스로 딜을 포기하는 관측을 택하지 않는다(R1)
    return { kind: "stance", stance: "offense" };
  }
  return { kind: "attack", move };
}

/**
 * 보구 개방 대응 정책. combatMath.pickNpResponse 를 그대로 재수출한다 — T7이 이미
 * 짜둔 단일 소스(맞보구 > 방어 > 회피)를 T8 이 중복 구현하지 않는다.
 */
export { pickNpResponse as pickNpResponsePolicy };

// ─────────────────────────── 헤드리스 AI전 (runAutoCombat) ───────────────────────────

export interface CombatSummary {
  winnerFactionId: number | null;
  reason: CombatEndReason;
  turns: number;
  npFired: { factionId: number }[];
  eliminated: number[];
}

export interface RunAutoCombatOptions {
  /** true 면 결과 요약용 LogEntry만 남기고 턴별 타격 로그를 걷어낸다(스모크 테스트용) */
  quiet?: boolean;
  /** 정책 rng 주입(결정성 테스트용). 미지정 시 state.rng 에서 파생(state.rng 자체는 건드리지 않는다) */
  rng?: Rng;
  initialDistance?: Distance;
  chooser?: Side | null;
  playerStance?: Stance;
  /** T10: "player" 슬롯에 앉힐 진영 (AI vs AI). 미지정 시 실제 플레이어 진영. */
  selfFactionId?: number;
}

/**
 * quiet 모드는 CombatState 필드가 아니라 **결과 로그 후처리**로 구현했다(설계 선택 — 문서화):
 * combatMath/combatReducer 의 개별 log push 지점(hit/miss/observe/...)을 전부 quiet-aware
 * 하게 고치려면 T7 소유 combatMath.ts를 statusMods 스텁 밖까지 건드려야 한다. 대신
 * runAutoCombat이 combat 시작 이후 로그 중 "요약급" 키만 남기고 잘라낸다 — 파이프라인은
 * 100% 동일하게 돌고(결정성 영향 없음), 사용자에게 보이는 로그만 줄어든다.
 */
const SUMMARY_LOG_KEYS = new Set<string>([
  "log.combat.begin",
  "log.combat.npDeclare",
  "log.combat.npFire",
  "log.combat.npCounter",
  "log.combat.npHit",
  "log.combat.defeated",
  "log.combat.luckSave",
  "log.combat.disengaged",
  "log.combat.sealEscape",
  "log.combat.proposeSuccess",
  "log.combat.end",
]);

function filterQuietLog(log: LogEntry[], fromIndex: number): LogEntry[] {
  const before = log.slice(0, fromIndex);
  const during = log.slice(fromIndex).filter((e) => SUMMARY_LOG_KEYS.has(e.key));
  return [...before, ...during];
}

/** confirmRoll 을 pendingRoll 이 사라질 때까지 반복 (플레이어 진영이 섞인 경우의 행운 세이브 배수) */
function drainPendingRoll(state: GameState): GameState {
  let s = state;
  let guard = 0;
  while (s.pendingRoll && guard++ < 50) {
    s = gameReducer(s, { type: "confirmRoll" });
  }
  return s;
}

/**
 * 실 엔진 헤드리스 1:1 전투. combatReducer.resolveTurnHeadless() 를 그대로 반복 호출한다
 * (셸/피해/보구/상태이상이 UI 경로와 완전히 같은 코드를 탄다 — 결과가 갈릴 수 없다).
 * AUTO_COMBAT_MAX_TURNS(30) 도달 시 combatReducer.finishTurn 이 스스로 "turnCap" 으로 닫는다.
 */
export function runAutoCombat(
  state: GameState,
  enemyFactionId: number,
  opts: RunAutoCombatOptions = {},
): { state: GameState; summary: CombatSummary } {
  const logStart = state.log.length;

  const initOpts: InitCombatOptions = {
    enemyFactionId,
    initialDistance: opts.initialDistance ?? 2,
    chooser: opts.chooser ?? null,
    playerStance: opts.playerStance,
    selfFactionId: opts.selfFactionId,
  };

  let s = startCombatActions(initCombat(state, initOpts));
  const rng = opts.rng ?? makeRng(s.rng);

  const npFired: { factionId: number }[] = [];
  let turns = 0;

  while (s.combat && !s.combat.ended && turns < AUTO_COMBAT_MAX_TURNS) {
    const combat = s.combat;
    const playerUnveiledBefore = combat.player.npUnveiled;
    const enemyUnveiledBefore = combat.enemy.npUnveiled;

    const playerCommand = pickCombatCommand(s, "player", rng);
    const enemyCommand = pickCombatCommand(s, "enemy", rng);

    s = resolveTurnHeadless(s, playerCommand, enemyCommand);
    s = drainPendingRoll(s);
    turns += 1;

    if (s.combat) {
      if (!playerUnveiledBefore && s.combat.player.npUnveiled) {
        npFired.push({ factionId: s.combat.player.factionId });
      }
      if (!enemyUnveiledBefore && s.combat.enemy.npUnveiled) {
        npFired.push({ factionId: s.combat.enemy.factionId });
      }
    }
  }

  const finalCombat = s.combat;
  const reason: CombatEndReason = finalCombat?.ended ?? "turnCap";

  let winnerFactionId: number | null = null;
  const eliminated: number[] = [];
  if (finalCombat) {
    if (reason === "playerWin") {
      winnerFactionId = finalCombat.player.factionId;
      eliminated.push(finalCombat.enemy.factionId);
    } else if (reason === "enemyWin") {
      winnerFactionId = finalCombat.enemy.factionId;
      eliminated.push(finalCombat.player.factionId);
    }
  }

  if (opts.quiet) {
    s = { ...s, log: filterQuietLog(s.log, logStart) };
  }

  return {
    state: s,
    summary: { winnerFactionId, reason, turns, npFired, eliminated },
  };
}
