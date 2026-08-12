// OWNED BY T1 (골격) — 각 도메인은 **case 하나만 추가**한다.
//
// ── pendingRoll 재개 패턴 (플랜 §2, 운명점) ─────────────────────────────
// 1. 도메인 핸들러가 플레이어 판정을 만나면, 굴림 결과를 즉시 소비하지 않고
//    `state.pendingRoll = { record, rerollsUsed: 0, resume: { kind: "xxx", ...ctx }, spec }`
//    로 세우고 phase 를 "diceResult" 로 바꾼 뒤 return 한다.
// 2. UI는 DiceRollCard를 띄우고 「확정」/「재굴림 (n/N)」을 노출한다.
// 3. `confirmRoll` → gameReducer가 pendingRoll을 걷어내고 record를 rollLog에 적재한 뒤
//    이 함수를 호출한다. `rerollDice` → 같은 spec으로 다시 굴리고 pendingRoll만 갱신.
// 4. 여기서 resume.kind 로 분기해 **원래 핸들러의 나머지 절반**을 실행한다.
//    (핸들러는 "판정 전 / 판정 후" 두 함수로 쪼개고, 뒷부분을 여기서 부른다)
//
// 도메인 추가 절차: XxxResume(자기 타입 파일의 `never`)을 실제 유니온으로 교체 →
// 여기에 `case "xxxSomething": return continueXxx(state, record, resume);` 1줄 추가.
// ────────────────────────────────────────────────────────────────────────

import type { LogEntry } from "../base";
import type { RollRecord } from "../diceTypes";
import type { GameState, ResumeContext } from "../state";
import { resumeCombatRoll } from "./combatReducer";
import { resumeManaRoll } from "./manaReducer";
import { resumeMapRoll } from "../systems/movement";
import { continueResearch } from "./operations";

/**
 * pendingRoll 확정 후 continuation 실행.
 * @param state pendingRoll이 이미 제거되고 record가 rollLog에 적재된 상태
 * @param record 확정된 판정 기록 (재굴림 반영 최종본)
 * @param resume 제거되기 전 pendingRoll이 들고 있던 재개 컨텍스트
 */
export function resolvePendingRoll(
  state: GameState,
  record: RollRecord,
  resume: ResumeContext,
): GameState {
  switch (resume.kind) {
    case "debug": {
      // 픽스처/테스트 전용 경로. 실제 continuation은 없고,
      // 도메인 케이스가 따라야 할 "rollRef 배선" 예시만 남긴다.
      const entry: LogEntry = {
        day: state.day,
        segment: state.segment,
        phase: String(state.phase),
        key: "log.debug.rollResolved",
        params: { outcome: record.result.outcome, total: record.result.total },
        rollRef: state.rollLog.length - 1,
      };
      return { ...state, log: [...state.log, entry] };
    }
    // ── 도메인 continuation (오케스트레이터 배선) ──
    case "distanceContest":
    case "combatAttack":
    case "combatDefense":
    case "observeCheck":
    case "proposeCheck":
    case "luckSave":
      return resumeCombatRoll(state, record, resume);

    case "concealContest":
    case "investigate":
      return resumeMapRoll(state, record, resume);

    case "manaSupplyRoll":
      return resumeManaRoll(state, record, resume);

    case "researchRoll":
      return continueResearch(state, record, resume);

    default:
      return state;
  }
}
