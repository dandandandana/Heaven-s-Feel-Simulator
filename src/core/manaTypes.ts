// OWNED BY T4 (MANA) — 마력 태스크만 이 파일을 수정한다.
// 마력 전달 효율(MANA-02) / 공급 3방식(MANA-04) / NP 경제(MANA-01).
// 마력 상태 자체는 FactionState(mana/manaMax/manaRegen/npGauge)에 이미 있으므로
// 별도 GameState 슬롯을 쓰지 않는다.

/** 공급 3방식 (MANA-04): 의식(무분산 확정) / 직접(고분산) / 동조(저분산·고친밀도) */
export type SupplyMethod = "ritual" | "direct" | "attune";

/**
 * manaSupply.ts(구 엔진, FROZEN) 5종 결과를 그대로 계승한다.
 * critical_fail → criticalFail 로만 개명 (camelCase 통일). 나머지 의미는 동일.
 */
export type ManaSupplyResult = "perfect" | "good" | "normal" | "poor" | "criticalFail";

/**
 * GameState에는 아직 자리가 없는 마력 런타임 부가 상태 (요소 = FactionState.id).
 *
 * INTEGRATION(orchestrator): T10 통합 시 GameState에 `manaRuntime: ManaRuntimeState` 슬롯을
 * 추가하고, createInitialState()에서
 *   { vulnerableTonight: [], apPenaltyNextNight: [], exposedByTransfer: [] }
 * 로 초기화할 것. 밤 종료(nightEnd) 처리 시 vulnerableTonight/exposedByTransfer는 매 밤
 * 리셋하고, apPenaltyNextNight는 다음 세그먼트 AP 계산에서 소비 후 제거할 것.
 * 그 전까지는 applyManaRuntime()의 반환값을 호출자가 별도로 들고 다닌다.
 */
export interface ManaRuntimeState {
  /** 동조(attune) 공급 사용 진영 — 그날 밤 피탐지 +ATTUNE_VULNERABLE_DETECT_BONUS */
  vulnerableTonight: number[];
  /** 공급 대실패(회로 역류) 또는 전달 각인 부담(25↑) 진영 — 다음 밤 AP −1 */
  apPenaltyNextNight: number[];
  /** 대량 전달(15↑)로 위치가 노출된 진영 */
  exposedByTransfer: number[];
}

/**
 * 마력 액션. T1 스텁(`manaCommand`)을 실제 유니온으로 교체.
 * reducer/index.ts는 `case "manaSupply"/"manaTransfer"/"skipManaSupply":` 위임만 추가하면 된다
 * (INTEGRATION — reducer/index.ts는 T4 소유가 아니므로 직접 수정하지 않음).
 */
export type ManaAction =
  | { type: "manaSupply"; method: SupplyMethod; input: number }
  | { type: "manaTransfer"; amount: number }
  | { type: "skipManaSupply" };

/**
 * pendingRoll 재개 컨텍스트의 마력 몫.
 * 직접/동조 공급 판정만 주사위를 굴린다 (의식은 무판정 확정 변환 — MANA-04).
 * MANA-08(운명점으로 대실패 강등)은 이 재개 패턴에 이미 내장되어 있다: 대실패가 뜨면
 * 플레이어는 diceResult 페이즈에서 rerollDice로 재굴림하면 그만이다.
 */
export type ManaResume = { kind: "manaSupplyRoll"; method: SupplyMethod; input: number };

/**
 * resolveSupplyRoll()의 산출물. applySupplyOutcome()이 GameState(FactionState)에 반영하고,
 * narrationRef는 렌더 레이어(src/text, i18n 허용 구역)가 data/text/manaSupplyText.ts의
 * pickSupplyNarration()으로 실제 문장을 뽑는 데 쓴다 (core는 문자열을 굽지 않는다).
 */
export interface ManaSupplyOutcome {
  result: ManaSupplyResult;
  npDelta: number;
  manaSpent: number;
  affectionDelta: number;
  /** 대성공 한정 SUPPLY_CRIT_BUFF, 그 외 0 */
  nextCombatBuff: number;
  /** 대실패 한정 -CIRCUIT_BACKLASH_HP, 그 외 0 */
  masterHpDelta: number;
  apPenalty: boolean;
  narrationRef: { personality: string; result: ManaSupplyResult; servantId: number };
}
