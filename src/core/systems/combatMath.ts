// OWNED BY T7 (CBT-B) — 피해 파이프라인 / 보구 / 행운 세이브.
//
// 스펙 §7.1(고정 HP·ATK) · §6.4+부록 B(행운 세이브 DICE-13) · §7.6(보구 개방·대응 1턴)
// · §8 INFO-10(진명 미특정 페널티) · MANA-01(NP 게이지 경제).
//
// ── 이 파일의 계약 ────────────────────────────────────────────────────────
//   ① **보정 조립은 buildBaseMods() 한 곳에서만** 한다.
//      스탯·스탠스·간합·태세붕괴·상태이상·친밀도·공급버프·정보 보정이 전부 여기로 모인다.
//      구 엔진이 4곳에서 옵션을 조립하다 "영주 경로에서 친밀도 누락" 버그를 냈던 지점이다.
//   ② 순수 계산(computeAttackOutcome / computeStrikeDamage / npRankMultiplier / affectionRollMod)
//      과 상태 스레딩(applyAttackFromRecord / applyDamage / resolveNp)을 분리한다.
//      전자는 굴림을 모르고, 후자는 **오직 dice.ts 를 통해서만** 굴린다.
//   ③ 상태 스레딩 함수는 `state.combat` 을 **복제해 교체**한다 (호출자가 준 클론을 변형하지 않는다).
//      → 판정 중간에 pendingRoll 로 파킹해도 상태가 언제나 일관된다.
//
// combatReducer(T6 셸) 는 이 파일의 함수만 호출한다. 역방향 import 는 없다(순환 금지).

import type { Servant } from "../../data/types";
import { statRankToScore } from "../../data/types";
import {
  CLASS_RANGE,
  canAttackAt,
  rangePenaltyAt,
} from "../../data/config/classes";
import type { ClassRangeProfile } from "../../data/config/classes";
import {
  AFFECTION_ROLL_MOD,
  ATK_BASE,
  CRIT_BONUS_DMG,
  DMG_REDUCE,
  DMG_REDUCE_CRIT,
  DISENGAGE_DISTANCE,
  ESCAPE_PENALTY_DAYS,
  ESCAPE_PENALTY_ROLL_MOD,
  HP_MAX,
  LUCK_SAVE_INTERACTIVE,
  LUCK_SURVIVE_HP,
  MIN_DAMAGE,
  NP_BASE_DMG,
  NP_GAUGE_FULL,
  NP_GUARD_ROLL_BONUS,
  NP_RANK_MULT,
  NP_RANK_PLUS_STEP,
  OBSERVE_CLUES_CRIT,
  OBSERVE_CLUES_SUCCESS,
  OVERWHELM_BONUS_DMG,
  POSTURE_BREAK_TURNS,
} from "../../data/config/combat";
import {
  DC_HARD,
  DC_STANDARD,
  DIE,
  LUCK_SAVE_DC,
  LUCK_SAVE_SITUATION,
  OVERWHELM_MARGIN,
} from "../../data/config/dice";
import type { LogEntry } from "../base";
import type { RollModifier, RollOutcome, RollRecord } from "../diceTypes";
import { beginRoll, resolveRollNow, statBonus } from "../dice";
import type { GameState, RollSpec } from "../state";
import { factionById, updateFaction } from "../state";
import type { FactionState } from "../factionTypes";
import type { IntelMatrix } from "../intelTypes";
import {
  addClue,
  canGuardNp,
  clueFromObserveStance,
  effectiveInfoBonus,
  getIntel,
  grantTrueNameToAll,
  npEvadePenalty,
} from "./intel";
import { combatSkillMods } from "./classSkillFx";
import { NP_GAIN_ATTACK, NP_GAIN_HIT_TAKEN, gainNp, npRegenPerTurn } from "./np";
import { postureBreakMods, stanceAllowsAttack, stanceMods } from "./stances";
// SEAM(T8): statusMods() 스텁이 위임하는 실제 구현. 순환 의존(statuses.ts가 이 파일의
// sideOf/hasStatus/entry/withCombat 등을 가져다 쓴다) — 둘 다 함수 본문 안에서만
// 서로를 호출하므로 모듈 평가 시점 순환 문제는 없다.
import { statusRollMods } from "./statuses";
import type {
  CombatSide,
  CombatState,
  CombatantState,
  Distance,
  NpResponse,
  NpResponseResolved,
  StatusId,
  TurnContinuation,
} from "../combatTypes";

// ─────────────────────────────── 소도구 ───────────────────────────────

export type Side = CombatSide;

export const OTHER: Record<Side, Side> = { player: "enemy", enemy: "player" };

export function sideOf(combat: CombatState, side: Side): CombatantState {
  return side === "player" ? combat.player : combat.enemy;
}

export function servantOf(state: GameState, factionId: number): Servant | null {
  const faction = factionById(state, factionId);
  if (!faction) return null;
  return state.servantMap[faction.servantId] ?? null;
}

/** 스탯 점수 (E=3 ~ EX=8). 데이터 누락 시 중앙값 5.5 */
export function statScore(servant: Servant | null, key: keyof Servant["stats"]): number {
  if (!servant) return 5.5;
  return statRankToScore(servant.stats[key]) ?? 5.5;
}

export function profileOf(servant: Servant | null): ClassRangeProfile {
  return servant ? CLASS_RANGE[servant.class] : CLASS_RANGE.Saber;
}

