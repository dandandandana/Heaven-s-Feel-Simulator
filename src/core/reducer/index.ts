// OWNED BY T1 (액션 유니온 합성 + 코어 핸들러)
//
// 순수 리듀서. React/i18next 무지. 도메인 태스크는
//   ① 자기 타입 파일에 액션 유니온을 정의하고 (이미 자리 있음)
//   ② 여기에 `import` 1줄 + 위임 `case` 1줄만 추가한다.
// 알 수 없는 액션은 **상태를 그대로(동일 참조) 반환**한다.

import type { CombatAction } from "../combatTypes";
import type { MapAction } from "../mapTypes";
import type { ManaAction } from "../manaTypes";
import type { OperationsAction } from "../operationsTypes";
import type { GameState, GamePhase } from "../state";
import { appendRollRecord, factionById } from "../state";
import { rerollRecord } from "../dice";
import { makeRng } from "../rng";
import { resolvePendingRoll } from "./resume";
import { handleCombatAction } from "./combatReducer";
import { manaReducer } from "./manaReducer";
import { operationsReducer } from "./operations";
import { finalizeCombat } from "./encounter";
import { handleWishConfirmed } from "./endgame";
import { mapReducer } from "../systems/movement";
import type { SkillPrefixes } from "../systems/classSkillFx";
import { findClassSkillRank } from "../systems/classSkillFx";

/** T1 소유 액션. */
export type CoreAction =
  | { type: "confirmRoll" }
  | { type: "rerollDice" }
  | { type: "setWish"; wish: string }
  | { type: "advancePhase" }
  | { type: "loadState"; state: GameState };

/** 합성 유니온 — 도메인이 늘어나면 이 줄에 1개 append. */
export type GameAction =
  | CoreAction
  | CombatAction
  | MapAction
  | ManaAction
  | OperationsAction;

/**
 * 코어 페이즈 전이표.
 * 낮/밤 매크로, 조우, 종결 판정 등 "운영 루프"는 T10(reducer/operations)이 소유한다.
 * 여기엔 도메인 무관한 안전한 전이만 둔다.
 */
const CORE_PHASE_ADVANCE: Partial<Record<GamePhase, GamePhase>> = {
  intro: "dayActions",
  grailWish: "memoir",
  memoir: "gameOver",
};

/**
 * @param prefixes 지역화된 클래스 스킬 접두사 (UI 가 디스패치마다 주입 — 구 useTRPGGame 패턴).
 *   주입되면 state.prefixes 에 실려 전투/시야/이동의 스킬 탐지가 살아난다.
 *   미주입이면 스킬 효과 없이 **동작만** 정상 진행한다 (core 는 스킬명을 스스로 모른다).
 */
export function gameReducer(
  state: GameState,
  action: GameAction,
  prefixes?: SkillPrefixes,
): GameState {
  const current = prefixes && prefixes !== state.prefixes ? { ...state, prefixes } : state;

  switch (action.type) {
    case "confirmRoll":
      return handleConfirmRoll(current);
    case "rerollDice":
      return handleRerollDice(current);
    case "setWish":
      return handleSetWish(current, action.wish);
    case "advancePhase":
      return handleAdvancePhase(current, prefixes);
    case "loadState":
      return prefixes ? { ...action.state, prefixes } : action.state;

    // ── 도메인 위임 (오케스트레이터 배선) ──
    case "combatCommand":
    case "npResponse":
      return handleCombatAction(current, action);

    case "moveServant":
    case "moveMaster":
    case "investigateNode":
    case "occupyLeyline":
      // T10 배선: 기승(riding) 랭크 점수는 지역화된 스킬명 매칭이 필요하다 → prefixes 주입 경로.
      return mapReducer(current, action, {
        ridingScore: ridingScoreOf(current, action.factionId),
      });

    case "manaSupply":
    case "manaTransfer":
    case "skipManaSupply":
      return manaReducer(current, action);

    // ── 운영 루프 (T10) ──
    case "endSegment":
    case "setIntent":
    case "research":
    case "workshopFortify":
    case "ambush":
    case "buildTerritory":
    case "acceptEncounter":
    case "declineEncounter":
    case "beheadDecision":
    case "betrayalDecision":
    case "closeCombat":
      return operationsReducer(current, action, prefixes);

    default:
      return state;
  }
}

/** 진영 서번트의 기승 랭크 점수 (MAP-04 세그먼트 첫 구역이동 무료 판정에 쓰인다) */
function ridingScoreOf(state: GameState, factionId: number): number {
  if (!state.prefixes) return 0;
  const faction = factionById(state, factionId);
  const servant = faction ? state.servantMap[faction.servantId] : undefined;
  if (!servant) return 0;
  return findClassSkillRank(servant, state.prefixes.riding)?.score ?? 0;
}

/** 소원 입력 — grailWish 단계에서 확정하면 회고록으로 넘어간다. */
function handleSetWish(state: GameState, wish: string): GameState {
  if (state.wish === wish && state.phase !== "grailWish") return state;
  const next: GameState = { ...state, wish };
  return state.phase === "grailWish" ? handleWishConfirmed(next) : next;
}

// ─────────────────────────── pendingRoll 핸들러 ───────────────────────────

/** 판정 확정: pendingRoll 제거 → rollLog 적재 → continuation 실행. */
function handleConfirmRoll(state: GameState): GameState {
  const pending = state.pendingRoll;
  if (!pending) return state;

  const record = { ...pending.record, rerollCount: pending.rerollsUsed };
  const rolls = appendRollRecord(state, record);

  const cleared: GameState = {
    ...state,
    ...rolls,
    pendingRoll: null,
  };

  return resolvePendingRoll(cleared, record, pending.resume);
}

/**
 * 재굴림 (운명점). 허용량은 **판정 기회마다 리셋**(pendingRoll.rerollsUsed),
 * 누적 사용량은 fate.totalRerolls 로 기록서까지 간다.
 *
 * 원 spec 을 그대로 재실행하므로 보정·캡·DC 는 바뀌지 않고 눈만 다시 굴러간다.
 * 대항 판정이면 **행위측 눈만** 다시 굴리고 상대 눈은 고정된다 (dice.rerollRecord).
 * record.id 는 유지되므로 확정 시 rollLog 에는 여전히 1건만 남는다.
 */
function handleRerollDice(state: GameState): GameState {
  const pending = state.pendingRoll;
  if (!pending) return state;
  if (pending.rerollsUsed >= state.fate.setting) return state;

  const rng = makeRng(state.rng);
  const rerollsUsed = pending.rerollsUsed + 1;
  const record = rerollRecord(rng, pending.record, pending.spec, rerollsUsed);

  return {
    ...state,
    rng: rng.state(),
    pendingRoll: {
      ...pending,
      record,
      rerollsUsed,
    },
    fate: { ...state.fate, totalRerolls: state.fate.totalRerolls + 1 },
  };
}

function handleAdvancePhase(state: GameState, prefixes?: SkillPrefixes): GameState {
  // 전투 종료 연출이 끝났다 → 오버월드 정산 후 밤 해석을 이어간다 (closeCombat 과 동일 경로)
  if (state.phase === "combatEnd") return finalizeCombat(state, prefixes);

  const next = CORE_PHASE_ADVANCE[state.phase];
  if (!next) return state;
  return { ...state, phase: next };
}
