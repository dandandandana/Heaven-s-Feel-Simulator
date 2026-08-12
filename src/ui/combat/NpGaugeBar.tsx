import { useTranslation } from "react-i18next";

export interface NpGaugeBarProps {
  gauge: number;
  masked: boolean;
}

// MANA-01 NP 게이지. masked=true(§7.6 "상대 NP는 ???")면 수치 대신 사선 스트라이프만 보인다.
export default function NpGaugeBar({ gauge, masked }: NpGaugeBarProps) {
  const { t } = useTranslation("trpg");
  const pct = Math.max(0, Math.min(100, gauge));

  return (
    <div className="combat-np-gauge">
      <div className="combat-np-gauge-label">
        <span>{t("combat.npGauge.label")}</span>
        <span>{masked ? t("combat.npGauge.masked") : Math.round(pct)}</span>
      </div>
      <div className="combat-np-gauge-track">
        {masked ? (
          <div className="combat-np-gauge-masked" aria-hidden="true" />
        ) : (
          <div
            className={pct >= 100 ? "combat-np-gauge-fill combat-np-gauge-shimmer" : "combat-np-gauge-fill"}
            style={{ width: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}
