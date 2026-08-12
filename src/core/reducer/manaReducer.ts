// OWNED BY T4 (MANA) — 스펙 §10. manaSupply.ts(구 엔진, FROZEN)의 만족도·성격 기계를
// d32 판정 엔진(T2) 위로 재배선한다. 산문은 src/data/text/manaSupplyText.ts로 이미 분리됐으므로
// 여기선 result 키(+narrationRef)만 만들고 실제 문장은 렌더 레이어가 뽑는다.
//
// INTEGRATION(orchestrator):
//   - reducer/index.ts는 T4 소유가 아니라 여기서 수정하지 않는다. GameAction 처리 시
//     `case "manaSupply": case "manaTransfer": case "skipManaSupply": return manaReducer(state, action);`
//     3줄을 추가하면 된다 (혹은 action.type이 이 3종일 때 manaReducer로 위임).
//   - reducer/resume.ts의 resolvePendingRoll()에 다음 case를 추가:
//     `case "manaSupplyRoll": return resumeManaRoll(state, record, resume);`
//   - GameState에는 아직 ManaRuntimeState 슬롯이 없다 (manaTypes.ts의 INTEGRATION 주석 참조).
//     applyManaRuntime()은 그 슬롯이 생기기 전까지 호출자가 결과를 별도 보관해야 한다.
//   - handleManaTransfer의 distanceTier(같은 구역/인접/원거리)는 MAP(T3)의 노드 그래프가
//     결정한다. 이 파일은 계산된 tier를 인자로만 받는다 (자체적으로 거리 계산을 하지 않는다).

import type { LogEntry } from "../base";
import { DC_STANDARD, DIE } from "../../data/config/dice";
import {
  APTITUDE_MOD,
  CIRCUIT_BACKLASH_HP,
  INPUT_PENALTY_DIVISOR,
  METHOD_MOD,
  RELATION_MOD,
  SUPPLY_AP,
  SUPPLY_CRIT_BUFF,
  SUPPLY_INPUT_MAX,
  SUPPLY_INPUT_MIN,
} from "../../data/config/mana";
import { getPersonality } from "../../data/servantPersonality";
import type { PersonalityTag } from "../../data/servantPersonality";
import { beginRoll, makeRollRecord } from "../dice";
import type { RollModifier, RollRecord, RollResult } from "../diceTypes";
import type { FactionState } from "../factionTypes";
import type { ManaAction, ManaResume, ManaRuntimeState, ManaSupplyOutcome, ManaSupplyResult, SupplyMethod } from "../manaTypes";
import type { Rng } from "../rng";
import { appendRollRecord, factionById, playerFaction, updateFaction } from "../state";
import type { GameState } from "../state";
import { gainNp, npFromTransfer, transferSideEffects } from "../systems/np";
import type { TransferDistanceTier } from "../systems/np";
import { districtDistanceTier } from "../systems/movement";

// ─────────────────────────── 친밀도 티어 (affection.ts에서 임계값만 복사) ───────────────────────────
// SOURCE: src/engine/affection.ts getTier() — engine은 frozen/import 금지라 임계값만 복제한다.
// hostile<20 / wary<40 / neutral<65 / trusting<80 / intimate<90 / devoted>=90

type RelationTier = keyof typeof RELATION_MOD;

function relationTier(affection: number): RelationTier {
  if (affection < 20) return "hostile";
  if (affection < 40) return "wary";
  if (affection < 65) return "neutral";
  if (affection < 80) return "trusting";
  if (affection < 90) return "intimate";
  return "devoted";
}

// ─────────────────────────── 성격 수용도 (소폭, MANA-06 만족도 정신 계승) ───────────────────────────
// 구 engine/affection.ts의 GAIN_MULTIPLIER/PENALTY_MULTIPLIER와는 별개의 소폭 판정 보정.
// 자유로운 성격(cheerful/saint)은 마력을 받아들이기 쉽고, 까다로운 성격(royal/berserker/avenger)은
// 약간의 거부감을 보정치로 반영한다. 수치는 이 파일 신규 소유(엔진에서 복제한 것이 아니다).
const PERSONALITY_RECEPTIVITY: Record<PersonalityTag, number> = {
  cheerful: 1,
  saint: 1,
  cool: 0,
  tsundere: 0,
  assassin: 0,
  berserker: -1,
  royal: -1,
  avenger: -1,
};

