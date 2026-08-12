// OWNED BY ORCHESTRATOR / T10 (배선 통합 패스)
// createInitialState(순수 골격) 위에 도메인 런타임을 합성하는 신규 게임 팩토리.
// state.ts ↔ systems/* 순환 import 를 피하기 위해 별도 파일로 둔다.

import type { GameState, CreateInitialStateOptions } from "./state";
import { createInitialState } from "./state";
import { makeRng } from "./rng";
import { initMapRuntime } from "./systems/movement";
import { initIntelMatrix } from "./systems/intel";
import type { ManaRuntimeState } from "./manaTypes";
import { emptyOperationsRuntime } from "./operationsTypes";
import { getInitialAffection } from "../data/servantPersonality";
import { START_NODES } from "../data/map/fuyuki";

export function emptyManaRuntime(): ManaRuntimeState {
  return { vulnerableTonight: [], apPenaltyNextNight: [], exposedByTransfer: [] };
}

/**
 * 신규 게임 생성 — 골격 상태 + 시작 위치 + 성격별 초기 친밀도 + 맵 슬롯 시드 추첨
 * + 인텔 행렬 + 마나/운영 런타임.
 *
 * 초기 친밀도(T10): data/servantPersonality.getInitialAffection(성격별 25~55).
 *   촉매 소환으로 부른 서번트(opts.catalystServantId)는 +10 — "인연이 있는 소환"의 보상이다.
 */
export function createNewGame(opts: CreateInitialStateOptions): GameState {
  const base = createInitialState(opts);

  const factions = base.factions.map((faction, index) => {
    const node = START_NODES[index % START_NODES.length];
    const servant = base.servantMap[faction.servantId];
    const affection = servant
      ? getInitialAffection(
          servant.id,
          servant.class,
          opts.catalystServantId !== undefined && opts.catalystServantId === servant.id,
        )
      : faction.affection;
    return { ...faction, masterNode: node, servantNode: node, affection };
  });

  const rng = makeRng(base.rng);
  const mapState = initMapRuntime(rng);

  return {
    ...base,
    rng: rng.state(),
    factions,
    mapState,
    intel: initIntelMatrix(factions.map((f) => f.id)),
    manaRuntime: emptyManaRuntime(),
    ops: emptyOperationsRuntime(),
  };
}
