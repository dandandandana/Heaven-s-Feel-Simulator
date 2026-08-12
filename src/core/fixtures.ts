// OWNED BY T1 — FE 태스크(T11~T15)와 엔진 테스트가 공유하는 결정적 픽스처.
// FE는 엔진 완성을 기다리지 않고 이 상태로 화면을 만든다.
// 서번트는 servants-ko.json 의 실제 id/이름/클래스/스탯을 **인라인 복제**한다
// (core에서 JSON을 import 하지 않기 위함 — 언어 전환·번들 의존을 만들지 않는다).

import type { Servant } from "../data/types";
import { nodeId } from "./base";
import type { LogEntry } from "./base";
import type { RollRecord } from "./diceTypes";
import type { FactionState } from "./factionTypes";
import type { GameState, PendingRoll } from "./state";
import { createInitialState } from "./state";

export const FIXTURE_SEED = "fixture-seed-0001";

function mkServant(
  id: number,
  name: string,
  cls: Servant["class"],
  stats: Servant["stats"],
  npName: string,
  npRuby: string,
  npRank: string,
): Servant {
  return {
    id,
    name,
    class: cls,
    stats,
    classSkills: [
      { name: "대마력 B", detail: "픽스처용 더미 상세." },
      { name: "기승 A", detail: "픽스처용 더미 상세." },
    ],
    personalSkills: [{ name: "직감 A", detail: "픽스처용 더미 상세." }],
    noblePhantasm: {
      name: npName,
      ruby: npRuby,
      rank: npRank,
      type: "대군보구",
      detail: "픽스처용 더미 상세.",
    },
    imageUrl: "",
    profile: "픽스처용 더미 프로필.",
  };
}

/** 실제 데이터 id 기준 7기 */
export const FIXTURE_SERVANTS: Servant[] = [
  mkServant(2, "알트리아 펜드래곤", "Saber",
    { strength: "B", endurance: "B", agility: "B", mana: "A", luck: "A+", np: "A++" },
    "약속된 승리의 검", "엑스칼리버", "A++"),
  mkServant(11, "에미야", "Archer",
    { strength: "D", endurance: "C", agility: "C", mana: "B", luck: "E", np: "?" },
    "무한의 검제", "언리미티드 블레이드 웍스", "E~A++"),
  mkServant(17, "쿠 훌린", "Lancer",
    { strength: "B", endurance: "C", agility: "A", mana: "C", luck: "E", np: "B" },
    "꿰뚫는 죽음의 가시 창", "게이 볼그", "B"),
  mkServant(23, "메두사", "Rider",
    { strength: "B", endurance: "D", agility: "A", mana: "B", luck: "E", np: "A+" },
    "기영의 고삐", "벨레로폰", "A+"),
  mkServant(40, "주완의 하산", "Assassin",
    { strength: "B", endurance: "C", agility: "A", mana: "C", luck: "E", np: "C" },
    "망상심음", "자바니야", "C"),
  mkServant(48, "랜슬롯", "Berserker",
    { strength: "A", endurance: "A", agility: "A+", mana: "C", luck: "B", np: "A" },
    "기사는 맨손으로 죽지 않는다", "나이트 오브 오너", "A"),
  mkServant(60, "오리온", "Archer",
    { strength: "D", endurance: "C", agility: "B", mana: "A", luck: "A+", np: "A+" },
    "달의 여신의 애정과 연심의 화살", "타우로폴로스", "A+"),
];

export const FIXTURE_PLAYER_SERVANT_ID = 2;

// 실제 후유키 맵(src/data/map/fuyuki.ts)에 존재하는 노드 id만 사용한다.
const FIXTURE_NODES = [
  "miyama-res:tohsaka-manor",
  "ryuudou:main-hall",
  "miyama-res:emiya-house",
  "einzbern-forest:deep",
  "shinto-dt:department-store",
  "harbor:warehouse",
  "church-hill:church",
] as const;

const FIXTURE_LOG: LogEntry[] = [
  { day: 1, segment: "day", phase: "intro", key: "log.war.begin", params: { day: 1 } },
  {
    day: 1,
    segment: "night",
    phase: "nightActions",
    key: "log.move.servant",
    params: { node: "bridge:fuyuki-ohashi" },
    servantRefs: { A: 2 },
  },
  {
    day: 2,
    segment: "day",
    phase: "dayActions",
    key: "log.intel.clue",
    params: { axis: "weapon" },
    servantRefs: { B: 17 },
    rollRef: 0,
  },
  {
    day: 2,
    segment: "night",
    phase: "nightActions",
    key: "log.vision.spotted",
    params: { node: "shinto:station" },
    servantRefs: { A: 2, B: 48 },
    rollRef: 1,
  },
  {
    day: 3,
    segment: "night",
    phase: "manaSupplyPrompt",
    key: "log.mana.supply",
    params: { amount: 12, mode: "ritual" },
    servantRefs: { A: 2 },
  },
];

