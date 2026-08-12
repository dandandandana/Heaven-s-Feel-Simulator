import { useState, useEffect, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { Servant } from "../data/types";
import { CLASS_COLORS } from "../data/types";
import { useServantResolver } from "../contexts/ServantDataContext";
import MagicCircle from "./MagicCircle";

interface Props {
  servant: Servant;
  isExtraInvasion?: boolean;
  onComplete: () => void;
  onSkip: () => void;
}

const STAGES = ["blackout", "circle", "silhouette", "card", "reveal", "info"] as const;
type GachaStage = (typeof STAGES)[number];

const SEEN_SUMMON_KEY = "hgw:seenSummon";
// 첫 2단계(blackout/circle)까지는 스테이지 인덱스가 이 값 미만이다.
const FORCED_STAGE_COUNT = 2;

export default function GachaAnimation({ servant: rawServant, isExtraInvasion, onComplete, onSkip }: Props) {
  const { t } = useTranslation();
  const resolve = useServantResolver();
  const servant = resolve(rawServant);
  const [stage, setStage] = useState<GachaStage>("blackout");
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  // 최초 1회만 앞 2단계를 강제 감상시킨다 (frontend.md §3 "1회차는 강제, 이후 탭으로 스킵").
  const [isFirstRun] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem(SEEN_SUMMON_KEY) !== "1",
  );

  useEffect(() => {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(SEEN_SUMMON_KEY, "1");
    }
  }, []);

  const stageIdx = STAGES.indexOf(stage);
  const canInteract = !isFirstRun || stageIdx >= FORCED_STAGE_COUNT;

  const clearTimers = useCallback(() => {
    timersRef.current.forEach(clearTimeout);
    timersRef.current = [];
  }, []);

  const advance = useCallback(() => {
    clearTimers();
    setStage((prev) => {
      const idx = STAGES.indexOf(prev);
      if (idx < STAGES.length - 1) return STAGES[idx + 1];
      onComplete();
      return prev;
    });
  }, [onComplete, clearTimers]);

  // Auto-progress timers
  useEffect(() => {
    timersRef.current = [
      setTimeout(() => setStage("circle"), 800),
      setTimeout(() => setStage("silhouette"), 2500),
      setTimeout(() => setStage("card"), 3700),
      setTimeout(() => setStage("reveal"), 5200),
      setTimeout(() => setStage("info"), 6700),
    ];
    return clearTimers;
  }, [clearTimers]);

  // Enter key to skip entirely
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Enter") onSkip();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onSkip]);

  const classColor = CLASS_COLORS[servant.class];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center cursor-pointer"
      onClick={canInteract ? advance : undefined}
    >
      {/* Blackout */}
      <motion.div
        className="absolute inset-0"
        style={{ background: "var(--color-bg)" }}
        initial={{ opacity: 0 }}
        animate={{ opacity: stage === "blackout" ? 1 : 0.85 }}
        transition={{ duration: 0.5 }}
      />

      {/* Skip — 최초 1회차는 앞 2단계 동안 숨김, 이후 항상 노출 */}
      {canInteract && (
        <button
          onClick={(e) => { e.stopPropagation(); onSkip(); }}
          className="absolute top-6 right-6 z-50 text-sm px-3 py-1 rounded cursor-pointer transition-colors"
          style={{ color: "var(--color-ink-dim)", borderWidth: 1, borderStyle: "solid", borderColor: "var(--color-line)" }}
        >
          {t("gacha.skip")}
        </button>
      )}

      {/* Extra invasion flash */}
      {isExtraInvasion && (stage === "circle" || stage === "silhouette" || stage === "card") && (
        <motion.div
          className="absolute inset-0 z-20 pointer-events-none"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 0.3, 0, 0.2, 0] }}
          transition={{ duration: 2, delay: 0.5 }}
          style={{ background: "radial-gradient(circle, rgba(147,51,234,0.4) 0%, rgba(255,74,74,0.2) 50%, transparent 80%)" }}
        />
      )}

      {/* Corruption text */}
      {isExtraInvasion && stage === "circle" && (
        <motion.p
          className="absolute top-1/4 z-30 text-sm font-bold tracking-[0.3em] uppercase pointer-events-none"
          style={{ color: "#9333ea", fontFamily: "var(--font-body)" }}
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0.5, 1, 0] }}
          transition={{ duration: 2.5, delay: 0.3 }}
        >
          {t("gacha.grailError")}
        </motion.p>
      )}

      {/* Magic circle */}
      <AnimatePresence>
        {(stage === "circle" || stage === "silhouette" || stage === "card") && (
          <MagicCircle corrupted={isExtraInvasion} />
        )}
      </AnimatePresence>

      {/* Silhouette — 역광 실루엣, 디테일 미노출 (frontend.md §3 ③) */}
      <AnimatePresence>
        {stage === "silhouette" && (
          <motion.div
            className="relative z-10 flex items-center justify-center"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="relative w-56 h-72 md:w-64 md:h-80 flex items-center justify-center">
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  filter: "blur(28px)",
                  background: isExtraInvasion
                    ? "radial-gradient(circle, rgba(147,51,234,0.55) 0%, transparent 70%)"
                    : "radial-gradient(circle, rgba(201,169,97,0.55) 0%, transparent 70%)",
                }}
              />
              {servant.imageUrl && (
                <img
                  src={servant.imageUrl}
                  alt=""
                  className="relative h-full object-contain"
                  style={{ filter: "brightness(0)", opacity: 0.94 }}
                />
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Card */}
      <AnimatePresence>
        {(stage === "card" || stage === "reveal" || stage === "info") && (
          <motion.div
            className="relative z-10"
            initial={{ y: 300, opacity: 0, scale: 0.5 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={{ type: "spring", damping: 15, stiffness: 100 }}
          >
            <div className="card-flip w-[280px] h-[400px] md:w-[320px] md:h-[460px]">
              <div className={`card-flip-inner ${stage !== "card" ? "flipped" : ""}`}>
                {/* Card back */}
                <div
                  className="card-front flex items-center justify-center"
                  style={{
                    background: `linear-gradient(135deg, var(--color-surface), var(--color-bg))`,
                    border: `2px solid ${classColor}`,
                    boxShadow: `0 0 30px ${classColor}40`,
                  }}
                >
                  <div className="text-center">
                    <img src="/7999.png" alt="Holy Grail" className="w-24 h-24 mx-auto mb-4 animate-pulse-glow object-contain" />
                    <div className="text-sm tracking-[0.3em] uppercase" style={{ color: classColor, fontFamily: "var(--font-body)" }}>
                      {t("gacha.servant")}
                    </div>
                  </div>
                </div>

                {/* Card front */}
                <div
                  className="card-back flex flex-col items-center justify-center p-6 overflow-hidden"
                  style={{
                    background: `linear-gradient(180deg, ${classColor}22, var(--color-bg) 60%)`,
                    border: `2px solid ${classColor}`,
                    boxShadow: `0 0 40px ${classColor}40`,
                  }}
                >
                  {/* Class */}
                  <div
                    className="w-full text-center py-2 mb-3 text-xs tracking-[0.2em] uppercase font-bold"
                    style={{ color: classColor, borderBottom: `1px solid ${classColor}44` }}
                  >
                    {servant.class}
                  </div>

                  {/* Face image */}
                  {servant.imageUrl && (
                    <div className="w-20 h-20 rounded-full overflow-hidden mb-3 border-2" style={{ borderColor: classColor }}>
                      <img src={servant.imageUrl} alt={servant.name} className="w-full h-full object-cover" />
                    </div>
                  )}

                  {/* Name */}
                  <AnimatePresence>
                    {(stage === "reveal" || stage === "info") && (
                      <motion.div
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="text-center"
                      >
                        <h2 className="text-2xl font-bold text-white mb-1">
                          {servant.name}
                        </h2>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Noble Phantasm with ruby */}
                  <AnimatePresence>
                    {stage === "info" && (
                      <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.3 }}
                        className="mt-4 text-center"
                      >
                        <p className="text-xs text-gray-500 mb-1">{t("gacha.noblePhantasm")}</p>
                        <ruby className="text-sm text-gold font-bold">
                          {servant.noblePhantasm.name}
                          <rp>(</rp><rt className="text-[10px] text-gray-400">{servant.noblePhantasm.ruby}</rt><rp>)</rp>
                        </ruby>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Continue prompt */}
      {stage === "info" && (
        <motion.p
          className="absolute bottom-12 text-gray-500 text-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: [0, 1, 0] }}
          transition={{ duration: 2, repeat: Infinity }}
        >
          {t("gacha.clickToDashboard")}
        </motion.p>
      )}
    </div>
  );
}
