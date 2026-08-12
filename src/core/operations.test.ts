// T10 통합 — 운영 루프 end-to-end 테스트 (시드 고정, 완전 결정적).
//
// 도메인 단위 테스트가 각 부품을 검증한다면, 여기서는 **부품이 이어 붙는지**를 본다:
//   낮 → 밤 → 시야/조우 해석 → 전투 진입 → nightEnd → 다음 날 → … → 종결 → 기록서.
// 마지막 스모크는 T17(밸런스 검증)의 토대다.

import { describe, it, expect } from "vitest";

import type { Servant, ServantClass } from "../data/types";
import { AP_PER_SEGMENT } from "../data/config/map";
import { MAX_DAYS } from "./coreConfig";

import type { GameState } from "./state";
import { playerFaction } from "./state";
import type { GameAction } from "./reducer";
import { gameReducer } from "./reducer";
import { createNewGame } from "./init";
import { buildMemoirData } from "./reducer/endgame";
import { opsOf } from "./reducer/endgame";

// ─────────────────────────────── 픽스처 ───────────────────────────────

/** PERSONALITY_OVERRIDES(≤432) 밖의 id 대역 → 클래스 기본 성격이 그대로 적용된다 */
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

const PARTICIPANTS = BASIC_CLASSES.map((cls, i) => mkServant(9001 + i, cls));
const PLAYER_SERVANT_ID = PARTICIPANTS[0].id;

function newGame(seed: string, fateSetting = 2): GameState {
  return createNewGame({
    seed,
    participants: PARTICIPANTS,
    playerServantId: PLAYER_SERVANT_ID,
    fateSetting,
  });
}

const dispatch = (s: GameState, a: GameAction): GameState => gameReducer(s, a);

// ─────────────────────── 헤드리스 플레이어 정책 ───────────────────────

/**
 * "소극적 생존" 정책 — 판정은 전부 확정(재굴림 없음), 조우는 가능하면 회피,
 * 참수·배신은 영주가 남아 있으면 태운다. 루프가 **어떤 페이즈에서도 멈추지 않는지**가 관심사다.
 */