export function hasStatus(combatant: CombatantState, id: StatusId): boolean {
  return combatant.statuses.some((s) => s.id === id);
}

export function clampDistance(value: number): Distance {
  const clamped = Math.max(0, Math.min(DISENGAGE_DISTANCE, Math.round(value)));
  return clamped as Distance;
}

/** CombatState 깊은-얕은 복제 (지역 변형용 — 원본은 절대 손대지 않는다) */
export function cloneCombat(combat: CombatState): CombatState {
  return {
    ...combat,
    player: { ...combat.player, statuses: combat.player.statuses.map((s) => ({ ...s })) },
    enemy: { ...combat.enemy, statuses: combat.enemy.statuses.map((s) => ({ ...s })) },
    pendingNp: combat.pendingNp ? { ...combat.pendingNp } : null,
  };
}

/** 로그 1건 (지역화 문자열 금지 — 키 + params 만) */
export function entry(
  state: GameState,
  key: string,
  params: Record<string, string | number> = {},
  servantRefs?: Record<string, number>,
): LogEntry {
  const base: LogEntry = {
    day: state.day,
    segment: state.segment,
    phase: String(state.phase),
    key,
    params,
  };
  if (servantRefs) base.servantRefs = servantRefs;
  return base;
}

function pushLog(state: GameState, ...entries: LogEntry[]): GameState {
  return { ...state, log: [...state.log, ...entries] };
}

/** combat 클론을 만들어 변형한 뒤 새 GameState 로 갈아끼운다 */
export function withCombat(state: GameState, mutate: (combat: CombatState) => void): GameState {
  if (!state.combat) return state;
  const combat = cloneCombat(state.combat);
  mutate(combat);
  return { ...state, combat };
}

/** 판정이 pendingRoll 로 파킹됐는가 (턴 스텝 머신의 중단 신호) */
export function isParked(state: GameState): boolean {
  return state.pendingRoll !== null;
}

function isPlayerSide(state: GameState, combat: CombatState, side: Side): boolean {
  const faction = factionById(state, sideOf(combat, side).factionId);
  return faction?.isPlayer === true;
}

