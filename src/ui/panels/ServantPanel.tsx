import { useTranslation } from "react-i18next";
import type { Servant } from "../../data/types";
import { CLASS_COLORS } from "../../data/types";
import type { FactionState } from "../../core/factionTypes";
import { COMMAND_SEAL_COUNT } from "../../core/coreConfig";
import AffectionBar from "./AffectionBar";

interface ServantPanelProps {
  servant: Servant;
  faction: FactionState;
}

const STAT_KEYS = ["strength", "endurance", "agility", "mana", "luck", "np"] as const;

// PC 좌측 패널 / 모바일 드로어. 순수 프레젠테이션 — faction/servant는 상위(통합 태스크)가 주입한다.
export default function ServantPanel({ servant, faction }: ServantPanelProps) {
  const { t } = useTranslation("trpg");

  const npPct = Math.max(0, Math.min(100, faction.npGauge));
  const manaPct =
    faction.manaMax > 0 ? Math.max(0, Math.min(100, (faction.mana / faction.manaMax) * 100)) : 0;
  const classColor = CLASS_COLORS[servant.class];

  return (
    <div className="servant-panel">
      <div className="servant-panel-header">
        {servant.imageUrl && (
          <img src={servant.imageUrl} alt={servant.name} className="servant-panel-portrait" />
        )}
        <div className="servant-panel-title">
          <p className="servant-panel-name">{servant.name}</p>
          <span
            className="servant-panel-class-chip"
            style={{ color: classColor, borderColor: classColor }}
          >
            {servant.class}
          </span>
        </div>
      </div>

      <div className="servant-panel-stats">
        {STAT_KEYS.map((key) => (
          <div key={key} className="servant-panel-stat">
            <span className="servant-panel-stat-label">{t(`panels.servant.stat.${key}`)}</span>
            <span className="servant-panel-stat-value">{servant.stats[key]}</span>
          </div>
        ))}
      </div>

      <div className="servant-panel-gauge">
        <div className="servant-panel-gauge-label">
          <span>{t("panels.servant.npGauge")}</span>
          <span>{Math.round(npPct)}</span>
        </div>
        <div className="servant-panel-gauge-track">
          <div
            className={
              npPct >= 100
                ? "servant-panel-gauge-fill-np servant-panel-gauge-shimmer"
                : "servant-panel-gauge-fill-np"
            }
            style={{ width: `${npPct}%` }}
          />
        </div>
      </div>

      <div className="servant-panel-gauge">
        <div className="servant-panel-gauge-label">
          <span>{t("panels.servant.mana")}</span>
          <span>
            {faction.mana}/{faction.manaMax}
          </span>
        </div>
        <div className="servant-panel-gauge-track">
          <div className="servant-panel-gauge-fill-mana" style={{ width: `${manaPct}%` }} />
        </div>
      </div>

      <div className="servant-panel-seals">
        <span className="servant-panel-seals-label">{t("panels.servant.seals")}</span>
        <div className="servant-panel-seals-glyphs">
          {Array.from({ length: COMMAND_SEAL_COUNT }).map((_, i) => (
            <img
              key={i}
              src="/Command_Seal.webp"
              alt=""
              className={
                i < faction.commandSeals ? "servant-panel-seal servant-panel-seal-filled" : "servant-panel-seal servant-panel-seal-spent"
              }
            />
          ))}
        </div>
      </div>

      <AffectionBar affection={faction.affection} />

      {(faction.escapePenaltyDaysLeft > 0 || faction.nextCombatBuff !== 0) && (
        <div className="servant-panel-badges">
          {faction.escapePenaltyDaysLeft > 0 && (
            <span className="servant-panel-badge servant-panel-badge-penalty">
              {t("panels.servant.escapePenalty")} ({faction.escapePenaltyDaysLeft})
            </span>
          )}
          {faction.nextCombatBuff !== 0 && (
            <span className="servant-panel-badge servant-panel-badge-buff">
              {t("panels.servant.nextCombatBuff")}{" "}
              {faction.nextCombatBuff > 0 ? `+${faction.nextCombatBuff}` : faction.nextCombatBuff}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
