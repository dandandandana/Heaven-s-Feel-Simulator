import { useState, useRef, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import TypewriterText, { type TypewriterTextHandle } from "./TypewriterText";
import type { ScriptEvent } from "../../text/scriptTypes";

interface AdvBoxProps {
  event: ScriptEvent;
  onEventComplete: () => void;
  /** 자동 모드: 라인이 다 타이핑되면 탭 없이도 delay 후 자동 진행 */
  auto?: boolean;
  autoDelayMs?: number;
}

// 하단 고정 대사 박스. 탭/클릭 어디서나 진행:
// 1탭째 = 현재 라인 즉시 완성, 2탭째(완성 후) = 다음 라인 또는 다음 이벤트로.
export default function AdvBox({ event, onEventComplete, auto = false, autoDelayMs = 1200 }: AdvBoxProps) {
  const { t } = useTranslation("trpg");
  const [lineIdx, setLineIdx] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const typerRef = useRef<TypewriterTextHandle>(null);

  useEffect(() => {
    setLineIdx(0);
    setWaiting(false);
  }, [event.id]);

  const currentLine = event.lines[lineIdx];
  const isLastLine = lineIdx >= event.lines.length - 1;

  const handleLineTyped = useCallback(() => setWaiting(true), []);

  const handleTap = useCallback(() => {
    if (!waiting) {
      typerRef.current?.skip();
      return;
    }
    if (isLastLine) {
      onEventComplete();
    } else {
      setLineIdx(i => i + 1);
      setWaiting(false);
    }
  }, [waiting, isLastLine, onEventComplete]);

  // 자동 모드: 완성되어 대기 중이면 delay 뒤 스스로 탭한 것처럼 진행
  useEffect(() => {
    if (!auto || !waiting) return;
    const timer = setTimeout(handleTap, autoDelayMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, waiting, autoDelayMs]);

  const speakerLabel = event.speaker?.name ?? (event.speaker?.nameKey ? t(event.speaker.nameKey) : undefined);

  if (!currentLine) return null;

  return (
    <div
      className="adv-box"
      role="button"
      tabIndex={0}
      onClick={handleTap}
      onKeyDown={e => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handleTap();
        }
      }}
    >
      {speakerLabel && <div className="adv-box-speaker">{speakerLabel}</div>}
      <TypewriterText
        key={`${event.id}-${lineIdx}`}
        ref={typerRef}
        lines={[currentLine]}
        onComplete={handleLineTyped}
        className="adv-box-text"
      />
      {waiting && (
        <span className="adv-box-indicator" aria-hidden="true">
          ▼
        </span>
      )}
    </div>
  );
}
