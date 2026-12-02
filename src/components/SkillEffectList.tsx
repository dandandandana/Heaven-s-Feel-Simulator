import { useTranslation } from "react-i18next";
import type { CustomBattleEffect } from "../data/types";
import { formatCustomBattleEffect } from "../i18n/editorText";

export default function SkillEffectList({ effects }: { effects: CustomBattleEffect[] }) {
  const { t, i18n } = useTranslation("trpg");
  return (
    <ul aria-label={t("battleEffects")} className="mt-1 list-disc space-y-1 pl-4 text-left text-xs leading-relaxed text-sky-200 wrap-anywhere">
      {effects.map((effect, i) => <li key={i}>{formatCustomBattleEffect(effect, i18n.language)}</li>)}
    </ul>
  );
}
