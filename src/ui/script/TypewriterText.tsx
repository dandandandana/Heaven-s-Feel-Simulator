import { useState, useEffect, useRef, useCallback, useImperativeHandle, forwardRef } from "react";
import type { NarrativeLine } from "../../text/narrativeTypes";

// TypewriterLog.tsx(src/components/simulation)의 char-timer 코어를 이식.
// 차이점: 스크롤 컨테이너 없음, 단일/다중 라인 겸용, ref로 skip() 노출.
const SPEED_MAP = { fast: 8, normal: 25, slow: 60 } as const;

export interface TypewriterTextHandle {
  /** 딜레이 중이면 즉시 타이핑 시작, 타이핑 중이면 현재 라인 즉시 완성 후 다음 라인으로. */
  skip: () => void;
}

interface TypewriterTextProps {
  lines: NarrativeLine[];
  /** 라인 하나가 완성될 때마다 (index 포함) */
  onLineComplete?: (index: number) => void;
  /** 전체 라인이 다 끝났을 때 */
  onComplete?: () => void;
  className?: string;
}

const TypewriterText = forwardRef<TypewriterTextHandle, TypewriterTextProps>(function TypewriterText(
  { lines, onLineComplete, onComplete, className },
  ref,
) {
  const [lineIdx, setLineIdx] = useState(0);
  const [charIdx, setCharIdx] = useState(0);
  const [phase, setPhase] = useState<"delay" | "typing">("delay");
  const [finishedLines, setFinishedLines] = useState<string[]>([]);

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const onLineCompleteRef = useRef(onLineComplete);
  onLineCompleteRef.current = onLineComplete;

  const currentLine = lineIdx < lines.length ? lines[lineIdx] : null;

  // lines identity가 바뀌면(새 이벤트/새 라인 슬라이스) 처음부터 다시 재생
  useEffect(() => {
    setLineIdx(0);
    setCharIdx(0);
    setPhase("delay");
    setFinishedLines([]);
  }, [lines]);

  const advanceLine = useCallback(() => {
    setFinishedLines(prev => (currentLine ? [...prev, currentLine.text] : prev));
    if (currentLine) onLineCompleteRef.current?.(lineIdx);
    setCharIdx(0);
    setPhase("delay");
    setLineIdx(prev => prev + 1);
  }, [currentLine, lineIdx]);

  const skip = useCallback(() => {
    if (!currentLine) return;
    if (phase === "delay") {
      setPhase("typing");
      return;
    }
    advanceLine();
  }, [currentLine, phase, advanceLine]);

  useImperativeHandle(ref, () => ({ skip }), [skip]);

  // 딜레이 → 타이핑 전환
  useEffect(() => {
    if (phase !== "delay" || !currentLine) return;
    const timer = setTimeout(() => setPhase("typing"), currentLine.delay);
    return () => clearTimeout(timer);
  }, [phase, currentLine, lineIdx]);

  // 한 글자씩 출력
  useEffect(() => {
    if (phase !== "typing" || !currentLine) return;
    if (charIdx >= currentLine.text.length) {
      advanceLine();
      return;
    }
    const speed = SPEED_MAP[currentLine.speed];
    const timer = setTimeout(() => setCharIdx(prev => prev + 1), speed);
    return () => clearTimeout(timer);
  }, [phase, currentLine, charIdx, lineIdx, advanceLine]);

  // 전체 완료 감지 (빈 배열이면 즉시)
  useEffect(() => {
    if (lines.length === 0) {
      onCompleteRef.current?.();
      return;
    }
    if (lineIdx >= lines.length) {
      onCompleteRef.current?.();
    }
  }, [lineIdx, lines.length]);

  const displayedText = currentLine ? currentLine.text.slice(0, charIdx) : "";

  return (
    <div className={className}>
      {finishedLines.map((text, i) => {
        const line = lines[i];
        return (
          <p key={i} className={`script-text-${line?.effect ?? "normal"}`}>
            {text}
          </p>
        );
      })}
      {currentLine && phase === "typing" && (
        <p className={`script-text-${currentLine.effect}`}>
          {displayedText}
          <span className="animate-pulse opacity-70">|</span>
        </p>
      )}
    </div>
  );
});

export default TypewriterText;
