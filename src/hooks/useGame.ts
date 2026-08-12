// OWNED BY T10b (통합 2 — UI 컷오버).
// 구 useTRPGGame.ts 를 대체하는 신규 게임 훅. src/core 의 순수 리듀서를 React 에 붙인다.
//
// 이식한 패턴 (구 useTRPGGame):
//   ① 디스패치마다 지역화된 스킬 접두사(prefixes)를 주입하는 리듀서 래퍼
//   ② 언어 전환 시 servantMap 재수화 (byId 변경 → 같은 id 로 리매핑)
// 신규:
//   ③ 디바운스 자동저장 (localStorage `hgw:save:v1`) + 이어하기 로더
//
// core 는 Date.now/localStorage 를 쓸 수 없다 — 그 두 가지가 이 파일에 사는 이유다.

import { useCallback, useEffect, useMemo, useReducer, useRef } from "react";

import type { Servant } from "../data/types";
import type { Distance, CombatCommand, NpResponse } from "../core/combatTypes";
import type { Intent } from "../core/factionTypes";
import type { SupplyMethod } from "../core/manaTypes";
import type { NodeId } from "../core/base";
import type { GameAction } from "../core/reducer";
import { gameReducer } from "../core/reducer";
import type { GameState, SaveGameV1 } from "../core/state";
import { deserializeGame, serializeGame } from "../core/state";
import { createNewGame } from "../core/init";
import { getSkillPrefixes } from "../i18n/skillKeys";
import { useServantData } from "../contexts/ServantDataContext";
import i18n from "../i18n";

export const SAVE_KEY = "hgw:save:v1";
const AUTOSAVE_DEBOUNCE_MS = 250;

// ─────────────────────────────── 세이브 IO ───────────────────────────────

function readSave(): SaveGameV1 | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as SaveGameV1;
  } catch {
    return null;
  }
}

/** 세이브가 존재하는가 (SummonScreen 「이어하기」 노출 조건) */
export function hasSavedGame(): boolean {
  return readSave() !== null;
}

/**
 * 세이브 → GameState 재수화. 스키마 불일치·서번트 누락이면 null.
 * @param byId ServantDataContext 의 현재 언어 서번트 맵
 */
export function loadSavedGame(byId: Map<number, Servant>): GameState | null {
  const save = readSave();
  if (!save) return null;
  try {
    return deserializeGame(save, byId);
  } catch {
    return null;
  }
}

export function clearSavedGame(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(SAVE_KEY);
  } catch {
    /* 저장소 접근 불가(사생활 모드 등) — 무시 */
  }
}

// ─────────────────────────────── 리듀서 래퍼 ───────────────────────────────

/**
 * 구 useTRPGGame 의 createReducerWithPrefixes 와 동일한 형태.
 * 매 디스패치마다 현재 언어의 접두사 표를 3번째 인자로 넘겨 준다 —
 * 이게 있어야 기승/기척차단/대마력 같은 클래스 스킬이 코어 판정에 반영된다.
 */
function createReducerWithPrefixes() {
  return (state: GameState, action: GameAction): GameState =>
    gameReducer(state, action, getSkillPrefixes(i18n.language));
}

export interface UseGameOptions {
  participants: Servant[];
  playerServantId: number;
  fateSetting: number;
  catalystServantId?: number;
  /** 이어하기: 복원된 상태로 시작한다 (participants 등은 무시) */
  resumeState?: GameState | null;
}

export type UseGameReturn = ReturnType<typeof useGame>;