const FIXTURE_ROLLS: RollRecord[] = [
  {
    id: 1,
    day: 2,
    actorFactionId: 0,
    purposeKey: "roll.purpose.investigate",
    result: {
      natural: 21,
      mods: [
        { key: "mod.stat.luck", kind: "stat", value: 4.5 },
        { key: "mod.skill.itemConstruction", kind: "skill", value: 3 },
      ],
      modTotal: 7.5,
      total: 28.5,
      dc: 22,
      outcome: "success",
      margin: 6.5,
      capsApplied: { skillCap: false, gapCap: false },
    },
    rerollCount: 0,
  },
  {
    id: 2,
    day: 2,
    turn: 1,
    actorFactionId: 0,
    purposeKey: "roll.purpose.vision",
    result: {
      natural: 29,
      mods: [{ key: "mod.stat.luck", kind: "stat", value: 4.5 }],
      modTotal: 4.5,
      total: 33.5,
      outcome: "success",
      margin: 12,
      capsApplied: { skillCap: false, gapCap: false },
    },
    opposed: {
      vsFactionId: 5,
      result: {
        natural: 18,
        mods: [{ key: "mod.skill.presenceConcealment", kind: "skill", value: 3.5 }],
        modTotal: 3.5,
        total: 21.5,
        outcome: "failure",
        margin: -12,
        capsApplied: { skillCap: false, gapCap: false },
      },
      won: true,
    },
    rerollCount: 1,
    hideMods: false,
  },
];

/** phase "diceResult"에서 UI가 확정/재굴림을 물어보는 대기 굴림. */
export function makeFixturePendingRoll(): PendingRoll {
  return {
    record: {
      id: 3,
      day: 3,
      turn: 2,
      actorFactionId: 0,
      purposeKey: "roll.purpose.attack",
      result: {
        natural: 7,
        mods: [
          { key: "mod.stat.strength", kind: "stat", value: 1.5 },
          { key: "mod.info.clue", kind: "info", value: 2 },
          { key: "mod.stance.aggressive", kind: "stance", value: 2 },
        ],
        modTotal: 5.5,
        total: 12.5,
        dc: 22,
        outcome: "failure",
        margin: -9.5,
        capsApplied: { skillCap: false, gapCap: false },
      },
      rerollCount: 0,
    },
    rerollsUsed: 0,
    resume: { kind: "debug" },
    spec: {
      mods: [
        { key: "mod.stat.strength", kind: "stat", value: 1.5 },
        { key: "mod.info.clue", kind: "info", value: 2 },
        { key: "mod.stance.aggressive", kind: "stance", value: 2 },
      ],
      dc: 22,
    },
  };
}

/**
 * 완성된 가짜 게임 상태 (3일차 밤, 7진영 생존 6, 로그 5건, 굴림 2건).
 * pendingRoll은 기본 null — 주사위 대기 화면은 makeFixtureDiceState() 사용.
 */
export function makeFixtureState(overrides?: Partial<GameState>): GameState {
  const base = createInitialState({
    seed: FIXTURE_SEED,
    participants: FIXTURE_SERVANTS,
    playerServantId: FIXTURE_PLAYER_SERVANT_ID,
    fateSetting: 3,
  });

  const factions: FactionState[] = base.factions.map((f, i) => ({
    ...f,
    masterNode: nodeId(FIXTURE_NODES[i]),
    servantNode: nodeId(FIXTURE_NODES[i]),
    affection: [72, 40, 35, 55, 20, 40, 48][i],
    commandSeals: [2, 3, 3, 1, 3, 2, 3][i],
    mana: [28, 40, 33, 12, 40, 36, 40][i],
    masterHp: [30, 30, 30, 22, 30, 30, 30][i],
    npGauge: [46, 0, 12, 88, 0, 30, 8][i],
    intent: (["hunt", "guard", "hide", "hunt", "hide", "hunt", "guard"] as const)[i],
    // 어새신(40) 진영은 이미 탈락
    servantAlive: i !== 4,
    masterAlive: i !== 4,
  }));

  return {
    ...base,
    day: 3,
    segment: "night",
    phase: "nightActions",
    ap: 2,
    factions,
    log: FIXTURE_LOG,
    rollLog: FIXTURE_ROLLS,
    nextRollId: 3,
    fate: { setting: 3, totalRerolls: 1 },
    ...overrides,
  };
}

/** pendingRoll이 세팅된 상태 (DiceRollCard / 운명점 UI 개발용). */
export function makeFixtureDiceState(overrides?: Partial<GameState>): GameState {
  return makeFixtureState({
    phase: "diceResult",
    pendingRoll: makeFixturePendingRoll(),
    ...overrides,
  });
}
