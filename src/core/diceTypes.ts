// OWNED BY T1 (shapes) / CONSUMED BY T2 (dice.ts 구현)
// d32 판정 엔진의 타입만 정의한다. 실제 굴림/캡/대항 로직은 T2의 core/dice.ts.
// 스펙 §6 DICE-01~DICE-08 참조.

/**
 * 보정 종류 — UI(DiceRollCard)가 색/그룹으로 표기하고,
 * capMods()(T2)가 kind === "skill" 에 개별 ±6 / 합계 ±9 캡을 건다 (DICE-07).
 */
export type ModKind =
  | "stat"       // (스탯점수 − 5.5) × 3  (DICE-02)
  | "skill"      // 스킬·효과 프리미티브 (캡 대상)
  | "info"       // 단서/진명 보정 (INFO, 상한 +6)
  | "situation"  // 지형·거리·상황
  | "status"     // 상태이상
  | "stance"     // 공세/견제/관측
  | "fate";      // 운명점 등 메타

export interface RollModifier {
  /** i18n 키 (출처 라벨). 지역화된 문자열 금지. */
  key: string;
  kind: ModKind;
  value: number;
}

export type RollOutcome = "critSuccess" | "success" | "failure" | "critFailure";

export interface RollResult {
  /** 자연값 1~32 (DICE-04: 32=대성공 / 1=대실패) */
  natural: number;
  mods: RollModifier[];
  modTotal: number;
  total: number;
  /** 고정 DC 16/22/28 (DICE-03). 대항 판정에서는 없을 수 있다. */
  dc?: number;
  outcome: RollOutcome;
  /** 성공/실패 여유차. 대항에서는 승자값 − 패자값 (≥10 = 압도, DICE-05) */
  margin: number;
  capsApplied: { skillCap: boolean; gapCap: boolean };
}

/** rollLog(링버퍼)에 적재되는 1건. 리플레이 결정성 + 버그 재현용. */
export interface RollRecord {
  id: number;
  day: number;
  /** 전투 중 굴림이면 전투 턴 번호 */
  turn?: number;
  actorFactionId: number;
  /** 판정 목적 i18n 키 (예: "roll.purpose.evade") */
  purposeKey: string;
  result: RollResult;
  /** 대항 판정(DICE-05)일 때 상대편 결과 */
  opposed?: {
    vsFactionId: number;
    result: RollResult;
    /** actorFactionId 기준 승패 */
    won: boolean;
  };
  rerollCount: number;
  /** DICE-06: 적 굴림은 눈만 공개, 보정은 비공개 */
  hideMods?: boolean;
}

// ─────────────────── 대항 판정 (DICE-05) — APPENDED BY T2 ───────────────────

/**
 * 대항 판정 1회의 결과. `a` = 행위측(actorFactionId), `b` = 상대측.
 *
 * - 승패는 **총합 비교**로만 정해진다. 동점은 `advantaged` 측 승.
 * - 개별 `RollResult.outcome` 의 대성공/대실패는 **자연값 표기**라서
 *   대항 승패와 독립이다. (자연 32로도 총합이 밀리면 진다 — 연출용 신호)
 * - `margin` 은 승자 총합 − 패자 총합(항상 ≥ 0). 각 RollResult 의 margin 은
 *   승자 +margin / 패자 −margin 으로 부호가 붙는다.
 */
export interface OpposedResult {
  a: RollResult;
  b: RollResult;
  winner: "a" | "b";
  margin: number;
  /** margin ≥ OVERWHELM_MARGIN(10) — "압도" 연출 분기 */
  overwhelming: boolean;
}
