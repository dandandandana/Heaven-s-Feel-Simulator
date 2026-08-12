// T16 — 「엔진이 뱉는 키는 전부 번역이 있다」 회귀 가드.
//
// 로그/기록서는 100% 키 주도다(core 는 문장을 굽지 않는다). 그래서 엔진이 새 LogEntry 키를
// 만들면서 ko/trpg.json 에 항목을 안 넣으면, 화면에는 조용히 `log.foo.bar` 라는 날키가 뜬다.
// 여기서는 **헤드리스로 실제 게임을 여러 시드 완주시켜** 그 과정에서 실제로 발생한 키를
// 전부 모아 ko/trpg.json 과 대조한다 — 정적 grep 이 아니라 실행 증거다.
//
// 추가로 렌더 레이어가 동적으로 조립하는 키 계열도 함께 검증한다:
//   memoir.<MilestoneType> / memoir.opening.<outcome> / memoir.closing.<affectionTier>
//   affection.<tier> / segment.<day|night> / panels.memoir.outcome.<outcome>

import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Servant, ServantClass } from "../data/types";
import type { GameState } from "./state";
import { playerFaction } from "./state";
import type { GameAction } from "./reducer";
import { gameReducer } from "./reducer";
import { createNewGame } from "./init";
import { buildMemoirData, opsOf } from "./reducer/endgame";
import type { MilestoneType } from "./operationsTypes";
import type { AffectionTierName } from "../data/config/affection";

const AFFECTION_TIERS: AffectionTierName[] = [
  "hostile",
  "wary",
  "neutral",
  "trusting",
  "intimate",
  "devoted",
];

// ─────────────────────────── 로케일 로딩 (fs 직독) ───────────────────────────

const TRPG_JSON = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../i18n/locales/ko/trpg.json",
);

type Json = { [k: string]: string | Json };
const trpg = JSON.parse(fs.readFileSync(TRPG_JSON, "utf8")) as Json;

function hasKey(dotted: string): boolean {
  let cur: string | Json | undefined = trpg;
  for (const part of dotted.split(".")) {
    if (cur === undefined || typeof cur !== "object") return false;
    cur = (cur as Json)[part];
  }
  return typeof cur === "string";
}

// ─────────────────────────── 픽스처 + 드라이버 ───────────────────────────
// operations.test.ts 의 드라이버 패턴을 재사용하되, "적극 교전" 정책으로 바꿔
// 전투 관련 키(개방/대응/이탈/격파)까지 실제로 발생시킨다.

