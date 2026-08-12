import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { affectionTier } from "../../core/systems/combatMath";
import type { AffectionTier } from "../../core/systems/combatMath";

// T10b: 구 src/components/trpg/AffectionBar.tsx 이주판.
// 티어 판정을 engine/affection.ts 대신 core/systems/combatMath 의 단일 소스로 옮기고,
// 라벨은 하드코딩 3개국어 표 대신 i18n(`trpg:affection.<tier>`)에서 뽑는다.

interface Props {
  affection: number;
  compact?: boolean;
}

const TIER_COLORS: Record<AffectionTier, string> = {
  hostile: "#8b1a1a",
  wary: "#a8703a",
  neutral: "#9a958c",
  trusting: "#6fa8c9",
  intimate: "#c9a961",
  devoted: "#e8c96a",
};

export default function AffectionBar({ affection, compact = false }: Props) {
  const { t } = useTranslation("trpg");
  const tier = affectionTier(affection);
  const color = TIER_COLORS[tier];
  const label = t(`affection.${tier}`);

  if (compact) {
    return (
      <div className="flex items-center gap-1.5">
        <div
          className="h-1.5 rounded-full overflow-hidden"
          style={{ width: "48px", background: "rgba(255,255,255,0.08)" }}
        >
          <motion.div
            className="h-full rounded-full"
            style={{ background: color }}
            initial={false}
            animate={{ width: `${affection}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          />
        </div>
        <span className="text-[9px] font-medium" style={{ color }}>
          {label}
        </span>
      </div>
    );
  }

  return (
    <div className="w-full">
      <div className="flex items-center justify-between mb-1">
        <span className="text-[13px]" style={{ color: "var(--color-ink-dim)" }}>
          {t("affectionNotification.label")}
        </span>
        <span className="text-[13px] font-bold" style={{ color }}>
          {label} ({affection})
        </span>
      </div>
      <div
        className="h-2 rounded-full overflow-hidden"
        style={{ background: "rgba(255,255,255,0.08)" }}
      >
        <motion.div
          className="h-full rounded-full"
          style={{ background: color }}
          initial={false}
          animate={{ width: `${affection}%` }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        />
      </div>
    </div>
  );
}
