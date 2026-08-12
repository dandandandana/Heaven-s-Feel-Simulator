// OWNED BY T10 (통합) — 오버월드 친밀도 루프.
// SOURCE: src/engine/affection.ts (FROZEN, import 금지) 의 규칙을 d32 엔진/시드 RNG 위로 이식한다.
//   · 전역 난수 호출 → state.rng 를 통과하는 Rng 인스턴스 (결정성/리플레이)
//   · 티어 임계값은 combatMath.affectionTier 단일 소스를 그대로 쓴다 (중복 정의 금지)
//   · 수치는 전부 data/config/affection.ts (T17 튜닝 대상)
//
// 전투 판정 보정(친밀도 → 롤 보정)은 combatMath.buildBaseMods 가 유일한 소비 지점이다.

import type { PersonalityTag } from "../../data/servantPersonality";
import { getPersonality } from "../../data/servantPersonality";
import {
  ACTION_PREFERENCES,
  BATTLE_ESCAPE_PENALTY,
  BATTLE_LOSS_BASE,
  BATTLE_LOSS_SPAN,
  BATTLE_UPSET_BASE,
  BATTLE_UPSET_SPAN,
  BATTLE_WIN_BASE,
  BATTLE_WIN_SPAN,
  BETRAYAL_CHANCE,
  GAIN_MULTIPLIER,
  INTENT_DISLIKED_BASE,
  INTENT_DISLIKED_SPAN,
  INTENT_LIKED_BASE,
  INTENT_LIKED_SPAN,
  PENALTY_MULTIPLIER,
  REFUSAL_CHANCE,
  SEAL_ESCAPE_DELTA,
  SEAL_FORCE_BASE,
  SEAL_FORCE_SPAN,
} from "../../data/config/affection";
import type { Intent } from "../factionTypes";
import type { Rng } from "../rng";
import type { GameState } from "../state";
import { factionById, updateFaction } from "../state";
import { affectionTier } from "./combatMath";

export { affectionTier };

export function clampAffection(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** 진영의 서번트 성격 태그 */
export function personalityOfFaction(state: GameState, factionId: number): PersonalityTag {
  const faction = factionById(state, factionId);
  if (!faction) return "cool";
  const servant = state.servantMap[faction.servantId];
  return getPersonality(faction.servantId, servant?.class ?? "Saber");
}

/** base ~ base+span-1 정수 (engine 의 `base + floor(random()*span)` 이식) */
function spread(rng: Rng, base: number, span: number): number {
  return base + rng.int(Math.max(1, span));
}

// ─────────────────────────── 밤 정산: 의도 선호 ───────────────────────────

/** 그 밤의 의도가 성격과 맞았는가 (+2~3 × 상승배율 / −3~5 × 하락배율 / 0) */
export function affectionFromIntent(
  rng: Rng,
  intent: Intent,
  personality: PersonalityTag,
): number {
  const pref = ACTION_PREFERENCES[personality];
  if (pref.liked.includes(intent)) {
    return Math.round(spread(rng, INTENT_LIKED_BASE, INTENT_LIKED_SPAN) * GAIN_MULTIPLIER[personality]);
  }
  if (pref.disliked.includes(intent)) {
    return -Math.round(
      spread(rng, INTENT_DISLIKED_BASE, INTENT_DISLIKED_SPAN) * PENALTY_MULTIPLIER[personality],
    );
  }
  return 0;
}

// ─────────────────────────── 전투 결과 정산 ───────────────────────────

export type BattleOutcome = "win" | "loss" | "escape" | "draw";

export function affectionFromBattle(
  rng: Rng,
  outcome: BattleOutcome,
  wasDisadvantaged: boolean,
  personality: PersonalityTag,
): number {
  const gain = GAIN_MULTIPLIER[personality];
  const penalty = PENALTY_MULTIPLIER[personality];

  switch (outcome) {
    case "win":
      return Math.round(
        (wasDisadvantaged
          ? spread(rng, BATTLE_UPSET_BASE, BATTLE_UPSET_SPAN)
          : spread(rng, BATTLE_WIN_BASE, BATTLE_WIN_SPAN)) * gain,
      );
    case "escape":
      return -Math.round(BATTLE_ESCAPE_PENALTY * penalty);
    case "loss":
      return -Math.round(spread(rng, BATTLE_LOSS_BASE, BATTLE_LOSS_SPAN) * penalty);
    default:
      return 0;
  }
}

// ─────────────────────────── 영주 정산 ───────────────────────────

/** 영주 강제 제어(배신 진압) — 가장 큰 하락. */
export function affectionFromForceSeal(rng: Rng, personality: PersonalityTag): number {
  return -Math.round(spread(rng, SEAL_FORCE_BASE, SEAL_FORCE_SPAN) * PENALTY_MULTIPLIER[personality]);
}

/** 영주 도주 = 목숨을 구해준 것 */
export function affectionFromSealEscape(): number {
  return SEAL_ESCAPE_DELTA;
}

// ─────────────────────────── 거부 / 배신 ───────────────────────────

export function refusalChance(affection: number): number {
  return REFUSAL_CHANCE[affectionTier(affection)];
}

export function rollRefusal(rng: Rng, affection: number): boolean {
  const chance = refusalChance(affection);
  return chance > 0 && rng.next() < chance;
}

/** 거부 시 서번트가 제멋대로 고르는 의도 */
export function refusalOverrideIntent(rng: Rng, personality: PersonalityTag): Intent {
  const liked = ACTION_PREFERENCES[personality].liked;
  if (liked.length > 0) return rng.pick(liked);
  return rng.pick(["hunt", "guard", "hide"] as const);
}

export function betrayalChance(affection: number): number {
  return BETRAYAL_CHANCE[affectionTier(affection)];
}

export function rollBetrayal(rng: Rng, affection: number): boolean {
  const chance = betrayalChance(affection);
  return chance > 0 && rng.next() < chance;
}

// ─────────────────────────── 상태 반영 ───────────────────────────

/**
 * 친밀도 변화 반영 + 로그 1건. delta 0 이면 **동일 참조**를 돌려준다(리듀서 규약).
 * 로그는 언제나 키+params (i18n 오염 금지) — 알림 문장은 렌더 레이어가 만든다.
 */
export function applyAffectionDelta(
  state: GameState,
  factionId: number,
  delta: number,
  reasonKey: string,
): GameState {
  if (delta === 0) return state;
  const faction = factionById(state, factionId);
  if (!faction) return state;

  const affection = clampAffection(faction.affection + delta);
  if (affection === faction.affection) return state;

  const next = updateFaction(state, factionId, { affection });
  return {
    ...next,
    log: [
      ...next.log,
      {
        day: state.day,
        segment: state.segment,
        phase: String(state.phase),
        key: "log.war.affection",
        params: { delta, value: affection, tier: affectionTier(affection), reason: reasonKey },
        servantRefs: { A: faction.servantId },
      },
    ],
  };
}