function factionOf(state: GameState, combat: CombatState, side: Side): FactionState | undefined {
  return factionById(state, sideOf(combat, side).factionId);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

// ─────────────────────── 친밀도 → 판정 보정 (플랜 §6) ───────────────────────

export type AffectionTier = keyof typeof AFFECTION_ROLL_MOD;

/**
 * SOURCE: src/engine/affection.ts getTier() — engine 은 frozen 이라 임계값만 복제한다.
 * hostile<20 / wary<40 / neutral<65 / trusting<80 / intimate<90 / devoted>=90
 */
export function affectionTier(affection: number): AffectionTier {
  if (affection < 20) return "hostile";
  if (affection < 40) return "wary";
  if (affection < 65) return "neutral";
  if (affection < 80) return "trusting";
  if (affection < 90) return "intimate";
  return "devoted";
}

export function affectionRollMod(affection: number): number {
  return AFFECTION_ROLL_MOD[affectionTier(affection)];
}

// ─────────────────────── 상태이상 보정 (SEAM T8) ───────────────────────

/**
 * SEAM(T8) — 상태이상 7종(CBT-19)의 판정 보정.
 * 저주 −1(전 판정) / 공포 −2(공격) / 현혹 −3(방어) … 은 T8(systems/statuses.ts)이 채운다.
 * T7은 **조립 지점만** 뚫어 둔다 — 여기 한 줄이 곧 상태이상이 전투 전체에 먹는 경로다.
 *
 * T8: ModPurpose("attack"|"defense"|"evade")를 statusRollMods의 3-context
 * ("attack"|"defense"|"distance")로 사상한다 — "evade"도 "맞지 않으려는" 판정이라
 * 현혹의 방어 페널티 대상에 포함시킨다(distance 컨텍스트는 combatReducer의
 * distanceContestMods가 직접 statusRollMods를 호출한다 — 여긴 attack/defense/evade만).
 */
export function statusMods(combatant: CombatantState, purpose: ModPurpose): RollModifier[] {
  const context: "attack" | "defense" = purpose === "attack" ? "attack" : "defense";
  return statusRollMods(combatant, context);
}

// ─────────────────────── 보정 조립 (단일 진입점) ───────────────────────

/** 보정이 적용되는 판정 맥락. attack=명중 / defense=피격 버티기 / evade=회피 */
export type ModPurpose = "attack" | "defense" | "evade";

export interface SideRef {
  state: GameState;
  combat: CombatState;
  side: Side;
}

const STAT_BY_PURPOSE: Record<ModPurpose, keyof Servant["stats"]> = {
  // CBT-02 근력 → 명중 / CBT-03 내구 → 피해 감소·버티기 / CBT-04 민첩 → 회피
  attack: "strength",
  defense: "endurance",
  evade: "agility",
};

/**
 * **모든 전투 판정 보정의 단일 조립 지점.**
 *
 *   스탯(CBT-02~04) + 스탠스(§7.4) + 클래스 간합 rollMod(CBT-11) + 태세붕괴(OPEN-03)
 *   + 상태이상(SEAM T8) + 친밀도 티어 + 마력공급 대성공 버프 + 정보 보정(INFO-02~06)
 *
 * 값이 0인 보정은 버린다 (DiceRollCard 노이즈 방지).
 */
export function buildBaseMods(ref: SideRef, purpose: ModPurpose): RollModifier[] {
  const { state, combat, side } = ref;
  const combatant = sideOf(combat, side);
  const servant = servantOf(state, combatant.factionId);
  const faction = factionOf(state, combat, side);
  const mods: RollModifier[] = [];

  // ① 스탯
  const statKey = STAT_BY_PURPOSE[purpose];
  mods.push({
    key: `mod.stat.${statKey}`,
    kind: "stat",
    value: statBonus(statScore(servant, statKey)),
  });

  // ② 스탠스 (공세 +2공/−2방 · 견제 −2공/+2방)
  mods.push(...stanceMods(combatant.stance, purpose === "attack" ? "attack" : "defense"));

  // ③ 클래스 간합 판정 보정 (CBT-11) — 공격측만. 피해 배율은 computeStrikeDamage 몫.
  if (purpose === "attack") {
    const rollMod = rangePenaltyAt(profileOf(servant), combat.distance).rollMod;
    if (rollMod) {
      mods.push({ key: "mod.range.penalty", kind: "situation", value: rollMod });
    }
  }

  // ④ 태세 붕괴 (OPEN-03: 방어 −6). 공격 판정에는 먹이지 않는다 — 애초에 무행동이므로.
  if (purpose !== "attack") mods.push(...postureBreakMods(combatant));

  // ⑤ 상태이상 (SEAM T8)
  mods.push(...statusMods(combatant, purpose));

  // ⑤-b 클래스 스킬 (T9 효과 프리미티브 → roll_bonus). state.prefixes 가 주입돼 있을 때만
  //      탐지된다(core 는 지역화된 스킬명을 스스로 해석하지 않는다). DICE-07 캡은 dice.capMods 가 건다.
  if (servant && state.prefixes) {
    mods.push(...combatSkillMods(servant, state.prefixes, purpose === "attack" ? "attack" : "defense"));
  }

  // ⑥ 친밀도 티어 (구 엔진의 승률 보너스를 롤 보정으로 전환)
  if (faction) {
    const value = affectionRollMod(faction.affection);
    if (value !== 0) {
      mods.push({
        key: `mod.affection.${affectionTier(faction.affection)}`,
        kind: "situation",
        value,
      });
    }
  }

  // ⑥-b 이탈 페널티 (T10) — 도주한 진영은 회복될 때까지 모든 전투 판정에서 손해를 본다.
  //      필드를 세우는 곳은 endCombat(applyEscapePenalty), 소멸은 nightEnd 의 일수 틱.
  if (faction && faction.escapePenaltyDaysLeft > 0) {
    mods.push({
      key: "mod.situation.escapePenalty",
      kind: "situation",
      value: ESCAPE_PENALTY_ROLL_MOD,
    });
  }

  // ⑦ 마력공급 대성공 버프 (MANA-04) — 다음 전투 1회. endCombat 에서 소모(0)된다.
  if (faction && faction.nextCombatBuff !== 0) {
    mods.push({
      key: "mod.buff.manaSupply",
      kind: "situation",
      value: faction.nextCombatBuff,
    });
  }

  // ⑧ 정보 보정 (INFO-02~06) — 상대를 아는 만큼. 플레이어 ≤+6 / AI ≤+2.
  //
  // DICE-01 은 정보보정을 **판정 일반**의 항으로 규정한다(명중 전용이 아니다).
  // 명중에만 얹으면 약캐가 정보로 살 수 있는 것은 피해 레이스의 절반뿐이라
  // §8.1 "약캐 역전 계산"이 성립하지 않는다 — 상대의 수를 읽으면 피하기도 쉬워진다.
  // 상한(INFO-04 +6)은 판정당 적용이므로 이 확장으로 깨지지 않는다.
  if (state.intel) {
    const foeFactionId = sideOf(combat, OTHER[side]).factionId;
    const intel = getIntel(state.intel, combatant.factionId, foeFactionId);
    const value = effectiveInfoBonus(intel, faction?.isPlayer === true);
    if (value !== 0) mods.push({ key: "mod.info", kind: "info", value });
  }

  return mods.filter((mod) => mod.value !== 0);
}

// ─────────────────────── 명중 대항 (순수) ───────────────────────

/**
 * 명중 대항 스펙. `actor` 가 굴림의 a측이 된다.
 *
 * 플레이어 판정은 언제나 a측으로 세운다 — dice.rerollRecord 가 a측 눈만 다시 굴리므로
 * 운명점(§6.3)이 "내 주사위"에만 작용하게 하려면 이 규약이 필요하다.
 * 동점은 **방어측 우세** (때리는 쪽이 동점으로 이득 보지 않는다, DICE-05).
 */
export function attackRollSpec(
  state: GameState,
  combat: CombatState,
  attacker: Side,
  defenderEvading: boolean,
  actor: Side,
): RollSpec {
  const attackerMods = buildBaseMods({ state, combat, side: attacker }, "attack");
  const defenderMods = buildBaseMods(
    { state, combat, side: OTHER[attacker] },
    defenderEvading ? "evade" : "defense",
  );
  const aIsAttacker = actor === attacker;
  return {
    mods: aIsAttacker ? attackerMods : defenderMods,
    opposedMods: aIsAttacker ? defenderMods : attackerMods,
    advantaged: aIsAttacker ? "b" : "a",
  };
}

export interface AttackRoll {
  attackerNatural: number;
  defenderNatural: number;
  attackerWon: boolean;
  /** 총합 여유차 (항상 ≥ 0) */
  margin: number;
}

/** RollRecord(대항) 를 "누가 a측이었는가" 와 무관한 형태로 정규화한다 */
export function readAttackRecord(record: RollRecord, aIsAttacker: boolean): AttackRoll {
  const aNatural = record.result.natural;
  const bNatural = record.opposed?.result.natural ?? 0;
  const aWon = record.opposed ? record.opposed.won : true;
  return {
    attackerNatural: aIsAttacker ? aNatural : bNatural,
    defenderNatural: aIsAttacker ? bNatural : aNatural,
    attackerWon: aIsAttacker ? aWon : !aWon,
    margin: Math.abs(record.result.margin),
  };
}

export interface AttackOutcome {
  /** 자연 1 — 헛손질 + 자기 태세 붕괴 */
  fumble: boolean;
  hit: boolean;
  /** 자연 32 */
  crit: boolean;
  /** 대항 압도 (margin ≥ 10) */
  overwhelm: boolean;
  /** 피해 감소 판정 **전** 피해량 */
  rawDamage: number;
}

/**
 * CBT-01 피해식 — 랭크 비례 배율은 없다 (보구만이 랭크에 비례).
 *   round(ATK_BASE × 간합 배율) + 대성공 보너스 + 압도 보너스
 */
export function computeStrikeDamage(
  profile: ClassRangeProfile,
  distance: number,
  crit: boolean,
  overwhelm: boolean,
): number {
  const mult = rangePenaltyAt(profile, distance).dmgMult ?? 1;
  let damage = Math.round(ATK_BASE * mult);
  if (crit) damage += CRIT_BONUS_DMG;
  if (overwhelm) damage += OVERWHELM_BONUS_DMG;
  return damage;
}

export function computeAttackOutcome(
  roll: AttackRoll,
  profile: ClassRangeProfile,
  distance: number,
): AttackOutcome {
  const fumble = roll.attackerNatural === 1;
  const crit = roll.attackerNatural === DIE;
  const hit = !fumble && roll.attackerWon;
  const overwhelm = hit && roll.margin >= OVERWHELM_MARGIN;
  return {
    fumble,
    hit,
    crit,
    overwhelm,
    rawDamage: hit ? computeStrikeDamage(profile, distance, crit, overwhelm) : 0,
  };
}

// ─────────────────────── 피해 감소 판정 (CBT-03) ───────────────────────

/** 「방어」 대응은 성공 경감량을 대성공급으로 끌어올린다 (보구를 알고 받아낸다) */
export type ReductionScale = "normal" | "guard";

export function reductionAmount(outcome: RollOutcome, scale: ReductionScale = "normal"): number {
  if (scale === "guard") {
    if (outcome === "critSuccess") return DMG_REDUCE_CRIT + DMG_REDUCE;
    if (outcome === "success") return DMG_REDUCE_CRIT;
    return 0;
  }
  if (outcome === "critSuccess") return DMG_REDUCE_CRIT;
  if (outcome === "success") return DMG_REDUCE;
  return 0;
}

/** 경감 후 피해. 바닥은 MIN_DAMAGE(1) — 0 피해는 만들지 않는다. */
export function applyReduction(damage: number, reduce: number): number {
  return Math.max(MIN_DAMAGE, damage - reduce);
}

// ─────────────────────── 피해 적용 + 행운 세이브 (DICE-13) ───────────────────────

export interface DamageOptions {
  /** 로그 키 (log.combat.hit / log.combat.npHit …) */
  logKey: string;
  /** 로그 params 추가분 */
  logParams?: Record<string, string | number>;
  /** 피해 감소 판정 추가 보정 (보구 「방어」 +4 등) */
  reductionBonus?: number;
  reductionScale?: ReductionScale;
  /** true 면 피해 감소 판정을 건너뛴다 (이미 해석했거나 감소 불가 피해) */
  skipReduction?: boolean;
  /** 행운 세이브를 pendingRoll 로 띄울 수 있는 턴 continuation (인터랙티브 경로) */
  turn?: TurnContinuation | null;
}

/**
 * 피해 1건을 적용한다. 이 함수 하나가 다음을 전부 책임진다:
 *   ① 피해 감소 판정(내구, CBT-03) → ② HP 차감(바닥 1) → ③ 피격 NP +12(MANA-01)
 *   → ④ HP ≤ 0 이고 아직 안 썼다면 **행운 세이브**(DICE-13, 부록 B)
 *
 * 행운 세이브는 전투당 1회. 성공 시 HP 12 잔존, 실패 시 사망(HP 0).
 */
export function applyDamage(
  state: GameState,
  targetSide: Side,
  rawDamage: number,
  opts: DamageOptions,
): GameState {
  const combat = state.combat;
  if (!combat) return state;

  const target = sideOf(combat, targetSide);
  const servant = servantOf(state, target.factionId);

  let next = state;
  let reduce = 0;
  let reduceOutcome: RollOutcome | null = null;

  if (!opts.skipReduction) {
    const mods: RollModifier[] = [
      { key: "mod.stat.endurance", kind: "stat", value: statBonus(statScore(servant, "endurance")) },
    ];
    if (opts.reductionBonus) {
      mods.push({ key: "mod.np.guard", kind: "situation", value: opts.reductionBonus });
    }
    const rolled = resolveRollNow(
      next,
      { mods, dc: DC_STANDARD },
      {
        turn: combat.turn,
        actorFactionId: target.factionId,
        purposeKey: "roll.purpose.damageReduce",
        hideMods: !isPlayerSide(next, combat, targetSide),
      },
    );
    next = rolled.state;
    reduceOutcome = rolled.record.result.outcome;
    reduce = reductionAmount(reduceOutcome, opts.reductionScale ?? "normal");
  }

  const damage = applyReduction(rawDamage, reduce);

  next = withCombat(next, (c) => {
    const t = sideOf(c, targetSide);
    t.hp = Math.max(0, t.hp - damage);
    // MANA-01: 피격 시 NP 게이지 +12
    t.npGauge = gainNp(t.npGauge, NP_GAIN_HIT_TAKEN);
  });

  const hpAfter = next.combat ? sideOf(next.combat, targetSide).hp : 0;
  next = pushLog(
    next,
    entry(next, opts.logKey, {
      side: targetSide,
      damage,
      raw: rawDamage,
      reduced: reduce,
      hp: hpAfter,
      ...(reduceOutcome ? { reduction: reduceOutcome } : {}),
      ...(opts.logParams ?? {}),
    }),
  );

  // ── DICE-13 행운 세이브 ──
  if (hpAfter <= 0 && !target.luckSaveUsed) {
    return resolveLuckSave(next, targetSide, opts.turn ?? null);
  }
  return next;
}

/** 행운 세이브 스펙 — dice.luckCheck() 와 동일한 수식 (d32 + 행운보정 − 5 vs DC 22) */
export function luckSaveSpec(servant: Servant | null): RollSpec {
  return {
    mods: [
      { key: "mod.stat.luck", kind: "stat", value: statBonus(statScore(servant, "luck")) },
      { key: "mod.situation.luckSave", kind: "situation", value: LUCK_SAVE_SITUATION },
    ],
    dc: LUCK_SAVE_DC,
  };
}

function luckSaveMeta(state: GameState, combat: CombatState, side: Side) {
  return {
    turn: combat.turn,
    actorFactionId: sideOf(combat, side).factionId,
    purposeKey: "roll.purpose.luckSave",
    hideMods: !isPlayerSide(state, combat, side),
  };
}

/**
 * 플레이어 행운 세이브를 pendingRoll 로 띄운다 (운명점 재굴림 가능).
 * ⚠️ resume.ts 에 `case "luckSave":` 가 배선되기 전에는 호출되지 않는다
 *    (LUCK_SAVE_INTERACTIVE=false 게이트).
 */
export function beginLuckSaveRoll(
  state: GameState,
  side: Side,
  turn: TurnContinuation | null,
): GameState {
  const combat = state.combat;
  if (!combat) return state;
  const servant = servantOf(state, sideOf(combat, side).factionId);
  return beginRoll(state, luckSaveSpec(servant), luckSaveMeta(state, combat, side), {
    kind: "luckSave",
    side,
    turn,
  });
}

/** HP ≤ 0 도달 시 자동 발동 (DICE-13). 인터랙티브 게이트가 열려 있으면 파킹한다. */
export function resolveLuckSave(
  state: GameState,
  side: Side,
  turn: TurnContinuation | null,
): GameState {
  const combat = state.combat;
  if (!combat) return state;

  if (LUCK_SAVE_INTERACTIVE && isPlayerSide(state, combat, side)) {
    return beginLuckSaveRoll(state, side, turn);
  }

  const servant = servantOf(state, sideOf(combat, side).factionId);
  const rolled = resolveRollNow(
    state,
    luckSaveSpec(servant),
    luckSaveMeta(state, combat, side),
  );
  return applyLuckSaveResult(rolled.state, side, rolled.record);
}

/** 행운 세이브 결과 반영 — 인라인/재개(resume) 양 경로가 공유한다 */
export function applyLuckSaveResult(
  state: GameState,
  side: Side,
  record: RollRecord,
): GameState {
  const survived =
    record.result.outcome === "success" || record.result.outcome === "critSuccess";

  const next = withCombat(state, (c) => {
    const target = sideOf(c, side);
    // 발동 자체가 1회 소모 (성공·실패 무관 — "전투당 1회", DICE-13)
    target.luckSaveUsed = true;
    target.hp = survived ? LUCK_SURVIVE_HP : 0;
  });

  return pushLog(
    next,
    entry(next, survived ? "log.combat.luckSave" : "log.combat.defeated", {
      side,
      total: record.result.total,
      hp: survived ? LUCK_SURVIVE_HP : 0,
    }),
  );
}

// ─────────────────────── 명중 해석 (상태 스레딩) ───────────────────────

/**
 * 명중 대항 결과를 소비해 피해까지 밀어 넣는다.
 * 인라인 경로(AI/헤드리스)와 재개 경로(플레이어 pendingRoll)가 **같은 함수**를 탄다.
 */
export function applyAttackFromRecord(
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

  // MANA-01: 공격을 시도한 것만으로 게이지가 찬다 (빗나가도 +8)
  let next = withCombat(state, (c) => {
    const me = sideOf(c, attacker);
    me.npGauge = gainNp(me.npGauge, NP_GAIN_ATTACK);
  });

  if (outcome.fumble) {
    // 대실패 = 헛손질 + 자기 태세 붕괴 (OPEN-03 트리거)
    next = withCombat(next, (c) => {
      sideOf(c, attacker).postureBrokenTurns = POSTURE_BREAK_TURNS;
    });
    return pushLog(next, entry(next, "log.combat.fumble", { side: attacker }));
  }

  if (!outcome.hit) {
    next = pushLog(
      next,
      entry(next, "log.combat.miss", { side: attacker, evaded: defenderEvading ? 1 : 0 }),
    );
    // CBT-15 회피 성공 = 후퇴 1칸 (공격을 포기한 대가를 거리로 받는다)
    if (defenderEvading) {
      const shifted = clampDistance(combat.distance + 1);
      if (shifted !== combat.distance) {
        next = withCombat(next, (c) => {
          c.distance = shifted;
        });
        next = pushLog(
          next,
          entry(next, "log.combat.evadeRetreat", { side: OTHER[attacker], distance: shifted }),
        );
      }
    }
    return next;
  }

  return applyDamage(next, OTHER[attacker], outcome.rawDamage, {
    logKey: "log.combat.hit",
    logParams: {
      by: attacker,
      distance: combat.distance,
      crit: outcome.crit ? 1 : 0,
      overwhelm: outcome.overwhelm ? 1 : 0,
    },
    turn: turn ?? null,
  });
}

// ─────────────────────── 보구 (§7.6 / CBT-07) ───────────────────────

/**
 * CBT-07 — 전투에서 **유일하게 랭크에 비례하는 배율**.
 * "?" / "None" / 파싱 불가 → C(1.0). "A++" 처럼 ± 는 NP_RANK_PLUS_STEP 으로 보간한다.
 */
export function npRankMultiplier(rank: string | undefined | null): number {
  const raw = (rank ?? "").trim();
  if (!raw) return NP_RANK_MULT.C;
  const upper = raw.toUpperCase();
  if (upper === "?" || upper === "NONE" || upper === "-") return NP_RANK_MULT.C;
  if (upper.startsWith("EX")) return NP_RANK_MULT.EX;

  const letter = upper[0] as keyof typeof NP_RANK_MULT;
  const base = NP_RANK_MULT[letter];
  if (base === undefined) return NP_RANK_MULT.C;

  let step = 0;
  for (const ch of upper.slice(1)) {
    if (ch === "+") step += 1;
    else if (ch === "-") step -= 1;
    else break; // "E~A++" 같은 구간 표기는 첫 글자 랭크로 확정한다
  }
  return round2(base + step * NP_RANK_PLUS_STEP);
}

/** 보구 피해 = NP_BASE_DMG × 랭크 배율 */
export function npDamageOf(servant: Servant | null): number {
  return Math.round(NP_BASE_DMG * npRankMultiplier(servant?.stats.np));
}

/**
 * INFO-10 — 응답자가 고를 수 있는 대응 목록.
 * 진명을 모르면 「방어」·「맞보구」가 잠긴다. UI(T13)는 이 목록으로 버튼을 게이트한다.
 *
 * @param responder 대응하는 측 (기본 "player" — 적 보구에 플레이어가 대응하는 경우)
 */
export function availableNpResponses(state: GameState, responder: Side = "player"): NpResponse[] {
  const combat = state.combat;
  if (!combat) return [];

  const me = sideOf(combat, responder);
  const foeFactionId = sideOf(combat, OTHER[responder]).factionId;
  const faction = factionById(state, me.factionId);
  const intel = state.intel ? getIntel(state.intel, me.factionId, foeFactionId) : null;
  const knowsTrueName = intel ? canGuardNp(intel) : false;

  const options: NpResponse[] = ["evade"];
  if (knowsTrueName) options.push("guard");
  if (knowsTrueName && me.npGauge >= NP_GAUGE_FULL && !hasStatus(me, "npSeal")) {
    options.push("counterNp");
  }
  if ((faction?.commandSeals ?? 0) > 0) options.push("sealEscape");
  options.push("disengage");
  return options;
}

/** 보구 발동 공통 처리 — 게이지 0, 개방 플래그, 전 진영 진명 공개 (MANA-01 / INFO) */
function fireNp(state: GameState, unveiler: Side): GameState {
  const combat = state.combat;
  if (!combat) return state;

  const unveilerFactionId = sideOf(combat, unveiler).factionId;
  const servant = servantOf(state, unveilerFactionId);

  let next = withCombat(state, (c) => {
    const me = sideOf(c, unveiler);
    me.npGauge = 0;
    me.npUnveiled = true;
  });

  // 개방하면 **전 진영**이 진명을 안다 (§7.6 — 숨길 것인가 지금 깔 것인가의 대가)
  if (next.intel) {
    const intel: IntelMatrix = grantTrueNameToAll(next.intel, unveilerFactionId);
    next = { ...next, intel };
  }

  return pushLog(
    next,
    entry(
      next,
      "log.combat.npFire",
      { side: unveiler, rank: servant?.stats.np ?? "?", damage: npDamageOf(servant) },
      servant ? { A: servant.id } : undefined,
    ),
  );
}

/** 「회피」 판정 — 민첩 + INFO-10 페널티(진명 미특정 −4) vs DC_HARD */
function resolveNpEvade(state: GameState, defender: Side): { state: GameState; halved: boolean } {
  const combat = state.combat;
  if (!combat) return { state, halved: false };

  const me = sideOf(combat, defender);
  const servant = servantOf(state, me.factionId);
  const foeFactionId = sideOf(combat, OTHER[defender]).factionId;

  const mods: RollModifier[] = [
    { key: "mod.stat.agility", kind: "stat", value: statBonus(statScore(servant, "agility")) },
  ];
  if (state.intel) {
    const penalty = npEvadePenalty(getIntel(state.intel, me.factionId, foeFactionId));
    if (penalty !== 0) mods.push({ key: "mod.info.npUnknown", kind: "info", value: penalty });
  } else {
    // 정보 행렬이 없으면 "아무것도 모른다" 로 취급한다 (INFO-10 기본 페널티)
    mods.push({ key: "mod.info.npUnknown", kind: "info", value: npEvadePenalty({
      targetFactionId: foeFactionId,
      clues: [],
      trueNameKnown: false,
      lastKnownNode: null,
      lastKnownDay: null,
    }) });
  }

  const rolled = resolveRollNow(
    state,
    { mods, dc: DC_HARD },
    {
      turn: combat.turn,
      actorFactionId: me.factionId,
      purposeKey: "roll.purpose.npEvade",
      hideMods: !isPlayerSide(state, combat, defender),
    },
  );
  const outcome = rolled.record.result.outcome;
  const halved = outcome === "success" || outcome === "critSuccess";

  return {
    state: pushLog(
      rolled.state,
      entry(rolled.state, "log.combat.npEvade", { side: defender, success: halved ? 1 : 0 }),
    ),
    halved,
  };
}

/**
 * §7.6 보구 개방 해석. 대응 1턴의 결과까지 여기서 전부 처리한다.
 *
 *   evade      회피 판정(DC_HARD) 성공 → 피해 절반 (진명 미특정이면 −4, INFO-10)
 *   guard      피해 감소 판정 +4, 성공 시 DMG_REDUCE_CRIT 경감 (진명 특정 필수)
 *   counterNp  맞보구 — 양측 보구가 동시에 터진다. 서로 무대응으로 받는다
 *   none       무대응 — 평범한 피해 감소 판정만
 *
 * sealEscape/disengage 는 **충돌 전에 전투가 끝나는** 선택지라 리듀서(전투 종료 경로)가 처리한다.
 */
export function resolveNp(
  state: GameState,
  unveiler: Side,
  response: NpResponseResolved,
  turn?: TurnContinuation | null,
): GameState {
  const combat = state.combat;
  if (!combat) return state;

  const defender = OTHER[unveiler];
  const unveilerServant = servantOf(state, sideOf(combat, unveiler).factionId);
  const defenderServant = servantOf(state, sideOf(combat, defender).factionId);
  const damage = npDamageOf(unveilerServant);

  let next = fireNp(state, unveiler);

  // ── 맞보구: 양측 보구가 동시에 터진다 (서로 무대응으로 받는다) ──
  if (response === "counterNp") {
    const counterDamage = npDamageOf(defenderServant);
    next = fireNp(next, defender);
    next = pushLog(next, entry(next, "log.combat.npCounter", { side: defender }));
    // 해석 순서 고정(결정성): 개방측 보구 → 맞보구 순으로 피해를 적용한다.
    next = applyDamage(next, defender, damage, {
      logKey: "log.combat.npHit",
      logParams: { by: unveiler, response },
      turn: turn ?? null,
    });
    next = applyDamage(next, unveiler, counterDamage, {
      logKey: "log.combat.npHit",
      logParams: { by: defender, response: "counterNp" },
      turn: turn ?? null,
    });
    return next;
  }

  // ── 회피: 성공하면 절반 ──
  let incoming = damage;
  if (response === "evade") {
    const evaded = resolveNpEvade(next, defender);
    next = evaded.state;
    if (evaded.halved) incoming = Math.max(MIN_DAMAGE, Math.round(damage / 2));
  }

  const guarding = response === "guard";
  return applyDamage(next, defender, incoming, {
    logKey: "log.combat.npHit",
    logParams: { by: unveiler, response },
    reductionBonus: guarding ? NP_GUARD_ROLL_BONUS : 0,
    reductionScale: guarding ? "guard" : "normal",
    turn: turn ?? null,
  });
}

/**
 * 적 AI 의 대응 정책 (T8 combatAi 가 정교화한다).
 *   맞보구(게이지 만충·진명 특정) > 방어(진명 특정) > 회피(민첩 우위) > 회피
 */
export function pickNpResponse(state: GameState, responder: Side): NpResponseResolved {
  const combat = state.combat;
  if (!combat) return "none";

  const options = availableNpResponses(state, responder);
  const me = sideOf(combat, responder);
  const foe = sideOf(combat, OTHER[responder]);

  if (options.includes("counterNp")) return "counterNp";

  const myAgi = statBonus(statScore(servantOf(state, me.factionId), "agility"));
  const foeAgi = statBonus(statScore(servantOf(state, foe.factionId), "agility"));
  if (options.includes("guard") && myAgi <= foeAgi) return "guard";
  return "evade";
}

// ─────────────────────── 관측 스탠스 단서 채굴 (§7.4 / INFO) ───────────────────────

/** 관측 판정 = d32 + 행운 보정 vs DC_STANDARD (CBT-06 행운 → 은폐·탐색) */
export function observeRollSpec(state: GameState, combat: CombatState, side: Side): RollSpec {
  const servant = servantOf(state, sideOf(combat, side).factionId);
  return {
    mods: [{ key: "mod.stat.luck", kind: "stat", value: statBonus(statScore(servant, "luck")) }],
    dc: DC_STANDARD,
  };
}

export function observeRollMeta(state: GameState, combat: CombatState, side: Side) {
  return {
    turn: combat.turn,
    actorFactionId: sideOf(combat, side).factionId,
    vsFactionId: sideOf(combat, OTHER[side]).factionId,
    purposeKey: "roll.purpose.observe",
    hideMods: !isPlayerSide(state, combat, side),
  };
}

/**
 * 관측 결과 반영 — 성공 1단서 / 대성공 2단서 + 적 보정 1개 공개.
 * IntelMatrix 는 불변 갱신한다 (state.intel 을 통째로 교체).
 */
export function applyObserveFromRecord(
  state: GameState,
  side: Side,
  record: RollRecord,
): GameState {
  const combat = state.combat;
  if (!combat) return state;

  const outcome = record.result.outcome;
  const success = outcome === "success" || outcome === "critSuccess";
  if (!success) {
    return pushLog(state, entry(state, "log.combat.observeFail", { side }));
  }

  const observerId = sideOf(combat, side).factionId;
  const targetId = sideOf(combat, OTHER[side]).factionId;
  const wanted = outcome === "critSuccess" ? OBSERVE_CLUES_CRIT : OBSERVE_CLUES_SUCCESS;

  let next = state;
  let matrix = state.intel;
  const logs: LogEntry[] = [];

  if (matrix) {
    for (let i = 0; i < wanted; i++) {
      const axis = clueFromObserveStance(getIntel(matrix, observerId, targetId));
      if (!axis) break;
      const result = addClue(matrix, observerId, targetId, axis);
      if (!result.gained) break;
      matrix = result.matrix;
      logs.push(entry(state, "log.combat.observeClue", { side, axis }));
      if (result.trueNameUnlocked) {
        logs.push(entry(state, "log.intel.trueName", { side, target: targetId }));
      }
    }
    next = { ...next, intel: matrix };
  }

  // 대성공 = 상대 판정 보정 1개를 들여다본다 (§7.4 "대성공 시 단서 2 + 적 보정 1개 공개")
  if (outcome === "critSuccess") {
    const foeMods = buildBaseMods({ state, combat, side: OTHER[side] }, "attack");
    const top = foeMods.reduce<RollModifier | null>(
      (best, mod) => (best === null || Math.abs(mod.value) > Math.abs(best.value) ? mod : best),
      null,
    );
    if (top) {
      logs.push(
        entry(state, "log.combat.observeReveal", { side, modKey: top.key, modValue: top.value }),
      );
    }
  }

  return pushLog(next, ...logs);
}

// ─────────────────────── 선공권 / 턴 종료 ───────────────────────

/**
 * CBT-04 선공권 — **추가 굴림 없이** 민첩 스탯보정 비교. 동률이면 플레이어.
 * (그 턴에 거리 대항이 굴러갔다면 리듀서가 그 승자를 선공으로 세운다)
 */
export function initiativeBySpeed(state: GameState, combat: CombatState): Side {
  const player = statBonus(statScore(servantOf(state, combat.player.factionId), "agility"));
  const enemy = statBonus(statScore(servantOf(state, combat.enemy.factionId), "agility"));
  return enemy > player ? "enemy" : "player";
}

export function turnOrder(initiative: Side): Side[] {
  return initiative === "player" ? ["player", "enemy"] : ["enemy", "player"];
}

/** MANA-01 턴 재생 — (마력 점수 − 5) × 2. 주어진 클론을 변형한다. */
export function endOfTurnRegen(state: GameState, combat: CombatState): void {
  for (const side of ["player", "enemy"] as const) {
    const combatant = sideOf(combat, side);
    const servant = servantOf(state, combatant.factionId);
    combatant.npGauge = gainNp(combatant.npGauge, npRegenPerTurn(statScore(servant, "mana")));
  }
}

// ─────────────────────── 전투 종료 부수효과 ───────────────────────

/**
 * 이탈한 진영에 2일 스탯 페널티 플래그를 세운다.
 * INTEGRATION(T10): 실제 페널티 적용(오버월드 전투 진입 시 보정)은 운영 루프 몫이다.
 */
export function applyEscapePenalty(state: GameState, factionId: number): GameState {
  return updateFaction(state, factionId, { escapePenaltyDaysLeft: ESCAPE_PENALTY_DAYS });
}

/** 마력공급 대성공 버프(MANA-04)는 전투 1회로 소모된다 */
export function consumeCombatBuff(state: GameState, factionId: number): GameState {
  const faction = factionById(state, factionId);
  if (!faction || faction.nextCombatBuff === 0) return state;
  return updateFaction(state, factionId, { nextCombatBuff: 0 });
}

// ─────────────────────── 유효성 (셸이 쓰는 술어) ───────────────────────

/** 이 측이 지금 평타를 낼 수 있는가 (스탠스 + 간합) */
export function canStrike(state: GameState, combat: CombatState, side: Side): boolean {
  const combatant = sideOf(combat, side);
  if (!stanceAllowsAttack(combatant.stance)) return false;
  return canAttackAt(profileOf(servantOf(state, combatant.factionId)), combat.distance);
}

/** HP 상한 재수출 (셸/테스트 편의) */
export { HP_MAX };