function personalityOf(state: GameState, faction: FactionState): PersonalityTag {
  const servant = state.servantMap[faction.servantId];
  return getPersonality(faction.servantId, servant?.class ?? "Saber");
}

function clampInput(input: number): number {
  return Math.max(SUPPLY_INPUT_MIN, Math.min(SUPPLY_INPUT_MAX, input));
}

function clampAffection100(value: number): number {
  return Math.max(0, Math.min(100, value));
}

// ─────────────────────────── buildSupplyMods (MANA-07) ───────────────────────────

/**
 * 판정 보정 조립: 적성(stat) + 관계보정(situation) + 방식보정(situation) + 투입량 페널티(situation)
 * + 성격 수용도(situation, ±1, PERSONALITY_RECEPTIVITY가 0이면 생략).
 * 전부 kind !== "skill" 이므로 dice.ts의 capMods() 스킬 캡(±6/±9)을 통과하지 않는다 — 의도된 설계.
 */
export function buildSupplyMods(
  faction: FactionState,
  personality: PersonalityTag,
  method: SupplyMethod,
  input: number,
): RollModifier[] {
  const clampedInput = clampInput(input);
  const tier = relationTier(faction.affection);

  const mods: RollModifier[] = [
    { key: "mod.stat.aptitude", kind: "stat", value: APTITUDE_MOD[faction.aptitude] },
    { key: `mod.situation.relation.${tier}`, kind: "situation", value: RELATION_MOD[tier] },
    { key: `mod.situation.method.${method}`, kind: "situation", value: METHOD_MOD[method] },
    {
      key: "mod.situation.inputPenalty",
      kind: "situation",
      value: -Math.round(clampedInput / INPUT_PENALTY_DIVISOR),
    },
  ];

  const receptivity = PERSONALITY_RECEPTIVITY[personality];
  if (receptivity !== 0) {
    mods.push({ key: `mod.situation.personality.${personality}`, kind: "situation", value: receptivity });
  }

  return mods;
}

// ─────────────────────────── resolveSupplyRoll (MANA-04/07) — 핵심 매핑 ───────────────────────────

/**
 * 방식별 margin 밴드:
 *   nat32(자연 32)              → perfect      (DICE-04 대성공이 결과를 덮어쓴다)
 *   nat1 (자연 1)               → criticalFail (DICE-04 대실패가 결과를 덮어쓴다)
 *   margin >= +6                → good
 *   -5 <= margin < +6           → normal
 *   margin < -5                 → poor
 * (ritual은 판정 자체가 없으므로 이 표를 타지 않는다 — 아래 별도 분기)
 */
function classifySupplyResult(result: RollResult): ManaSupplyResult {
  if (result.natural === DIE) return "perfect";
  if (result.natural === 1) return "criticalFail";
  if (result.margin >= 6) return "good";
  if (result.margin >= -5) return "normal";
  return "poor";
}

/** 방식별 NP 환산 배율 (직접 기준). 동조는 SUPPLY_ATTUNE_NP_SCALE로 한 번 더 축소된다. */
const TIER_NP_MULT: Record<ManaSupplyResult, number> = {
  perfect: 1.5,
  good: 1.0,
  normal: 0.8,
  poor: 0.4,
  criticalFail: 0,
};

/** 방식별 친밀도 변화 (직접 기준). 동조는 2배(SUPPLY_ATTUNE_AFFECTION_SCALE)로 증폭된다. */
const TIER_AFFECTION: Record<ManaSupplyResult, number> = {
  perfect: 5,
  good: 2,
  normal: 0,
  poor: -2,
  criticalFail: -5,
};

/** 동조(attune) — 저전달·고친밀도 (MANA-04). */
const SUPPLY_ATTUNE_NP_SCALE = 0.6;
const SUPPLY_ATTUNE_AFFECTION_SCALE = 2;

/**
 * 공급 판정의 핵심 매핑. 의식(ritual)은 result를 쓰지 않는 무판정 확정 변환 —
 * 그 경우 result에 null을 넘긴다. 직접/동조는 dice.ts가 만든 RollResult가 반드시 필요하다.
 */
