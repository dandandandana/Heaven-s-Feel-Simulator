// OWNED BY T8 (전투 — 상태이상) — 스펙 §7.5 CBT-19/20, 플랜 §3.
// combatReducer(T6 셸) / combatMath(T7, statusMods 스텁)가 이 파일의 함수만 호출한다.
//
// ── 행운 세이브 파킹에 관한 설계 노트 (중요) ─────────────────────────────────
// 저주 도트 / 출혈은 combatMath.applyDamage 를 거치지 않고 이 파일이 직접 HP를 스레딩한다.
// 이유: applyDamage → resolveLuckSave 의 인터랙티브 파킹(LUCK_SAVE_INTERACTIVE)은
//   ① TurnContinuation을 들고 있는 "정상 공격 스텝" 재개, 또는
//   ② "턴 진입 전 보구 해석"(turn:null → resume이 finishTurn을 처음부터 재호출)
// 이 두 케이스만 안전하게 재개되도록 짜여 있다(reducer/resume.ts, 수정 금지).
// 상태이상 도트는 finishTurn 도중(저주) 또는 턴 진입 직전(출혈·전진)처럼 **그 두 케이스에
// 맞지 않는 지점**에서 발생하므로, 같은 파킹 경로를 타면 재개 시 finishTurn이 이미 끝낸
// 부기(거리 유지 카운트·태세붕괴 감소·NP 재생 등)를 처음부터 다시 돌며 이중 처리한다.
// resume.ts에 새 case를 추가할 수 없는 T8 범위 제약상, 상태이상 유발 치명 피해의 행운
// 세이브는 **항상 인라인으로** 해석한다(전투 타격으로 인한 치명 피해는 T7 설계 그대로
// 인터랙티브 유지된다). 판정식 자체는 combatMath.luckSaveSpec/applyLuckSaveResult 를
// 그대로 재사용하므로 결과 분포는 동일하다 — 달라지는 것은 "UI가 멈추는지" 뿐이다.
//
// 광화(Mad Enhancement)의 "자기 스킬봉쇄 + 스탯 버프"는 효과 프리미티브 테이블(T9 DATA,
// stat_buff/state_apply)이 조립하는 몫이라 이 파일에는 발생원 훅이 없다 — T9가
// applyStatusToSide(state, side, "skillSeal", 1, N) 을 호출하면 그대로 맞물린다.

import {
  BLEED_DAMAGE,
  CASTER_HIT_INFLICT_CURSE_STACKS,
  CASTER_HIT_INFLICT_CURSE_TURNS,
  CRIT_INFLICT_BLEED_STACKS,
  CRIT_INFLICT_BLEED_TURNS,
  CURSE_DOT_DAMAGE,
  CURSE_ROLL_PENALTY_PER_STACK,
  DAZE_DEFENSE_PENALTY_PER_STACK,
  FEAR_ATTACK_PENALTY_PER_STACK,
  FEAR_FORCE_HOLD_STACKS,
  MAX_STACKS,
} from "../../data/config/statuses";
import { resolveRollNow } from "../dice";
import type { RollModifier, RollRecord } from "../diceTypes";
import type { GameState } from "../state";
import {
  applyLuckSaveResult,
  entry,
  hasStatus,
  luckSaveSpec,
  servantOf,
  sideOf,
  withCombat,
} from "./combatMath";
import type { Side } from "./combatMath";
import type { CombatantState, DistanceMove, StatusId, StatusInstance } from "../combatTypes";

export {
  CASTER_HIT_INFLICT_CURSE_STACKS,
  CASTER_HIT_INFLICT_CURSE_TURNS,
  CRIT_INFLICT_BLEED_STACKS,
  CRIT_INFLICT_BLEED_TURNS,
  MAX_STACKS,
};

function pushLog(state: GameState, entryValue: ReturnType<typeof entry>): GameState {
  return { ...state, log: [...state.log, entryValue] };
}