export function useGame(opts: UseGameOptions) {
  const { participants, playerServantId, fateSetting, catalystServantId, resumeState } = opts;

  // 초기 상태는 마운트 시 1회만 만든다. seed 는 시각+플레이어 서번트 —
  // core 는 Date.now 금지지만 훅은 허용된다(시드를 밖에서 주입하는 이유).
  const initialState = useMemo(
    () =>
      resumeState ??
      createNewGame({
        seed: `${Date.now()}-${playerServantId}`,
        participants,
        playerServantId,
        fateSetting,
        catalystServantId,
      }),
    // 마운트 시 확정 — 참가자 배열의 참조가 바뀌어도 게임을 다시 만들지 않는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const reducer = useMemo(() => createReducerWithPrefixes(), []);
  const [state, dispatch] = useReducer(reducer, initialState);

  // ── 언어 전환 재수화 (구 syncServantLanguage) ──
  // core 에는 그런 액션이 없으므로 훅에서 새 state 를 조립해 loadState 로 밀어 넣는다.
  const { byId } = useServantData();
  const stateRef = useRef(state);
  stateRef.current = state;

  useEffect(() => {
    const current = stateRef.current;
    const remapped: Record<number, Servant> = {};
    let changed = false;
    for (const key of Object.keys(current.servantMap)) {
      const id = Number(key);
      const resolved = byId.get(id);
      if (resolved && resolved !== current.servantMap[id]) changed = true;
      remapped[id] = resolved ?? current.servantMap[id];
    }
    if (!changed) return;
    dispatch({ type: "loadState", state: { ...current, servantMap: remapped } });
  }, [byId]);

  // ── 디바운스 자동저장 ──
  // 종료(gameOver)에 도달하면 저장하지 않고 **기존 세이브를 지운다** —
  // 그러지 않으면 「이어하기」가 끝난 전쟁의 직전 상태로 되돌아간다.
  useEffect(() => {
    if (state.phase === "gameOver") {
      clearSavedGame();
      return;
    }
    if (typeof window === "undefined") return;
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(SAVE_KEY, JSON.stringify(serializeGame(state, Date.now())));
      } catch {
        /* 용량 초과/사생활 모드 — 자동저장 실패는 게임을 막지 않는다 */
      }
    }, AUTOSAVE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [state]);

  // ─────────────────────────── 액션 크리에이터 ───────────────────────────
  // 리듀서 규약상 거부된 액션은 **같은 참조**를 돌려준다 → UI 는 아무 일도 없던 것처럼 산다.

  const endSegment = useCallback(() => dispatch({ type: "endSegment" }), []);
  const setIntent = useCallback((intent: Intent) => dispatch({ type: "setIntent", intent }), []);
  const research = useCallback(
    (targetFactionId: number) => dispatch({ type: "research", targetFactionId }),
    [],
  );
  const workshopFortify = useCallback(() => dispatch({ type: "workshopFortify" }), []);
  const ambush = useCallback(() => dispatch({ type: "ambush" }), []);
  const buildTerritory = useCallback(() => dispatch({ type: "buildTerritory" }), []);

  const acceptEncounter = useCallback(
    (seedIndex: number, initialDistance?: Distance) =>
      dispatch({ type: "acceptEncounter", seedIndex, initialDistance }),
    [],
  );
  const declineEncounter = useCallback(
    (seedIndex: number) => dispatch({ type: "declineEncounter", seedIndex }),
    [],
  );
  const beheadDecision = useCallback(
    (useSeal: boolean) => dispatch({ type: "beheadDecision", useSeal }),
    [],
  );
  const betrayalDecision = useCallback(
    (useSeal: boolean) => dispatch({ type: "betrayalDecision", useSeal }),
    [],
  );
  const closeCombat = useCallback(() => dispatch({ type: "closeCombat" }), []);

  const moveServant = useCallback(
    (factionId: number, to: NodeId) => dispatch({ type: "moveServant", factionId, to }),
    [],
  );
  const moveMaster = useCallback(
    (factionId: number, to: NodeId) => dispatch({ type: "moveMaster", factionId, to }),
    [],
  );
  const investigateNode = useCallback(
    (factionId: number, node: NodeId) => dispatch({ type: "investigateNode", factionId, node }),
    [],
  );
  const occupyLeyline = useCallback(
    (factionId: number, node: NodeId) => dispatch({ type: "occupyLeyline", factionId, node }),
    [],
  );

  const manaSupply = useCallback(
    (method: SupplyMethod, input: number) => dispatch({ type: "manaSupply", method, input }),
    [],
  );
  const skipManaSupply = useCallback(() => dispatch({ type: "skipManaSupply" }), []);
  const manaTransfer = useCallback(
    (amount: number) => dispatch({ type: "manaTransfer", amount }),
    [],
  );

  const combatCommand = useCallback(
    (command: CombatCommand) => dispatch({ type: "combatCommand", command }),
    [],
  );
  const npResponse = useCallback(
    (choice: NpResponse) => dispatch({ type: "npResponse", choice }),
    [],
  );

  const confirmRoll = useCallback(() => dispatch({ type: "confirmRoll" }), []);
  const rerollDice = useCallback(() => dispatch({ type: "rerollDice" }), []);
  const setWish = useCallback((wish: string) => dispatch({ type: "setWish", wish }), []);
  const advancePhase = useCallback(() => dispatch({ type: "advancePhase" }), []);
  const loadState = useCallback(
    (next: GameState) => dispatch({ type: "loadState", state: next }),
    [],
  );

  return {
    state,
    // 운영 루프
    endSegment,
    setIntent,
    research,
    workshopFortify,
    ambush,
    buildTerritory,
    // 조우 / 결단
    acceptEncounter,
    declineEncounter,
    beheadDecision,
    betrayalDecision,
    closeCombat,
    // 맵
    moveServant,
    moveMaster,
    investigateNode,
    occupyLeyline,
    // 마력
    manaSupply,
    skipManaSupply,
    manaTransfer,
    // 전투
    combatCommand,
    npResponse,
    // 코어
    confirmRoll,
    rerollDice,
    setWish,
    advancePhase,
    loadState,
  };
}