export function resolveSupplyRoll(
  result: RollResult | null,
  method: SupplyMethod,
  input: number,
  faction: FactionState,
  personality: PersonalityTag,
): ManaSupplyOutcome {
  const servantId = faction.servantId;
  const clampedInput = clampInput(input);

  if (method === "ritual") {
    // MANA-04 의식: 무분산, 투입량대로 확정 변환. 친밀도 변화 없음.
    return {
      result: "normal",
      npDelta: Math.floor(clampedInput * 1.0),
      manaSpent: clampedInput,
      affectionDelta: 0,
      nextCombatBuff: 0,
      masterHpDelta: 0,
      apPenalty: false,
      narrationRef: { personality, result: "normal", servantId },
    };
  }

  if (!result) {
    throw new Error("resolveSupplyRoll: direct/attune 방식은 RollResult가 필요하다");
  }

  const tier = classifySupplyResult(result);
  const isAttune = method === "attune";
  const npScale = isAttune ? SUPPLY_ATTUNE_NP_SCALE : 1;
  const affectionScale = isAttune ? SUPPLY_ATTUNE_AFFECTION_SCALE : 1;

  return {
    result: tier,
    npDelta: Math.floor(clampedInput * TIER_NP_MULT[tier] * npScale),
    manaSpent: clampedInput,
    affectionDelta: Math.round(TIER_AFFECTION[tier] * affectionScale),
    nextCombatBuff: tier === "perfect" ? SUPPLY_CRIT_BUFF : 0,
    masterHpDelta: tier === "criticalFail" ? -CIRCUIT_BACKLASH_HP : 0,
    apPenalty: tier === "criticalFail",
    narrationRef: { personality, result: tier, servantId },
  };
}

// ─────────────────────────── GameState 반영 ───────────────────────────

/**
 * outcome → FactionState(mana/npGauge/affection/masterHp/nextCombatBuff) 불변 갱신 + 로그 1건.
 * rollRef는 여기서 세팅하지 않는다 (ritual은 굴림이 없고, direct/attune 호출자가 알아서
 * appendRollRecord 이후의 rollLog 인덱스를 알고 있으므로 로그에 rollRef를 원하면 호출자가
 * LogEntry를 patch 하는 편이 낫다 — INTEGRATION 지점으로 남겨둔다).
 */
export function applySupplyOutcome(
  state: GameState,
  factionId: number,
  outcome: ManaSupplyOutcome,
): GameState {
  const faction = factionById(state, factionId);
  if (!faction) return state;

  const mana = Math.max(0, faction.mana - outcome.manaSpent);
  const npGauge = gainNp(faction.npGauge, outcome.npDelta);
  const affection = clampAffection100(faction.affection + outcome.affectionDelta);
  const masterHp = Math.max(0, faction.masterHp + outcome.masterHpDelta);
  const nextCombatBuff = outcome.nextCombatBuff > 0 ? outcome.nextCombatBuff : faction.nextCombatBuff;

  const withFaction = updateFaction(state, factionId, {
    mana,
    npGauge,
    affection,
    masterHp,
    nextCombatBuff,
  });

  const entry: LogEntry = {
    day: state.day,
    segment: state.segment,
    phase: String(state.phase),
    // T10: 로그 키 네임스페이스 통일 (`log.<domain>.<event>`) — 결과는 params.result 로 간다.
    key: "log.mana.supply",
    params: {
      result: outcome.result,
      npDelta: outcome.npDelta,
      manaSpent: outcome.manaSpent,
      affectionDelta: outcome.affectionDelta,
    },
    servantRefs: { A: faction.servantId },
  };

  return { ...withFaction, log: [...withFaction.log, entry] };
}

/**
 * ManaRuntimeState 를 **상태에 실제로 반영**한다 (T10 배선).
 * 동조 → 그날 밤 피탐지 취약 / 대실패(회로 역류) → 다음 밤 AP −1.
 */
export function commitManaRuntime(
  state: GameState,
  factionId: number,
  outcome: ManaSupplyOutcome,
  method: SupplyMethod,
): GameState {
  const current = state.manaRuntime ?? {
    vulnerableTonight: [],
    apPenaltyNextNight: [],
    exposedByTransfer: [],
  };
  const next = applyManaRuntime(current, outcome, factionId, method);
  return next === current ? state : { ...state, manaRuntime: next };
}