function stacksOf(combatant: CombatantState, id: StatusId): number {
  return combatant.statuses.find((s) => s.id === id)?.stacks ?? 0;
}

// ─────────────────────────── 스택/지속 병합 (CBT-20) ───────────────────────────

/**
 * 상태 1건을 병합 적용한다. 스택은 더하되 MAX_STACKS(3)에서 캡, 지속 턴은 더 긴 쪽으로 갱신.
 * 순수 함수 — CombatantState를 복제해 돌려준다(원본 불변).
 */
export function applyStatus(
  combatant: CombatantState,
  id: StatusId,
  stacks: number,
  turns: number,
): CombatantState {
  const existing = combatant.statuses.find((s) => s.id === id);
  const nextStacks = Math.min(MAX_STACKS, (existing?.stacks ?? 0) + stacks);
  const nextTurns = Math.max(existing?.turns ?? 0, turns);
  const others = combatant.statuses.filter((s) => s.id !== id);
  const merged: StatusInstance = { id, stacks: nextStacks, turns: nextTurns };
  return { ...combatant, statuses: [...others, merged] };
}

/** GameState 스레딩 버전 — R1 발생원(크리티컬/캐스터 평타 등)이 호출하는 지점. */
export function applyStatusToSide(
  state: GameState,
  side: Side,
  id: StatusId,
  stacks: number,
  turns: number,
): GameState {
  if (!state.combat) return state;
  return withCombat(state, (c) => {
    if (side === "player") c.player = applyStatus(c.player, id, stacks, turns);
    else c.enemy = applyStatus(c.enemy, id, stacks, turns);
  });
}

// ─────────────────────────── 판정 보정 (SEAM T8 → combatMath.statusMods) ───────────────────────────

/**
 * 상태이상 판정 보정. combatMath.statusMods()가 이 함수로 위임한다.
 *   저주  −1×스택 (전 판정 — attack/defense/distance 전부)
 *   공포  −2×스택 (공격 판정만)
 *   현혹  −3×스택 (방어 판정만)
 * 스턴/스킬봉쇄/보구봉쇄는 이진 상태라 여기 값이 없다(행동 자체가 막히거나 커맨드가 거부된다).
 */
export function statusRollMods(
  combatant: CombatantState,
  context: "attack" | "defense" | "distance",
): RollModifier[] {
  const mods: RollModifier[] = [];

  const curse = stacksOf(combatant, "curse");
  if (curse > 0) {
    mods.push({ key: "mod.status.curse", kind: "status", value: CURSE_ROLL_PENALTY_PER_STACK * curse });
  }
  if (context === "attack") {
    const fear = stacksOf(combatant, "fear");
    if (fear > 0) {
      mods.push({ key: "mod.status.fear", kind: "status", value: FEAR_ATTACK_PENALTY_PER_STACK * fear });
    }
  }
  if (context === "defense") {
    const daze = stacksOf(combatant, "daze");
    if (daze > 0) {
      mods.push({ key: "mod.status.daze", kind: "status", value: DAZE_DEFENSE_PENALTY_PER_STACK * daze });
    }
  }
  return mods;
}

// ─────────────────────────── 강제 이동 (공포) ───────────────────────────

/**
 * 공포 ≥2스택 이면 "접근" 의도를 "유지"로 강제한다.
 * 태세붕괴/스턴의 전면 강제(hold)는 combatReducer.effectiveMove가 이 함수보다
 * **먼저** 처리한다(이중 적용 방지) — 이 함수는 그 나머지 케이스(공포)만 다룬다.
 */
export function forcedMove(combatant: CombatantState, intended: DistanceMove): DistanceMove {
  if (intended === "advance" && stacksOf(combatant, "fear") >= FEAR_FORCE_HOLD_STACKS) {
    return "hold";
  }
  return intended;
}

