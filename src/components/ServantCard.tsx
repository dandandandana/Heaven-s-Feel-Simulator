import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { Servant } from "../data/types";
import { CLASS_COLORS } from "../data/types";
import { classLabel } from "../i18n/display";
import { useServantResolver } from "../contexts/ServantDataContext";

interface Props {
  servant: Servant;
  isPlayer?: boolean;
  index?: number;
}

const STAT_KEYS = ["strength", "endurance", "agility", "mana", "luck", "np"] as const;

export default function ServantCard({ servant: rawServant, isPlayer, index = 0 }: Props) {
  const { t } = useTranslation();
  const resolve = useServantResolver();
  const servant = resolve(rawServant);
  const [expanded, setExpanded] = useState(false);
  const classColor = CLASS_COLORS[servant.class];

  return (
    <motion.div
      initial={{ opacity: 0, y: 30 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08 }}
      className="w-full max-w-xl 2xl:max-w-2xl mx-auto"
    >
      {/* Main card */}
      <motion.div
        whileHover={{ y: -3 }}
        onClick={() => setExpanded(!expanded)}
        className="cursor-pointer rounded-xl p-5 2xl:p-6 relative overflow-hidden"
        style={{
          background: `linear-gradient(180deg, ${classColor}15, #0a0a1a 70%)`,
          border: `1px solid ${isPlayer ? "#ffd700" : classColor + "44"}`,
          boxShadow: isPlayer ? "0 0 20px rgba(255,215,0,0.15)" : undefined,
        }}
      >
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 2xl:gap-5">
          {/* Face image */}
          <div
            className="w-16 h-16 2xl:w-20 2xl:h-20 rounded-full overflow-hidden shrink-0 border-2"
            style={{ borderColor: isPlayer ? "#ffd700" : classColor }}
          >
            {servant.imageUrl ? (
              <img src={servant.imageUrl} alt={servant.name} className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-2xl" style={{ background: `${classColor}20` }}>⚔</div>
            )}
          </div>

          {/* Info */}
          <div className="flex-1 min-w-0 max-sm:basis-[calc(100%-5rem)]">
            <div className="text-[0.65rem] 2xl:text-xs tracking-[0.15em] uppercase font-bold mb-1" style={{ color: classColor }}>
              {classLabel(servant.class)}
            </div>
            <h3 className="servant-name text-base 2xl:text-lg font-bold text-white max-sm:wrap-anywhere sm:truncate">{servant.name}</h3>
            {/* NP with ruby */}
            <div className="mt-1">
              <ruby className="text-xs 2xl:text-sm text-gray-400 max-sm:max-w-full max-sm:wrap-anywhere">
                {servant.noblePhantasm.name}
                <rp>(</rp><rt className="text-gray-500">{servant.noblePhantasm.ruby}</rt><rp>)</rp>
              </ruby>
            </div>
          </div>

          {/* Stats summary */}
          <div className="shrink-0 grid grid-cols-2 max-sm:w-full max-sm:grid-cols-3 gap-x-3 2xl:gap-x-4 gap-y-0.5 text-[0.7rem] 2xl:text-xs">
            {STAT_KEYS.map((key) => (
              <div key={key} className="flex">
                <span className="text-gray-600" style={{ width: "2.2em" }}>{t(`card.stats.${key}`)}</span>
                <span className="text-gray-300 font-mono" style={{ width: "2.5em" }}>{servant.stats[key]}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Expand indicator */}
        <div className="text-center mt-2">
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={`${servant.name} ${t(expanded ? "card.collapse" : "card.expand")}`}
            className="text-gray-600 text-[0.65rem] max-sm:min-h-8 px-3 cursor-pointer"
          >
            {expanded ? t("card.collapse") : t("card.expand")}
          </button>
        </div>
      </motion.div>

      {/* Expanded detail */}
      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3 }}
            className="overflow-hidden"
          >
            <div
              className="rounded-b-xl p-5 2xl:p-6 -mt-1 space-y-4"
              style={{
                background: `linear-gradient(180deg, #0a0a1a, ${classColor}08)`,
                border: `1px solid ${classColor}22`,
                borderTop: "none",
              }}
            >
              {/* Noble Phantasm */}
              <div className="p-3 rounded-lg" style={{ background: `${classColor}10`, border: `1px solid ${classColor}20` }}>
                <div className="text-[0.65rem] text-gray-500 uppercase tracking-wider mb-1">{t("card.noblePhantasm")} — {servant.noblePhantasm.rank} / {servant.noblePhantasm.type}</div>
                <ruby className="text-sm 2xl:text-base font-bold text-white">
                  {servant.noblePhantasm.name}
                  <rp>(</rp><rt className="text-gray-400">{servant.noblePhantasm.ruby}</rt><rp>)</rp>
                </ruby>
                <p className="text-xs 2xl:text-sm text-gray-500 mt-1 leading-relaxed">{servant.noblePhantasm.detail}</p>
              </div>

              {/* Class Skills */}
              <div>
                <div className="text-[0.65rem] text-gray-500 uppercase tracking-wider mb-2">{t("card.classSkills")}</div>
                <div className="flex flex-wrap gap-2">
                  {servant.classSkills.map((s, i) => (
                    <span key={i} className="max-w-full wrap-anywhere text-xs 2xl:text-sm px-2 py-1 rounded bg-white/5 border border-white/10 text-gray-300">
                      {s.name}
                      {s.detail && <span className="block mt-1 text-gray-400 whitespace-pre-line">{s.detail}</span>}
                    </span>
                  ))}
                </div>
              </div>

              {/* Personal Skills */}
              <div>
                <div className="text-[0.65rem] text-gray-500 uppercase tracking-wider mb-2">{t("card.personalSkills")}</div>
                <div className="flex flex-wrap gap-2">
                  {servant.personalSkills.map((s, i) => (
                    <span key={i} className="max-w-full wrap-anywhere text-xs 2xl:text-sm px-2 py-1 rounded bg-white/5 border border-white/10 text-gray-300">
                      {s.name}
                      {s.detail && <span className="block mt-1 text-gray-400 whitespace-pre-line">{s.detail}</span>}
                    </span>
                  ))}
                </div>
              </div>

              {/* Profile */}
              {servant.profile && (
                <div>
                  <div className="text-[0.65rem] text-gray-500 uppercase tracking-wider mb-2">{t("card.profile")}</div>
                  <p className="text-xs 2xl:text-sm text-gray-400 leading-relaxed whitespace-pre-line wrap-anywhere">{servant.profile}</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