/**
 * ManaRuntimeState 갱신 (별도 슬롯 — manaTypes.ts의 INTEGRATION 주석 참조).
 * attune 사용 → vulnerableTonight, 대실패(apPenalty) → apPenaltyNextNight.
 */
export function applyManaRuntime(
  mr: ManaRuntimeState,
  outcome: ManaSupplyOutcome,
  factionId: number,
  method: SupplyMethod,
): ManaRuntimeState {
  const vulnerableTonight =
    method === "attune" && !mr.vulnerableTonight.includes(factionId)
      ? [...mr.vulnerableTonight, factionId]
      : mr.vulnerableTonight;

  const apPenaltyNextNight =
    outcome.apPenalty && !mr.apPenaltyNextNight.includes(factionId)
      ? [...mr.apPenaltyNextNight, factionId]
      : mr.apPenaltyNextNight;

  return { ...mr, vulnerableTonight, apPenaltyNextNight };
}

// ─────────────────────────── 마스터 전달 (MANA-01/02) ───────────────────────────

export interface ManaTransferResult {
  state: GameState;
  exposed: boolean;
  /** 25↑ 각인 부담 — 다음 밤 AP -1 (ManaRuntimeState.apPenaltyNextNight로 흡수되어야 함) */
  strains: boolean;
}

/** 마스터→서번트 마력 전달. amount는 진영이 보유한 mana를 넘지 않게 클램프한다. */
export function handleManaTransfer(
  state: GameState,
  factionId: number,
  amount: number,
  distanceTier: TransferDistanceTier,
): ManaTransferResult {
  const faction = factionById(state, factionId);
  if (!faction) return { state, exposed: false, strains: false };

  const spend = Math.max(0, Math.min(amount, faction.mana));
  const npDelta = npFromTransfer(spend, distanceTier);
  const { exposes, strains } = transferSideEffects(spend);

  const withFaction = updateFaction(state, factionId, {
    mana: faction.mana - spend,
    npGauge: gainNp(faction.npGauge, npDelta),
  });

  const entry: LogEntry = {
    day: state.day,
    segment: state.segment,
    phase: String(state.phase),
    key: "log.mana.transfer",
    params: { amount: spend, npDelta, distanceTier },
    servantRefs: { A: faction.servantId },
  };

  return {
    state: { ...withFaction, log: [...withFaction.log, entry] },
    exposed: exposes,
    strains,
  };
}

// ─────────────────────────── 대화형 굴림 흐름 (플레이어) ───────────────────────────

/**
 * 플레이어 공급 시작. ritual은 무판정 즉시 적용, direct/attune은 beginRoll()로
 * pendingRoll을 세우고 phase를 "diceResult"로 넘긴다 (운명점 재굴림은 reducer/index.ts의
 * rerollDice가 그대로 처리 — MANA-08은 별도 코드가 필요 없다).
 */
export function startManaSupply(
  state: GameState,
  action: Extract<ManaAction, { type: "manaSupply" }>,
): GameState {
  const faction = playerFaction(state);
  if (!faction) return state;

  const input = clampInput(action.input);
  const personality = personalityOf(state, faction);
  const apCost = SUPPLY_AP[action.method];
  const withApCost: GameState = { ...state, ap: Math.max(0, state.ap - apCost) };

  if (action.method === "ritual") {
    const outcome = resolveSupplyRoll(null, "ritual", input, faction, personality);
    return commitManaRuntime(
      applySupplyOutcome(withApCost, faction.id, outcome),
      faction.id,
      outcome,
      "ritual",
    );
  }

  const mods = buildSupplyMods(faction, personality, action.method, input);
  return beginRoll(
    withApCost,
    { mods, dc: DC_STANDARD },
    { actorFactionId: faction.id, purposeKey: "roll.purpose.manaSupply" },
    { kind: "manaSupplyRoll", method: action.method, input },
  );
}

/**
 * pendingRoll 확정 후 continuation. reducer/resume.ts의 resolvePendingRoll()에
 * `case "manaSupplyRoll": return resumeManaRoll(state, record, resume);` 로 연결한다.
 */
