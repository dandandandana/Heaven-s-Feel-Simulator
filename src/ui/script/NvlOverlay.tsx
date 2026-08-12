import { useState, useRef, useCallback, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import TypewriterText, { type TypewriterTextHandle } from "./TypewriterText";
import type { ScriptEvent } from "../../text/scriptTypes";

interface NvlOverlayProps {
  event: ScriptEvent;
  onEventComplete: () => void;
  auto?: boolean;
  autoDelayMs?: number;
}

// 전체화면 NVL 테이크오버 — 인트로/보구 연출/엔딩용.
// 라인은 문단 형태로 쌓이며(paragraph-style accumulate) 탭으로 진행.
export default function NvlOverlay({ event, onEventComplete, auto = false, autoDelayMs = 1200 }: NvlOverlayProps) {
  const { t } = useTranslation("trpg");
  const typerRef = useRef<TypewriterTextHandle>(null);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    setWaiting(false);
  }, [event.id]);

  const handleAllTyped = useCallback(() => setWaiting(true), []);

  const handleTap = useCallback(() => {
    if (waiting) {
      onEventComplete();
      return;
    }
    typerRef.current?.skip();
  }, [waiting, onEventComplete]);

  useEffect(() => {
    if (!auto || !waiting) return;
    const timer = setTimeout(handleTap, autoDelayMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, waiting, autoDelayMs]);

  const speakerLabel = event.speaker?.name ?? (event.speaker?.nameKey ? t(event.speaker.nameKey) : undefined);

  return (
    <AnimatePresence>
      <motion.div
        key={event.id}
        className="nvl-overlay"
        role="button"
        tabIndex={0}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.3 }}
        onClick={handleTap}
        onKeyDown={e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            handleTap();
          }
        }}
      >
        <div className="nvl-overlay-inner">
          {speakerLabel && <div className="nvl-overlay-speaker">{speakerLabel}</div>}
          <TypewriterText ref={typerRef} lines={event.lines} onComplete={handleAllTyped} className="nvl-overlay-text" />
          {waiting && (
            <span className="nvl-overlay-indicator" aria-hidden="true">
              ▼
            </span>
          )}
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
