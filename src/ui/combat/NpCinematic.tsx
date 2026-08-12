import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";

export interface NpCinematicProps {
  servantName: string;
  npName: string;
  npRuby: string;
  npRank: string;
  classColor: string;
  onDone: () => void;
  skippable: boolean;
}

const AUTO_DONE_MS = 2600;

// TEXT-04 "보구 개방은 단독 연출 화면" — NVL 전체화면 테이크오버.
// frontend.md: NVL 전환 자체가 클라이맥스 신호이므로 여기선 배경을 거의 암전까지 낮추고
// 클래스 컬러 글로우를 키운 뒤 진명을 <ruby>로 드러낸다.
export default function NpCinematic({
  servantName,
  npName,
  npRuby,
  npRank,
  classColor,
  onDone,
  skippable,
}: NpCinematicProps) {
  const { t } = useTranslation("trpg");
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const firedRef = useRef(false);

  const fire = () => {
    if (firedRef.current) return;
    firedRef.current = true;
    doneRef.current();
  };

  useEffect(() => {
    const timer = setTimeout(fire, AUTO_DONE_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTap = () => {
    if (skippable) fire();
  };

  return (
    <motion.div
      className="np-cinematic-root"
      role="button"
      tabIndex={0}
      onClick={handleTap}
      onKeyDown={(e) => {
        if (skippable && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          handleTap();
        }
      }}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
    >
      <motion.div
        className="np-cinematic-glow"
        style={{ background: `radial-gradient(circle, ${classColor} 0%, transparent 70%)` }}
        initial={{ opacity: 0, scale: 0.6 }}
        animate={{ opacity: 0.85, scale: 1.4 }}
        transition={{ duration: 1.5, delay: 0.2, ease: "easeOut" }}
      />

      <motion.div
        className="np-cinematic-flash"
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 0.9, 0] }}
        transition={{ duration: 0.5, delay: 2.0, times: [0, 0.3, 1] }}
      />

      <div className="np-cinematic-body">
        <motion.p
          className="np-cinematic-servant"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.9 }}
        >
          {servantName}
        </motion.p>

        <motion.p
          className="np-cinematic-name"
          initial={{ opacity: 0, scale: 0.85 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, delay: 1.1 }}
        >
          <ruby>
            {npName}
            <rt>{npRuby}</rt>
          </ruby>
        </motion.p>

        <motion.p
          className="np-cinematic-rank"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.4, delay: 1.8 }}
        >
          {t("combat.cinematic.rank", { rank: npRank })}
        </motion.p>
      </div>

      {skippable && (
        <motion.p
          className="np-cinematic-skip-hint"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.6 }}
          transition={{ duration: 0.5, delay: 1.0 }}
        >
          {t("combat.cinematic.skipHint")}
        </motion.p>
      )}
    </motion.div>
  );
}
