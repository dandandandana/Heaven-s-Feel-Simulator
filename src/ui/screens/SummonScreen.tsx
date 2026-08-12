import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { APP_VERSION } from "../../data/types";
import MagicCircle from "../../components/MagicCircle";

interface Props {
  onStart: (fateSetting: number) => void;
  onCatalyst: (fateSetting: number) => void;
  onContinue?: () => void;
}

const FATE_MIN = 0;
const FATE_MAX = 5;
const FATE_DEFAULT = 3;
const SAVE_KEY = "hgw:save:v1";

// 새 시작 화면 — frontend.md §1/§4, 플랜 §7 SummonScreen 스펙.
// 새 토큰(근흑 bg, 얇은 금선, 세리프)만 사용한다. 구 StartScreen을 대체한다.
export default function SummonScreen({ onStart, onCatalyst, onContinue }: Props) {
  const { t } = useTranslation("common");
  const [fate, setFate] = useState(FATE_DEFAULT);
  const [hasSave, setHasSave] = useState(false);
  const [showContinueToast, setShowContinueToast] = useState(false);

  useEffect(() => {
    setHasSave(typeof window !== "undefined" && window.localStorage.getItem(SAVE_KEY) !== null);
  }, []);

  useEffect(() => {
    if (!showContinueToast) return;
    const timer = setTimeout(() => setShowContinueToast(false), 2200);
    return () => clearTimeout(timer);
  }, [showContinueToast]);

  const handleContinue = () => {
    if (onContinue) {
      onContinue();
    } else {
      setShowContinueToast(true);
    }
  };

  return (
    <div className="portrait-stage-root relative min-h-dvh w-full flex items-center justify-center overflow-hidden px-4 py-10">
      {/* 배경 마법진 — 아주 옅게 */}
      <div className="absolute inset-0 pointer-events-none" style={{ opacity: 0.06 }}>
        <MagicCircle />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8 }}
        className="relative z-10 w-full max-w-[480px] flex flex-col items-center gap-10"
      >
        {/* Title */}
        <div className="text-center">
          <p
            className="text-xs tracking-[0.35em] uppercase mb-3"
            style={{ color: "var(--color-gold-dim)" }}
          >
            {t("summon.overline")}
          </p>
          <h1
            className="text-4xl md:text-5xl font-black tracking-wide"
            style={{ fontFamily: "var(--font-body)", color: "var(--color-ink)" }}
          >
            {t("summon.title")}
          </h1>
          <div
            className="mt-6 mx-auto w-16 h-px"
            style={{ background: "var(--color-gold-dim)" }}
          />
        </div>

        {/* Actions */}
        <div className="w-full flex flex-col gap-4">
          <motion.button
            type="button"
            whileHover={{ scale: 1.015, boxShadow: "0 0 32px rgba(201, 169, 97, 0.18)" }}
            whileTap={{ scale: 0.985 }}
            onClick={() => onStart(fate)}
            className="w-full text-left rounded-lg px-6 py-5 cursor-pointer transition-colors"
            style={{
              border: "1px solid var(--color-gold-dim)",
              background: "rgba(201, 169, 97, 0.04)",
            }}
          >
            <div
              className="text-lg font-bold mb-1"
              style={{ color: "var(--color-gold)", fontFamily: "var(--font-body)" }}
            >
              {t("summon.noCatalystTitle")}
            </div>
            <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink-dim)" }}>
              {t("summon.noCatalystDesc")}
            </p>
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.015, boxShadow: "0 0 24px rgba(232, 228, 220, 0.08)" }}
            whileTap={{ scale: 0.985 }}
            onClick={() => onCatalyst(fate)}
            className="w-full text-left rounded-lg px-6 py-5 cursor-pointer transition-colors"
            style={{
              border: "1px solid var(--color-line)",
              background: "rgba(232, 228, 220, 0.015)",
            }}
          >
            <div
              className="text-lg font-bold mb-1"
              style={{ color: "var(--color-ink)", fontFamily: "var(--font-body)" }}
            >
              {t("summon.catalystTitle")}
            </div>
            <p className="text-sm leading-relaxed" style={{ color: "var(--color-ink-dim)" }}>
              {t("summon.catalystDesc")}
            </p>
          </motion.button>
        </div>

        {/* 운명점 stepper */}
        <div className="w-full">
          <div className="flex items-center justify-between mb-1.5">
            <span
              className="text-xs tracking-[0.2em] uppercase"
              style={{ color: "var(--color-gold)" }}
            >
              {t("summon.fateLabel")}
            </span>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setFate((v) => Math.max(FATE_MIN, v - 1))}
                disabled={fate <= FATE_MIN}
                aria-label="decrease fate setting"
                className="w-6 h-6 flex items-center justify-center rounded-full text-sm leading-none cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                style={{ border: "1px solid var(--color-line)", color: "var(--color-ink)" }}
              >
                −
              </button>
              <span
                className="w-4 text-center text-sm tabular-nums"
                style={{ color: "var(--color-ink)" }}
              >
                {fate}
              </span>
              <button
                type="button"
                onClick={() => setFate((v) => Math.min(FATE_MAX, v + 1))}
                disabled={fate >= FATE_MAX}
                aria-label="increase fate setting"
                className="w-6 h-6 flex items-center justify-center rounded-full text-sm leading-none cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                style={{ border: "1px solid var(--color-line)", color: "var(--color-ink)" }}
              >
                +
              </button>
            </div>
          </div>
          <p className="text-[11px] leading-relaxed" style={{ color: "var(--color-ink-dim)" }}>
            {t("summon.fateCaption")}
          </p>
        </div>

        {/* 이어하기 — 세이브 존재 시에만 표시 (플러밍만, 실제 로드는 후속 통합 과제) */}
        {hasSave && (
          <div className="w-full flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={handleContinue}
              className="text-sm tracking-[0.1em] cursor-pointer px-4 py-2 rounded"
              style={{ color: "var(--color-ink-dim)", border: "1px solid var(--color-line)" }}
            >
              {t("summon.continue")}
            </button>
            {showContinueToast && (
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-[11px]"
                style={{ color: "var(--color-gold-dim)" }}
              >
                {t("summon.continueComingSoon")}
              </motion.span>
            )}
          </div>
        )}
      </motion.div>

      {/* Copyright + version — LanguageSwitcher는 App.tsx에서 전역 렌더 */}
      <div
        className="absolute bottom-3 left-0 right-0 text-center text-[11px] px-4 z-10"
        style={{ color: "var(--color-line)" }}
      >
        This is a non-profit fan project. All rights to 'Fate' series and related assets belong to TYPE-MOON / FGO PROJECT.
      </div>
      <div
        className="absolute bottom-2 right-4 text-[10px] z-10"
        style={{ color: "var(--color-ink-dim)" }}
      >
        {APP_VERSION}
      </div>
    </div>
  );
}
