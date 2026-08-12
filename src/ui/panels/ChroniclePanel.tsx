import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

export interface ChroniclePanelEntry {
  id: string;
  day: number;
  /** 상위가 이미 지역화한 표시용 문구("낮"/"밤" 등) — 이 컴포넌트는 그대로 찍는다. */
  segment: string;
  text: string;
  kind: "normal" | "combat" | "system";
}

interface ChroniclePanelProps {
  entries: ChroniclePanelEntry[];
}

const KIND_BORDER_CLASS: Record<ChroniclePanelEntry["kind"], string> = {
  normal: "chronicle-entry-border-ink",
  combat: "chronicle-entry-border-crimson",
  system: "chronicle-entry-border-gold-dim",
};

const SCROLL_BOTTOM_THRESHOLD = 24;

// PC 우측 패널 / 모바일 드로어. 순수 프레젠테이션 — entries는 상위가 LogEntry+i18n으로
// 이미 지역화한 문자열을 넘겨준다 (fixParticles 등도 상위 책임).
export default function ChroniclePanel({ entries }: ChroniclePanelProps) {
  const { t } = useTranslation("trpg");
  const scrollRef = useRef<HTMLDivElement>(null);
  const pinnedToBottomRef = useRef(true);
  const [showJump, setShowJump] = useState(false);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (pinnedToBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowJump(false);
    } else {
      setShowJump(true);
    }
  }, [entries]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distanceFromBottom < SCROLL_BOTTOM_THRESHOLD;
    pinnedToBottomRef.current = atBottom;
    if (atBottom) setShowJump(false);
  };

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    pinnedToBottomRef.current = true;
    setShowJump(false);
  };

  let prevDivider = "";

  return (
    <div className="chronicle-panel">
      <div className="chronicle-panel-scroll" ref={scrollRef} onScroll={handleScroll}>
        {entries.length === 0 && <p className="chronicle-panel-empty">{t("panels.chronicle.empty")}</p>}

        {entries.map((entry) => {
          const dividerKey = `${entry.day}::${entry.segment}`;
          const showDivider = dividerKey !== prevDivider;
          prevDivider = dividerKey;

          return (
            <div key={entry.id} className="chronicle-entry-group">
              {showDivider && (
                <p className="chronicle-day-divider">
                  {t("panels.chronicle.dayHeader", { day: entry.day, segment: entry.segment })}
                </p>
              )}
              <p
                className={`chronicle-entry ${KIND_BORDER_CLASS[entry.kind]}${
                  entry.kind === "system" ? " chronicle-entry-mono" : ""
                }`}
              >
                {entry.text}
              </p>
            </div>
          );
        })}
      </div>

      {showJump && (
        <button type="button" className="chronicle-jump-chip" onClick={jumpToLatest}>
          {t("panels.chronicle.jumpToLatest")}
        </button>
      )}
    </div>
  );
}