// ─────────────────────────── 행동 스킵 (스턴/태세붕괴) ───────────────────────────

/** 이 턴 행동이 통째로 스킵되는가 (스턴 또는 태세붕괴 잔여 턴 > 0) */
export function isActionSkipped(combatant: CombatantState): boolean {
  return hasStatus(combatant, "stun") || combatant.postureBrokenTurns > 0;
}

// ─────────────────────────── 관측 신뢰도 (현혹) ───────────────────────────

/** 현혹 상태면 관측 판정의 대성공을 성공으로 강등한다 ("관측 결과 불신") */
export function downgradeDazedRecord(combatant: CombatantState, record: RollRecord): RollRecord {
  if (!hasStatus(combatant, "daze") || record.result.outcome !== "critSuccess") return record;
  return { ...record, result: { ...record.result, outcome: "success" } };
}

// ─────────────────────────── 상태이상 유발 피해 (도트/출혈) ───────────────────────────

/**
 * 상태이상 유발 피해 공통 처리. combatMath.applyDamage 를 쓰지 않는 이유는 파일
 * 상단 설계 노트 참조 — 행운 세이브를 **항상 인라인**으로 해석해 재진입 이중처리를 피한다.
 */
function applyStatusDamage(
  state: GameState,
  side: Side,
  amount: number,
  logParams: Record<string, string | number>,
): GameState {
  const combat = state.combat;
  if (!combat) return state;

  let next = withCombat(state, (c) => {
    const target = sideOf(c, side);
    target.hp = Math.max(0, target.hp - amount);
  });

  const afterCombat = next.combat;
  if (!afterCombat) return next;
  const target = sideOf(afterCombat, side);

  next = pushLog(
    next,
    entry(next, "log.combat.statusDamage", { side, damage: amount, hp: target.hp, ...logParams }),
  );

  if (target.hp <= 0 && !target.luckSaveUsed) {
    const servant = servantOf(next, target.factionId);
    const rolled = resolveRollNow(next, luckSaveSpec(servant), {
      turn: afterCombat.turn,
      actorFactionId: target.factionId,
      purposeKey: "roll.purpose.luckSave",
    });
    next = applyLuckSaveResult(rolled.state, side, rolled.record);
  }

  return next;
}

/**
 * 턴 종료 상태이상 처리 — 저주 도트(고정 3) 적용 + 전 상태 지속 감소 + 만료 해제.
 * combatReducer.finishTurn 이 양측(player/enemy) 각각 1회씩 호출한다.
 */
export function tickStatuses(state: GameState, side: Side): GameState {
  const combat = state.combat;
  if (!combat) return state;

  let next = state;
  const combatant = sideOf(combat, side);

  if (hasStatus(combatant, "curse")) {
    next = applyStatusDamage(next, side, CURSE_DOT_DAMAGE, { status: "curse" });
  }

  const afterDot = next.combat;
  if (!afterDot) return next;

  const bearer = sideOf(afterDot, side);
  const ticked = bearer.statuses.map((s) => ({ ...s, turns: s.turns - 1 }));
  const expired = ticked.filter((s) => s.turns <= 0);
  const remaining = ticked.filter((s) => s.turns > 0);

  next = withCombat(next, (c) => {
    sideOf(c, side).statuses = remaining;
  });
  for (const status of expired) {
    next = pushLog(next, entry(next, "log.combat.statusExpired", { side, status: status.id }));
  }
  return next;
}

/** 출혈 — 피격 또는 "전진" 커맨드 시 고정 4 피해 (스택 무관, 있으면 발동) */
export function bleedOnEvent(
  state: GameState,
  side: Side,
  event: "hitTaken" | "advance",
): GameState {
  const combat = state.combat;
  if (!combat) return state;
  if (!hasStatus(sideOf(combat, side), "bleed")) return state;
  return applyStatusDamage(state, side, BLEED_DAMAGE, { status: "bleed", trigger: event });
}
