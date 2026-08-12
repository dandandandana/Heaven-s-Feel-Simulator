// OWNED BY T10b (UI 컷오버) — 구 src/engine/narrativeFormatter.ts 에 살던
// 렌더 레이어 계약(NarrativeLine)을 engine 삭제에 앞서 여기로 이주시킨 것.
//
// core 는 문자열을 굽지 않는다(순수성). 이 타입들은 **이미 지역화된 한 줄**을
// 어떤 연출로 그릴지만 기술하는 프레젠테이션 계약이며, src/ui 와 src/text 가 공유한다.

/** 한 줄에 입힐 연출 (index.css `.script-text-<effect>` 와 1:1 대응) */
export type NarrativeEffect =
  | "normal"
  | "np_glow"
  | "critical"
  | "stealth_fade"
  | "elimination"
  | "draw"
  | "servant_dialogue";

/** 타이프라이터 속도 */
export type NarrativeSpeed = "fast" | "normal" | "slow";

export interface NarrativeLine {
  text: string;
  effect: NarrativeEffect;
  speed: NarrativeSpeed;
  /** 이 줄을 시작하기 전 대기 (ms) */
  delay: number;
}