function mkServant(id: number, cls: ServantClass): Servant {
  return {
    id,
    name: `${cls}-${id}`,
    class: cls,
    stats: {
      strength: "B",
      endurance: "B",
      agility: "B",
      mana: "B",
      luck: "B",
      np: "B",
    },
    classSkills: [],
    personalSkills: [],
    noblePhantasm: { name: "np", ruby: "np", rank: "B", type: "대인보구", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

const BASIC_CLASSES: ServantClass[] = [
  "Saber",
  "Archer",
  "Lancer",
  "Rider",
  "Caster",
  "Assassin",
  "Berserker",
];
const PARTICIPANTS = BASIC_CLASSES.map((cls, i) => mkServant(9101 + i, cls));

const dispatch = (s: GameState, a: GameAction): GameState => gameReducer(s, a);

function combatStep(state: GameState): GameState {
  const candidates: GameAction[] = [
    { type: "combatCommand", command: { kind: "attack", move: "advance" } },
    { type: "combatCommand", command: { kind: "attack", move: "hold" } },
    { type: "combatCommand", command: { kind: "attack", move: "retreat" } },
    { type: "combatCommand", command: { kind: "evade" } },
    { type: "combatCommand", command: { kind: "stance", stance: "offense" } },
    { type: "combatCommand", command: { kind: "disengage", move: "retreat" } },
  ];
  for (const action of candidates) {
    const next = dispatch(state, action);
    if (next !== state) return next;
  }
  throw new Error("전투 소프트락: 합법 커맨드가 없다");
}

/** 「적극 교전」 정책 — 조우는 전부 수락, 영주는 아끼지 않는다. */
function step(state: GameState): GameState {
  if (state.pendingRoll) return dispatch(state, { type: "confirmRoll" });
  const seals = playerFaction(state)?.commandSeals ?? 0;

  switch (state.phase) {
    case "intro":
    case "dayActions":
    case "nightActions":
    case "nightEnd":
      return dispatch(state, { type: "endSegment" });
    case "encounterPrompt": {
      const seed = opsOf(state).pendingEncounters[0];
      if (!seed) return dispatch(state, { type: "endSegment" });
      return dispatch(state, { type: "acceptEncounter", seedIndex: 0 });
    }
    case "beheadPrompt":
      return dispatch(state, { type: "beheadDecision", useSeal: seals > 0 });
    case "betrayalPrompt":
      return dispatch(state, { type: "betrayalDecision", useSeal: seals > 0 });
    case "manaSupplyPrompt":
      return dispatch(state, { type: "skipManaSupply" });
    case "combatIntro":
    case "combatActionSelect":
      return combatStep(state);
    case "npResponsePrompt":
      return dispatch(state, { type: "npResponse", choice: "evade" });
    case "combatTurnResolve":
      return dispatch(state, { type: "advancePhase" });
    case "combatEnd":
      return dispatch(state, { type: "closeCombat" });
    case "grailWish":
      return dispatch(state, { type: "setWish", wish: "모든 것을 처음으로" });
    case "memoir":
      return dispatch(state, { type: "advancePhase" });
    default:
      return state;
  }
}

function runToEnd(seed: string): GameState {
  let s = createNewGame({
    seed,
    participants: PARTICIPANTS,
    playerServantId: PARTICIPANTS[0].id,
    fateSetting: 3,
  });
  for (let i = 0; i < 6000; i++) {
    if (s.phase === "gameOver") return s;
    const next = step(s);
    if (next === s) throw new Error(`진행 정지: ${String(s.phase)} day=${s.day}`);
    s = next;
  }
  throw new Error(`종결 실패: ${seed}`);
}

// 여러 시드를 돌려 키 커버리지를 넓힌다 (시드마다 다른 전개 → 다른 키가 발생한다).
const SEEDS = ["k-01", "k-02", "k-03", "k-04", "k-05", "k-06", "k-07", "k-08"];

const finalStates = SEEDS.map(runToEnd);
const emittedKeys = new Set<string>();
const emittedMilestoneTypes = new Set<MilestoneType>();
for (const state of finalStates) {
  for (const entry of state.log) emittedKeys.add(entry.key);
  for (const milestone of buildMemoirData(state).milestones) {
    emittedMilestoneTypes.add(milestone.type);
  }
}

// ─────────────────────────────── 테스트 ───────────────────────────────

describe("엔진이 발생시킨 모든 로그 키가 ko/trpg.json 에 존재한다", () => {
  it("실제 완주 로그에서 수집한 키에 누락이 없다", () => {
    expect(emittedKeys.size, "로그가 비었다 — 드라이버가 게임을 돌리지 못했다").toBeGreaterThan(20);
    const missing = [...emittedKeys].filter((k) => !hasKey(k)).sort();
    expect(missing, `번역 누락 로그 키:\n${missing.join("\n")}`).toEqual([]);
  });

  it("발생한 키는 전부 log.<domain>.<event> 규약을 따른다", () => {
    const offenders = [...emittedKeys].filter((k) => !/^log\.[a-zA-Z]+\./.test(k)).sort();
    expect(offenders, `로그 키 네이밍 규약 위반:\n${offenders.join("\n")}`).toEqual([]);
  });
});

describe("기록서(memoir) 렌더 키 계열", () => {
  it("MilestoneType 14종 전부에 memoir.<type> 문장이 있다", () => {
    const ALL_TYPES: MilestoneType[] = [
      "firstEncounter",
      "victory",
      "defeat",
      "draw",
      "npDeploy",
      "elimination",
      "sealUse",
      "sealEscape",
      "manaSupply",
      "alliance",
      "betrayal",
      "quietNight",
      "escape",
      "commandRefusal",
    ];
    const missing = ALL_TYPES.filter((t) => !hasKey(`memoir.${t}`));
    expect(missing, `memoir 템플릿 누락: ${missing.join(", ")}`).toEqual([]);
  });

  it("실제로 발생한 마일스톤 타입에도 전부 문장이 있다 (실행 증거)", () => {
    expect(emittedMilestoneTypes.size).toBeGreaterThan(0);
    const missing = [...emittedMilestoneTypes].filter((t) => !hasKey(`memoir.${t}`));
    expect(missing).toEqual([]);
  });

  it("memoir.opening / memoir.closing / panels.memoir.outcome 분기가 전부 채워져 있다", () => {
    for (const outcome of ["victory", "defeat", "unfinished"]) {
      expect(hasKey(`memoir.opening.${outcome}`), `memoir.opening.${outcome}`).toBe(true);
      expect(hasKey(`panels.memoir.outcome.${outcome}`), `panels.memoir.outcome.${outcome}`).toBe(
        true,
      );
    }
    for (const tier of AFFECTION_TIERS) {
      expect(hasKey(`memoir.closing.${tier}`), `memoir.closing.${tier}`).toBe(true);
      expect(hasKey(`affection.${tier}`), `affection.${tier}`).toBe(true);
    }
    expect(hasKey("memoir.dayMarker")).toBe(true);
    expect(hasKey("memoir.wish")).toBe(true);
  });

  it("segment.<day|night> 라벨이 있다", () => {
    expect(hasKey("segment.day")).toBe(true);
    expect(hasKey("segment.night")).toBe(true);
  });
});
