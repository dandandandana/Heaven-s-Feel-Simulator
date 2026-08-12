// OWNED BY T6/T7/T8 (전투) — 전투 태스크만 이 파일을 수정한다.
// state.ts / reducer/index.ts / reducer/resume.ts 는 이 파일의 심볼을 "합성"만 하므로,
// 전투 도메인이 확장돼도 그 파일들은 건드릴 필요가 없다.
//
// 스펙 §7 (CBT-08~CBT-23) + 플랜 §3.
// T6 = 셸(서브 상태머신 / 거리 / 스탠스 / 간합) · T7 = 피해·NP · T8 = 상태이상·제안·AI.

// ─────────────────────────────── 페이즈 ───────────────────────────────

/**
 * 전투 서브 상태머신 페이즈 (GamePhase에 합성됨).
 *   combatIntro → combatActionSelect ⇄ (diceResult: 코어 페이즈, 거리 대항 등)
 *               → combatTurnResolve → (npResponsePrompt) → combatEnd
 * NOTE: "diceResult"는 CorePhase(T1) 소유다. 플레이어 판정이 걸리면 그쪽으로 잠시 빠졌다가
 *       pendingRoll 확정 시 resume 컨텍스트로 이 상태머신에 되돌아온다.
 */
export type CombatPhase =
  | "combatIntro"
  | "combatActionSelect"
  | "combatTurnResolve"
  | "npResponsePrompt"
  | "combatEnd";

// ─────────────────────────── 스탠스 / 거리 ───────────────────────────

/** §7.4 스탠스 — 공세 / 견제 / 관측(공격 포기, 단서 채굴) */
export type Stance = "offense" | "harass" | "observe";

/** CBT-09 매 턴 제출하는 거리 의도 */
export type DistanceMove = "advance" | "hold" | "retreat";

/** CBT-08 거리(간합) 0=접적 1=근접 2=중거리 3=원거리 4=이탈권 */
export type Distance = 0 | 1 | 2 | 3 | 4;

// ─────────────────────────── 상태이상 (CBT-19) ───────────────────────────

/**
 * CBT-19 7종. **타입만 여기 산다** — 발생원/틱/해제 동작은 T8(systems/statuses.ts).
 *   curse    저주    −1 전 판정 + 도트
 *   fear     공포    −2 공격, 2스택 시 접근 불가
 *   stun     스턴    행동 불가
 *   skillSeal 스킬봉쇄
 *   npSeal   보구봉쇄 (약캐의 생명줄 — DICE-08 ②)
 *   bleed    출혈    도트
 *   daze     현혹    −3 방어
 */
export type StatusId =
  | "curse"
  | "fear"
  | "stun"
  | "skillSeal"
  | "npSeal"
  | "bleed"
  | "daze";

/** CBT-20 스택 + 턴 복합 표기 ("2턴 2스택") */
export interface StatusInstance {
  id: StatusId;
  stacks: number;
  turns: number;
}

// ─────────────────────────── 전투 상태 ───────────────────────────

/** 전투 참가 1측. 진영 상태(FactionState)와 달리 **전투 안에서만** 사는 값들. */
export interface CombatantState {
  factionId: number;
  /** 0~HP_MAX. 전투마다 만피로 시작한다 (전투 간 이월 없음 — R1 기본값) */
  hp: number;
  /** 0~NP_GAUGE_FULL. FactionState.npGauge 에서 이월되고 종료 시 되쓰기된다 (MANA-01) */
  npGauge: number;
  stance: Stance;
  statuses: StatusInstance[];
  /** 보구를 개방했는가 (진명 공개 — INFO 파급) */
  npUnveiled: boolean;
  /** OPEN-03 태세 붕괴 잔여 턴 (>0 이면 무행동 + 방어 −6) */
  postureBrokenTurns: number;
  /** DICE-13 행운 세이브는 전투당 1회 */
  luckSaveUsed: boolean;
  /** CBT-10 거리 4를 연속 유지한 턴 수 (이탈 성립 조건) */
  distanceHeld4: number;
}

/** 전투 참가측 식별자 (T7이 combatMath 와 공유) */
export type CombatSide = "player" | "enemy";

/** GameState.combat 의 실체 (R1은 1:1만 — CBT-24 다대일은 후순위) */
export interface CombatState {
  /** 1부터 */
  turn: number;
  distance: Distance;
  player: CombatantState;
  enemy: CombatantState;
  /** 보구 개방 선언 중 — 상대의 대응 1턴 대기 (§7.6) */
  pendingNp: { by: CombatSide } | null;
  /** CBT-16 제안 성공 = 임시 불가침 */
  truce: boolean;
  /** null 이면 진행 중 */
  ended: null | CombatEndReason;
  /** CBT-23 조우 초기 거리를 누가 골랐는가 (정보의 보상) */
  initialDistanceChooser: CombatSide | null;
  /**
   * T7 선공권 (CBT-04 "민첩 → 선공권").
   * **추가 굴림 없이** 그 턴 거리 대항의 승자가 그대로 선공을 가져간다.
   * 거리 굴림이 없었던 턴(양측 유지)에는 민첩 스탯보정이 높은 쪽 — 동률이면 플레이어.
   */
  initiative: CombatSide;
  // EXTENSION(T8): 관측으로 캔 단서 버퍼, AI 정책 메모
}

