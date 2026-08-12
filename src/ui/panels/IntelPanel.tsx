import { useTranslation } from "react-i18next";
import type { Servant } from "../../data/types";
import { CLASS_COLORS } from "../../data/types";
import type { ClueAxis, FogLevelView, IntelState } from "../../core/intelTypes";
import type { WinRateDisplay } from "../../core/systems/winrateEstimate";

export interface IntelPanelEntry {
  factionId: number;
  servant: Servant | null;
  intel: IntelState;
  fogLevel: FogLevelView;
  winrate: WinRateDisplay;
  lastSeenLabel?: string;
}

interface IntelPanelProps {
  entries: IntelPanelEntry[];
}

const CLUE_ORDER: readonly ClueAxis[] = ["weapon", "origin", "gender", "trait"];

function winrateLabel(winrate: WinRateDisplay): string {
  if (winrate.kind === "unknown") return "「???」";
  if (winrate.kind === "range") return `「${winrate.lo}~${winrate.hi}%」`;
  return `${winrate.value}%`;
}

// PC 우측 패널 / 모바일 드로어. 순수 프레젠테이션 — entries는 상위(통합 태스크)가
// intel.ts(fogLevelView/infoBonus) + winrateEstimate.ts(displayWinRate) 결과로 조립해 주입한다.
export default function IntelPanel({ entries }: IntelPanelProps) {
  const { t } = useTranslation("trpg");

  return (
    <div className="intel-panel">
      <p className="intel-panel-title">{t("panels.intel.title")}</p>

      {entries.length === 0 && <p className="intel-panel-empty">{t("panels.intel.noEnemies")}</p>}

      <div className="intel-panel-list">
        {entries.map((entry) => {
          const revealed = entry.intel.trueNameKnown && !!entry.servant;
          const classColor = entry.servant ? CLASS_COLORS[entry.servant.class] : undefined;

          return (
            <div key={entry.factionId} className="intel-card">
              <div className="intel-card-header">
                <span
                  className={
                    revealed ? "intel-card-name intel-card-name-revealed" : "intel-card-name"
                  }
                >
                  {revealed && entry.servant ? entry.servant.name : t("panels.intel.unknown")}
                </span>
                {entry.fogLevel !== "unknown" && entry.servant && (
                  <span
                    className="intel-card-class-chip"
                    style={{ color: classColor, borderColor: classColor }}
                  >
                    {entry.servant.class}
                  </span>
                )}
              </div>

              <div className="intel-card-clues">
                {CLUE_ORDER.map((axis) => {
                  const filled = entry.intel.clues.includes(axis);
                  return (
                    <div key={axis} className="intel-clue-item">
                      <span
                        className={
                          filled ? "intel-clue-dot intel-clue-dot-filled" : "intel-clue-dot"
                        }
                        aria-hidden="true"
                      />
                      <span className="intel-clue-label">{t(`panels.intel.clue.${axis}`)}</span>
                    </div>
                  );
                })}
              </div>

              <div className="intel-card-row">
                <span className="intel-card-row-label">{t("panels.intel.winrate")}</span>
                <span className="intel-card-winrate">{winrateLabel(entry.winrate)}</span>
              </div>

              <span className="intel-card-fog-chip">{t(`panels.intel.fog.${entry.fogLevel}`)}</span>

              {entry.lastSeenLabel && (
                <p className="intel-card-last-seen">
                  {t("panels.intel.lastSeen", { label: entry.lastSeenLabel })}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