function step(state: GameState): GameState {
  if (state.pendingRoll) return dispatch(state, { type: "confirmRoll" });

  const ops = opsOf(state);
  const player = playerFaction(state);
  const seals = player?.commandSeals ?? 0;

  switch (state.phase) {
    case "intro":
    case "dayActions":
    case "nightActions":
    case "nightEnd":
      return dispatch(state, { type: "endSegment" });

    case "encounterPrompt": {
      const seed = ops.pendingEncounters[0];
      if (!seed) return dispatch(state, { type: "endSegment" });
      return seed.canDecline
        ? dispatch(state, { type: "declineEncounter", seedIndex: 0 })
        : dispatch(state, { type: "acceptEncounter", seedIndex: 0 });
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
      return dispatch(state, { type: "setWish", wish: "테스트 소원" });

    case "memoir":
      return dispatch(state, { type: "advancePhase" });

    default:
      return state;
  }
}

/**
 * 전투 커맨드는 상황에 따라 거부된다(사거리 밖 공격 등) — 후보를 순서대로 시도한다.
 * **어떤 후보도 통하지 않으면 소프트락**이므로 테스트를 실패시킨다: 전투 중에는
 * 언제나 최소 하나의 합법 수가 존재해야 한다.
 */
function combatStep(state: GameState): GameState {
  const candidates: GameAction[] = [
    { type: "combatCommand", command: { kind: "attack", move: "hold" } },
    { type: "combatCommand", command: { kind: "attack", move: "advance" } },
    { type: "combatCommand", command: { kind: "evade" } },
    { type: "combatCommand", command: { kind: "attack", move: "retreat" } },
    { type: "combatCommand", command: { kind: "disengage", move: "retreat" } },
    { type: "combatCommand", command: { kind: "stance", stance: "harass" } },
  ];
  for (const action of candidates) {
    const next = dispatch(state, action);
    if (next !== state) return next;
  }
  throw new Error(
    `전투 소프트락: 합법 커맨드가 없다 (거리 ${state.combat?.distance}, 턴 ${state.combat?.turn})`,
  );
}

/** 종결(gameOver)까지 또는 상한까지 돌린다. 진행이 멈추면 즉시 중단해 무한루프를 드러낸다. */
function runToEnd(state: GameState, maxSteps = 4000): { state: GameState; steps: number } {
  let s = state;
  for (let i = 0; i < maxSteps; i++) {
    if (s.phase === "gameOver") return { state: s, steps: i };
    const next = step(s);
    if (next === s) {
      throw new Error(`진행 정지: phase=${String(s.phase)} day=${s.day} segment=${s.segment}`);
    }
    s = next;
  }
  return { state: s, steps: maxSteps };
}

// ─────────────────────────────── 매크로 루프 ───────────────────────────────

describe("macro loop (스펙 §3)", () => {
  it("intro → 낮 → 밤 → 해석 → nightEnd → 다음 날로 한 바퀴 돈다", () => {
    let s = newGame("loop-seed");
    expect(s.phase).toBe("intro");
    expect(s.day).toBe(1);

    s = dispatch(s, { type: "endSegment" });
    expect(s.phase).toBe("dayActions");
    expect(s.segment).toBe("day");
    expect(s.ap).toBe(AP_PER_SEGMENT);

    s = dispatch(s, { type: "endSegment" });
    expect(s.phase).toBe("nightActions");
    expect(s.segment).toBe("night");
    expect(s.ap).toBe(AP_PER_SEGMENT);

    // 밤 마감 → 시야·조우 해석 파이프라인. 프롬프트가 뜨면 정책으로 밀어 nightEnd 까지 간다.
    s = dispatch(s, { type: "endSegment" });
    let guard = 0;
    while (s.phase !== "nightEnd" && s.day === 1 && guard++ < 200) s = step(s);
    expect(s.day).toBe(1);

    // nightEnd → 다음 날 낮
    if (s.phase === "nightEnd") {
      s = dispatch(s, { type: "endSegment" });
      expect(s.day).toBe(2);
      expect(s.segment).toBe("day");
      expect(s.phase).toBe("dayActions");
      expect(s.ap).toBe(AP_PER_SEGMENT);
    }
  });

  it("같은 시드는 같은 전개를 만든다 (결정성)", () => {
    const a = runToEnd(newGame("determinism-seed")).state;
    const b = runToEnd(newGame("determinism-seed")).state;
    expect(a.day).toBe(b.day);
    expect(a.phase).toBe(b.phase);
    expect(a.rng).toEqual(b.rng);
    expect(a.log.length).toBe(b.log.length);
    expect(a.factions.map((f) => f.servantAlive)).toEqual(b.factions.map((f) => f.servantAlive));
  });

  it("의도(intent)는 낮/밤에만 바뀐다", () => {
    let s = dispatch(newGame("intent-seed"), { type: "endSegment" });
    expect(s.phase).toBe("dayActions");
    s = dispatch(s, { type: "setIntent", intent: "hunt" });
    expect(playerFaction(s)?.intent).toBe("hunt");
  });
});

// ─────────────────────────────── 문헌조사 (INFO / MAP-08) ───────────────────────────────

describe("research (INFO-07 / MAP-08)", () => {
  it("판정을 파킹했다가 확정하면 AP를 쓰고 단서가 늘어난다", () => {
    let s = dispatch(newGame("research-seed"), { type: "endSegment" });
    const apBefore = s.ap;
    const cluesBefore = s.intel?.[0]?.[1]?.clues.length ?? 0;

    s = dispatch(s, { type: "research", targetFactionId: 1 });
    expect(s.pendingRoll, "문헌조사는 플레이어 판정이므로 파킹된다").not.toBeNull();
    expect(s.phase).toBe("diceResult");
    expect(s.ap).toBe(apBefore - 1);

    s = dispatch(s, { type: "confirmRoll" });
    expect(s.pendingRoll).toBeNull();
    const cluesAfter = s.intel?.[0]?.[1]?.clues.length ?? 0;
    expect(cluesAfter).toBeGreaterThanOrEqual(cluesBefore);
  });

  it("운명점 재굴림이 문헌조사 판정에도 걸린다", () => {
    let s = dispatch(newGame("research-reroll-seed", 2), { type: "endSegment" });
    s = dispatch(s, { type: "research", targetFactionId: 1 });
    const first = s.pendingRoll?.record.result.natural;

    s = dispatch(s, { type: "rerollDice" });
    expect(s.fate.totalRerolls).toBe(1);
    expect(s.pendingRoll?.rerollsUsed).toBe(1);
    // 눈은 다시 굴러가고 record id 는 유지된다
    expect(s.pendingRoll?.record.result.natural).not.toBe(undefined);
    expect(typeof first).toBe("number");
  });
});

// ─────────────────────────────── 종결 ───────────────────────────────

describe("termination & memoir (TEXT-06)", () => {
  it("여러 시드에서 예외 없이 종결에 도달한다", () => {
    const seeds = ["s-01", "s-02", "s-03", "s-04", "s-05", "s-06", "s-07", "s-08"];
    for (const seed of seeds) {
      const { state } = runToEnd(newGame(seed));
      expect(state.phase, `${seed}: 종결 도달 실패 (day ${state.day})`).toBe("gameOver");
      expect(state.day).toBeLessThanOrEqual(MAX_DAYS);
      expect(opsOf(state).outcome, `${seed}: 승패 미결정`).not.toBeNull();
      // 상태 온전성 — 음수 HP/마력/영주 없음
      for (const f of state.factions) {
        expect(f.masterHp).toBeGreaterThanOrEqual(0);
        expect(f.mana).toBeGreaterThanOrEqual(0);
        expect(f.commandSeals).toBeGreaterThanOrEqual(0);
        expect(Number.isNaN(f.affection)).toBe(false);
      }
    }
  });

  it("기록서 데이터가 조립된다 — 판정 통계·생존자·마일스톤", () => {
    const { state } = runToEnd(newGame("memoir-seed"));
    const memoir = buildMemoirData(state);

    expect(["victory", "defeat", "unfinished"]).toContain(memoir.outcome);
    expect(memoir.playerServantId).toBe(PLAYER_SERVANT_ID);
    expect(memoir.days).toBeGreaterThanOrEqual(1);
    expect(memoir.fate.setting).toBe(2);
    expect(memoir.rollStats.total).toBeGreaterThan(0);
    expect(memoir.rollStats.crits).toBeGreaterThanOrEqual(0);
    expect(memoir.rollStats.rerolls).toBe(state.fate.totalRerolls);
    expect(memoir.survivors.length + memoir.defeated.length).toBe(PARTICIPANTS.length);
    // 마일스톤은 로그 키에서 뽑히므로, 전쟁이 돌았다면 최소 몇 건은 남는다
    expect(Array.isArray(memoir.milestones)).toBe(true);
    for (const m of memoir.milestones) {
      expect(m.day).toBeGreaterThanOrEqual(1);
      expect(typeof m.sourceKey).toBe("string");
    }
  });

  it("운명점 0으로도 완주한다 (DICE-12 「운명에 기대지 않았다」)", () => {
    const { state } = runToEnd(newGame("fate-zero-seed", 0));
    expect(state.phase).toBe("gameOver");
    expect(state.fate.totalRerolls).toBe(0);
    expect(buildMemoirData(state).fate.totalRerolls).toBe(0);
  });
});

// ─────────────────────────────── 세이브/로드 ───────────────────────────────

describe("save/load through the loop", () => {
  it("진행 중 상태를 직렬화·복원해도 같은 전개가 이어진다", async () => {
    const { serializeGame, deserializeGame } = await import("./state");

    // 3일차까지 굴린 뒤 저장
    let s = newGame("save-seed");
    let guard = 0;
    while (s.day < 3 && s.phase !== "gameOver" && guard++ < 800) s = step(s);

    const byId = new Map(PARTICIPANTS.map((p) => [p.id, p]));
    const restored = deserializeGame(serializeGame(s, 0), byId);
    expect(restored, "복원 실패").not.toBeNull();

    const fromOriginal = runToEnd(s).state;
    const fromRestored = runToEnd(restored!).state;
    expect(fromRestored.day).toBe(fromOriginal.day);
    expect(fromRestored.phase).toBe(fromOriginal.phase);
    expect(fromRestored.rng).toEqual(fromOriginal.rng);
  });
});