export type CombatEndReason =
  | "playerWin"
  | "enemyWin"
  | "playerEscaped"
  | "enemyEscaped"
  | "truce"
  | "turnCap";

// ─────────────────────────── 커맨드 / 액션 ───────────────────────────

/**
 * CBT-15 턴 행동. 공격/스킬/이탈은 **거리 의도를 함께 제출**한다 (CBT-09).
 * 회피는 "공격 포기 + 후퇴 1칸"이 규칙이므로 move 를 받지 않는다.
 */
export type CombatCommand =
  | { kind: "attack"; move: DistanceMove }
  | { kind: "skill"; skillId: string; move: DistanceMove }
  | { kind: "evade" }
  | { kind: "stance"; stance: Stance }
  | { kind: "npUnveil" }
  | { kind: "disengage"; move: DistanceMove }
  | { kind: "sealEscape" }
  | { kind: "propose" };
// EXTENSION(T7): { kind: "counterNp" } 등 개방 응수 계열은 NpResponse 로 들어간다.

/**
 * §7.6 보구 개방 선언에 대한 대응 1턴.
 * "none" 은 유저 선택지가 아니라 **무대응 해석**(AI 정책이 아무것도 못 고를 때)을 위한 내부 값이다.
 */
export type NpResponse = "evade" | "guard" | "sealEscape" | "disengage" | "counterNp";
export type NpResponseResolved = NpResponse | "none";

/** 전투 액션 (GameAction 에 합성됨) */
export type CombatAction =
  | { type: "combatCommand"; command: CombatCommand }
  | { type: "npResponse"; choice: NpResponse };

/**
 * pendingRoll 재개 컨텍스트의 전투 몫 (reducer/resume.ts 가 kind 로 분기).
 *
 * T6에서 실제로 발생하는 것은 "distanceContest" 와 "proposeCheck" 둘뿐이다.
 * 나머지는 T7/T8이 채울 자리 — 유니온 멤버는 지금 확정해 두어야 resume.ts 가
 * 한 번만 수정된다.
 */
export type CombatResume =
  | {
      kind: "distanceContest";
      playerMove: DistanceMove;
      enemyMove: DistanceMove;
      playerCommand: CombatCommand;
      /**
       * T6 추가: 적 커맨드도 pendingRoll 왕복(세이브/로드 포함)을 살아남아야 한다.
       * (적 정책은 rng를 소비하므로 재개 시 다시 뽑으면 결정성이 깨진다)
       */
      enemyCommand: CombatCommand;
    }
  /** T7: 플레이어가 **때리는** 명중 대항 재개 (a = 플레이어 = 공격측) */
  | { kind: "combatAttack"; attackerId: number; attacker: CombatSide; turn: TurnContinuation }
  /**
   * T7: 플레이어가 **맞는** 명중 대항 재개 (a = 플레이어 = 방어측).
   * 굴림의 a측을 언제나 플레이어로 두는 이유 = dice.rerollRecord 가 a측 눈만 다시 굴리기 때문.
   * 즉 운명점은 "내 주사위"에만 쓰인다 (§6.3).
   */
  | { kind: "combatDefense"; attackerId: number; attacker: CombatSide; turn: TurnContinuation }
  /** T7: 관측 스탠스 단서 채굴 판정 재개 (INFO) */
  | { kind: "observeCheck"; side: CombatSide; turn: TurnContinuation }
  /**
   * T7: 행운 세이브(DICE-13) 재개.
   * ⚠️ INTEGRATION(orchestrator): reducer/resume.ts 의 resolvePendingRoll 에
   *    `case "luckSave":` 1줄을 추가해야 이 경로가 살아난다. 추가 전까지는
   *    config/combat.ts 의 LUCK_SAVE_INTERACTIVE=false 가 인라인 해석으로 우회시킨다.
   */
  | { kind: "luckSave"; side: CombatSide; turn: TurnContinuation | null }
  /** CBT-16 제안 판정 재개 */
  | { kind: "proposeCheck" };

/**
 * T7: 턴이 판정 중간에 파킹돼도(세이브/로드 포함) 남은 스텝을 그대로 이어가기 위한 continuation.
 * 리듀서가 아니라 **상태**에 실려 왕복하므로 JSON 안전한 값만 담는다.
 */
export interface TurnContinuation {
  playerCommand: CombatCommand;
  enemyCommand: CombatCommand;
  /** 아직 행동을 해석하지 않은 측 (선공권 순서대로) */
  remaining: CombatSide[];
  /** true = 플레이어 판정을 pendingRoll 로 띄우는 인터랙티브 경로 */
  interactive: boolean;
}
