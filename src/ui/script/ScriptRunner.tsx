import { useState, useRef, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import ScreenEffects, { type ScreenEffectsHandle } from "../../components/simulation/ScreenEffects";
import AdvBox from "./AdvBox";
import NvlOverlay from "./NvlOverlay";
import LogLine from "./LogLine";
import BacklogOverlay from "./BacklogOverlay";
import type { ScriptEvent } from "../../text/scriptTypes";

interface ScriptRunnerProps {
  queue: ScriptEvent[];
  /** 큐가 소진되고(마지막 이벤트까지 확인됨) 나면 호출 */
  onDrained?: () => void;
  autoDelayMs?: number;
}

const LOG_STACK_CAP = 4;
const LOG_AUTO_ADVANCE_MS = 550;
const DEFAULT_AUTO_DELAY = 1200;

const FX_GOLD = "#c9a961";
const FX_CRIMSON = "#8b1a1a";

interface LogStackEntry {
  id: string;
  text: string;
}

// ADV(하단 박스)/NVL(전체화면)/LOG(모노 인라인 스택) 3모드를 순서대로 재생하는 큐 러너.
// 리듀서는 이 재생 상태를 전혀 모른다 — UI가 logCursor 개념으로만 큐를 소비한다.
export default function ScriptRunner({ queue, onDrained, autoDelayMs = DEFAULT_AUTO_DELAY }: ScriptRunnerProps) {
  const { t } = useTranslation("trpg");
  const [cursor, setCursor] = useState(0);
  const [played, setPlayed] = useState<ScriptEvent[]>([]);
  const [logStack, setLogStack] = useState<LogStackEntry[]>([]);
  const [autoMode, setAutoMode] = useState(false);
  const [backlogOpen, setBacklogOpen] = useState(false);
  const fxRef = useRef<ScreenEffectsHandle>(null);

  const currentEvent = cursor < queue.length ? queue[cursor] : null;

  // 큐 자체가 교체되면(새 씬) 처음부터
  useEffect(() => {
    setCursor(0);
    setPlayed([]);
    setLogStack([]);
  }, [queue]);

  // fx 트리거 (재사용: ScreenEffects는 새로 만들지 않는다)
  useEffect(() => {
    if (!currentEvent?.fx) return;
    if (currentEvent.fx === "shake") fxRef.current?.shake();
    else if (currentEvent.fx === "flashGold") fxRef.current?.flash(FX_GOLD);
    else if (currentEvent.fx === "flashCrimson") fxRef.current?.flash(FX_CRIMSON);
    else if (currentEvent.fx === "dim") fxRef.current?.dim();
  }, [currentEvent]);

  const advance = useCallback(() => {
    setPlayed(prev => (currentEvent ? [...prev, currentEvent] : prev));
    setCursor(c => c + 1);
  }, [currentEvent]);

  // log 모드는 탭을 기다리지 않고, 스택에 쌓은 뒤 짧은 시간 후 자동 진행한다.
  useEffect(() => {
    if (!currentEvent || currentEvent.mode !== "log") return;
    const text = currentEvent.lines.map(l => l.text).join(" ");
    setLogStack(prev => [...prev.slice(-(LOG_STACK_CAP - 1)), { id: currentEvent.id, text }]);
    const timer = setTimeout(advance, LOG_AUTO_ADVANCE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentEvent]);

  useEffect(() => {
    if (queue.length > 0 && cursor >= queue.length) {
      onDrained?.();
    }
  }, [cursor, queue.length, onDrained]);

  // ↑ 키로 백로그 열기
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "ArrowUp") setBacklogOpen(true);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  return (
    <div className="script-runner">
      <ScreenEffects ref={fxRef} />

      <div className="script-runner-log-stack">
        {logStack.map(entry => (
          <LogLine key={entry.id} text={entry.text} />
        ))}
      </div>

      {currentEvent?.mode === "adv" && (
        <AdvBox event={currentEvent} onEventComplete={advance} auto={autoMode} autoDelayMs={autoDelayMs} />
      )}
      {currentEvent?.mode === "nvl" && (
        <NvlOverlay event={currentEvent} onEventComplete={advance} auto={autoMode} autoDelayMs={autoDelayMs} />
      )}

      <div className="script-runner-controls">
        <button
          type="button"
          aria-pressed={autoMode}
          onClick={() => setAutoMode(a => !a)}
          title={t("stage.autoToggle")}
        >
          {autoMode ? t("stage.autoOn") : t("stage.autoOff")}
        </button>
        <button type="button" onClick={() => setBacklogOpen(true)} aria-label={t("stage.backlogTitle")}>
          ↑
        </button>
      </div>

      <BacklogOverlay open={backlogOpen} onClose={() => setBacklogOpen(false)} events={played} />
    </div>
  );
}
