import { useState, useMemo } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { Servant, ServantClass } from "../data/types";
import { CLASS_COLORS, BASIC_CLASSES } from "../data/types";
import { matchesChineseServantAlias } from "../data/zhServants";
import { isCustomServant } from "../data/customServants";
import { classLabel } from "../i18n/display";
import { uiText } from "../i18n/uiText";
import { useServantData } from "../contexts/ServantDataContext";
import { useOriginalServantResolver } from "../contexts/originalServant";

const EXTRA_CLASSES: ServantClass[] = ["Ruler", "Avenger", "MoonCancer", "AlterEgo", "Foreigner", "Pretender", "Shielder"];
const ALL_CLASSES = [...BASIC_CLASSES, ...EXTRA_CLASSES];

interface Props {
  onSelect: (servant: Servant) => void;
  onClose: () => void;
}

export default function CatalystModal({ onSelect, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const { servants, jaOnlyServants } = useServantData();
  const original = useOriginalServantResolver();
  const [query, setQuery] = useState("");
  const [classFilter, setClassFilter] = useState<ServantClass | null>(null);
  const isChinese = i18n.language === "zh-CN";

  // Merge current language servants + JA-only servants for catalyst summon
  const allServants = useMemo(() => [...servants, ...jaOnlyServants], [servants, jaOnlyServants]);

  const filtered = useMemo(() => {
    const needle = query.toLowerCase();
    return allServants.filter((s) => {
      if (classFilter && s.class !== classFilter) return false;
      return !needle || s.name.toLowerCase().includes(needle) || (isChinese && matchesChineseServantAlias(s.id, needle));
    });
  }, [allServants, query, classFilter, isChinese]);

  const availableClasses = useMemo(() => {
    return ALL_CLASSES.filter((cls) => allServants.some((s) => s.class === cls));
  }, [allServants]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 max-sm:px-2"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-black/80" />
      <motion.div
        role="dialog"
        aria-label={t("catalyst.title")}
        initial={{ scale: 0.9, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.9, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === "Escape" && !e.nativeEvent.isComposing) onClose(); }}
        className="relative z-10 w-full max-w-lg max-h-[80dvh] flex flex-col rounded-xl overflow-hidden"
        style={{ background: "#0d0d24", border: "1px solid #ffd70044" }}
      >
        {/* Header */}
        <div className="p-4 max-sm:p-2 border-b border-white/10">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-lg font-bold text-gold" style={{ fontFamily: "var(--font-serif)" }}>
              {t("catalyst.title")}
            </h2>
            <button
              onClick={onClose}
              aria-label={uiText("close", "Close")}
              className="text-gray-500 hover:text-gray-300 text-xl cursor-pointer max-sm:min-h-11 max-sm:min-w-11"
            >
              ✕
            </button>
          </div>

          {/* Search */}
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label={t("catalyst.searchPlaceholder")}
            placeholder={t("catalyst.searchPlaceholder")}
            className="w-full px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-sm text-white placeholder-gray-600 outline-none focus:border-gold/50 max-sm:min-h-11 max-sm:px-2 max-sm:text-base"
            autoFocus
          />

          {/* Class filter */}
          <div className="flex flex-wrap gap-1.5 mt-3">
            <button
              onClick={() => setClassFilter(null)}
              aria-pressed={classFilter === null}
              className={`px-2 py-1 max-sm:min-h-7 max-sm:px-1.5 text-[11px] rounded border cursor-pointer transition-colors ${
                classFilter === null
                  ? "border-gold text-gold bg-gold/10"
                  : "border-white/10 text-gray-500 hover:text-gray-300"
              }`}
            >
              {t("catalyst.all")}
            </button>
            {availableClasses.map((cls) => (
              <button
                key={cls}
                onClick={() => setClassFilter(classFilter === cls ? null : cls)}
                aria-pressed={classFilter === cls}
                className="px-2 py-1 max-sm:min-h-7 max-sm:px-1.5 text-[11px] rounded border cursor-pointer transition-colors"
                style={{
                  borderColor: classFilter === cls ? CLASS_COLORS[cls] : "rgba(255,255,255,0.1)",
                  color: classFilter === cls ? CLASS_COLORS[cls] : "#6b7280",
                  background: classFilter === cls ? `${CLASS_COLORS[cls]}15` : "transparent",
                }}
              >
                {classLabel(cls)}
              </button>
            ))}
          </div>
        </div>

        {/* Results */}
        <div className="flex-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <p className="text-center text-gray-600 text-sm py-8">{t("catalyst.noResults")}</p>
          ) : (
            filtered.map((servant) => (
              <button
                key={servant.id}
                onClick={() => onSelect(original(servant))}
                className="w-full flex items-center gap-3 p-2.5 max-sm:min-h-11 max-sm:px-1 rounded-lg hover:bg-white/5 cursor-pointer transition-colors text-left"
              >
                <div
                  className="w-10 h-10 rounded-full overflow-hidden shrink-0 border"
                  style={{ borderColor: CLASS_COLORS[servant.class] }}
                >
                  {servant.imageUrl ? (
                    <img src={servant.imageUrl} alt={servant.name} className="w-full h-full object-cover" />
                  ) : (
                    <div
                      className="w-full h-full flex items-center justify-center text-sm"
                      style={{ background: `${CLASS_COLORS[servant.class]}20` }}
                    >
                      ⚔
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="servant-name text-sm text-white max-sm:wrap-anywhere sm:truncate">{servant.name}</div>
                  <div
                    className="text-[10px] uppercase tracking-wider font-bold"
                    style={{ color: CLASS_COLORS[servant.class] }}
                  >
                    {classLabel(servant.class)}{isCustomServant(servant.id) && ` · ${t("start.custom")}`}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </motion.div>
    </motion.div>
  );
}
