// LogEntry(key+params) → ScriptEvent[] 변환기.
// 지금은 얇은 버전: 로그 하나 = ADV/NVL/LOG 이벤트 하나(단일 라인). 통합 태스크(T10/T15)에서
// rollLog·복수 라인 묶기 등으로 확장될 예정이라, 여기선 순수하고 테스트하기 쉬운 형태로만 유지한다.
import type { ScriptEvent, ScriptMode } from "./scriptTypes";

export interface LogEntryLike {
  day: number;
  key: string;
  params: Record<string, string | number>;
}

// react-i18next의 TFunction과 호환되는 최소 형태만 정의한다 (src/text는 i18n import는 허용되지만,
// 이 파일 자체는 i18next에 커플링하지 않고 함수를 주입받아 순수하게 테스트한다).
export type TFunction = (key: string, params?: Record<string, unknown>) => string;

// 키 접두사 → 기본 모드 레지스트리. "trpg:log." 는 시스템/판정 로그 → log 모드.
// "np"를 포함하는 키는 보구 연출 후보로 간주해 nvl로 승격한다(개별 규칙, 접두사 무관).
export const MODE_BY_KEY_PREFIX: Record<string, ScriptMode> = {
  "trpg:log.": "log",
  "trpg:narrative.": "adv",
  "trpg:memoir.": "nvl",
  "trpg:loop.": "adv",
};

const NP_KEY_PATTERN = /np/i;

export function resolveScriptMode(key: string): ScriptMode {
  if (NP_KEY_PATTERN.test(key)) return "nvl";
  for (const prefix of Object.keys(MODE_BY_KEY_PREFIX)) {
    if (key.startsWith(prefix)) return MODE_BY_KEY_PREFIX[prefix];
  }
  return "adv";
}

export function buildScript(entries: LogEntryLike[], t: TFunction): ScriptEvent[] {
  return entries.map((entry, index) => {
    const mode = resolveScriptMode(entry.key);
    const text = t(entry.key, entry.params);
    return {
      id: `${entry.day}-${index}-${entry.key}`,
      mode,
      lines: [
        {
          text,
          effect: "normal",
          speed: "normal",
          delay: 0,
        },
      ],
    } satisfies ScriptEvent;
  });
}
