import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { ScriptEvent } from "../../text/scriptTypes";

interface BacklogOverlayProps {
  open: boolean;
  onClose: () => void;
  events: ScriptEvent[];
}

// 재생된 대사 히스토리를 스크롤 가능한 목록으로 보여준다.
// 롱프레스/↑ 로 ScriptRunner가 연다.
export default function BacklogOverlay({ open, onClose, events }: BacklogOverlayProps) {
  const { t } = useTranslation("trpg");

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="backlog-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={t("stage.backlogTitle")}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
        >
          <motion.div
            className="backlog-overlay-panel"
            initial={{ y: "20%" }}
            animate={{ y: 0 }}
            exit={{ y: "20%" }}
            transition={{ type: "spring", damping: 32, stiffness: 320 }}
            onClick={e => e.stopPropagation()}
          >
            <div className="backlog-overlay-header">
              <span>{t("stage.backlogTitle")}</span>
              <button type="button" onClick={onClose} aria-label={t("stage.backlogClose")}>
                ✕
              </button>
            </div>
            {events.map(event => (
              <div key={event.id} className="backlog-overlay-entry">
                {event.speaker?.name && <div className="backlog-overlay-speaker">{event.speaker.name}</div>}
                {event.lines.map((line, i) => (
                  <p key={i} className={`script-text-${line.effect}`}>
                    {line.text}
                  </p>
                ))}
              </div>
            ))}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
