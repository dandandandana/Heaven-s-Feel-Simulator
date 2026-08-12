// OWNED BY T1 — **배럴 전용**. 도메인 타입 파일들을 재수출만 한다.
// 충돌 회피 규칙: 새 도메인 타입 파일이 생기면 이 파일에는 `export * from "./xxx";` 1줄만 append.
// core 내부 모듈끼리는 순환을 피하려고 이 배럴 대신 구체 파일을 직접 import 할 것.
// (배럴은 UI/테스트 등 소비자용)

export * from "./base";
export * from "./rng";
export * from "./diceTypes";
export * from "./factionTypes";
export * from "./combatTypes";
export * from "./intelTypes";
export * from "./mapTypes";
export * from "./manaTypes";
export * from "./operationsTypes";
export * from "./state";
export * from "./effects/types";