export function resumeManaRoll(
  state: GameState,
  record: RollRecord,
  resume: Extract<ManaResume, { kind: "manaSupplyRoll" }>,
): GameState {
  const faction = playerFaction(state);
  if (!faction) return state;

  const personality = personalityOf(state, faction);
  const outcome = resolveSupplyRoll(record.result, resume.method, resume.input, faction, personality);
  const applied = applySupplyOutcome(state, faction.id, outcome);
  return commitManaRuntime(applied, faction.id, outcome, resume.method);
}

// ─────────────────────────── AI 공급 (즉시 해석) ───────────────────────────

/**
 * AI 진영의 공급을 즉시 해석한다. `rng`는 호출자(아마도 밤 처리 루프)가 이미
 * `makeRng(state.rng)`로 만들어 여러 AI 행동에 걸쳐 재사용 중인 인스턴스를 그대로 받는다 —
 * 매 호출마다 다시 파생시키지 않고, 매 호출 직후 state.rng를 스냅샷해 결정성을 유지한다.
 */
export function resolveAISupply(
  state: GameState,
  rng: Rng,
  factionId: number,
  method: SupplyMethod,
  input: number,
): GameState {
  const faction = factionById(state, factionId);
  if (!faction) return state;

  const personality = personalityOf(state, faction);
  const clampedInput = clampInput(input);
  const apCost = SUPPLY_AP[method];
  const withApCost: GameState = { ...state, ap: Math.max(0, state.ap - apCost) };

  if (method === "ritual") {
    const outcome = resolveSupplyRoll(null, "ritual", clampedInput, faction, personality);
    return commitManaRuntime(
      applySupplyOutcome(withApCost, factionId, outcome),
      factionId,
      outcome,
      "ritual",
    );
  }

  const mods = buildSupplyMods(faction, personality, method, clampedInput);
  const record = makeRollRecord(rng, { mods, dc: DC_STANDARD }, {
    id: withApCost.nextRollId,
    day: withApCost.day,
    actorFactionId: factionId,
    purposeKey: "roll.purpose.manaSupply",
  });

  const withRng: GameState = { ...withApCost, rng: rng.state() };
  const withRoll: GameState = { ...withRng, ...appendRollRecord(withRng, record) };

  const outcome = resolveSupplyRoll(record.result, method, clampedInput, faction, personality);
  return commitManaRuntime(
    applySupplyOutcome(withRoll, factionId, outcome),
    factionId,
    outcome,
    method,
  );
}

// ─────────────────────────── 액션 디스패처 ───────────────────────────

/**
 * ManaAction 위임 진입점. reducer/index.ts는 이 함수 하나만 호출하면 된다
 * (INTEGRATION 주석 참조 — 실제 case 배선은 orchestrator가 index.ts에 추가).
 */
export function manaReducer(state: GameState, action: ManaAction): GameState {
  switch (action.type) {
    case "manaSupply":
      return startManaSupply(state, action);
    case "manaTransfer": {
      const faction = playerFaction(state);
      if (!faction) return state;
      // T10 배선: 전달 효율은 마스터↔서번트의 **구역 거리**로 갈린다 (MANA-02).
      const tier = districtDistanceTier(faction.masterNode, faction.servantNode);
      const result = handleManaTransfer(state, faction.id, action.amount, tier);

      // 부작용도 런타임에 실제로 적재한다: 대량 전달 = 위치 노출 / 각인 부담 = 다음 밤 AP −1
      const runtime = result.state.manaRuntime ?? {
        vulnerableTonight: [],
        apPenaltyNextNight: [],
        exposedByTransfer: [],
      };
      const exposedByTransfer =
        result.exposed && !runtime.exposedByTransfer.includes(faction.id)
          ? [...runtime.exposedByTransfer, faction.id]
          : runtime.exposedByTransfer;
      const apPenaltyNextNight =
        result.strains && !runtime.apPenaltyNextNight.includes(faction.id)
          ? [...runtime.apPenaltyNextNight, faction.id]
          : runtime.apPenaltyNextNight;

      return {
        ...result.state,
        manaRuntime: { ...runtime, exposedByTransfer, apPenaltyNextNight },
      };
    }
    case "skipManaSupply":
      return state;
    default:
      return state;
  }
}
