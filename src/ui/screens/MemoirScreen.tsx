import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { NarrativeLine } from "../../text/narrativeTypes";

export interface MemoirHeader {
  masterLabel: string;
  servantName: string;
  servantClass: string;
  /** 진명이 최종적으로 밝혀졌는지 — false면 서번트명 대신 ??? 표기 */
  trueNameRevealed: boolean;
  relationshipArc: string;
  fateSetting: number;
  fateUsed: number;
  resultLabel: string;
  endDay: number;
  rollStats: { total: number; crits: number; fumbles: number; luckSaves: number };
}

interface MemoirScreenProps {
  header: MemoirHeader;
  lines: NarrativeLine[];
  onRestart: () => void;
  onCopyText: () => void;
}

const DAY_MARKER_RE = /^\d+일차/;

// 성배전쟁 기록서 — TEXT-06. SummonScreen과 동일하게 App.tsx가 통째로 스왑해 넣는
// 독립 풀스크린 화면 (portrait-stage-root 자체 소유). 타이프라이터가 아니라
// 문서가 한 줄씩 떠오르는 정적 stagger 페이드인 — "다 읽은 기록물을 넘겨보는" 느낌.
export default function MemoirScreen({ header, lines, onRestart, onCopyText }: MemoirScreenProps) {
  const { t } = useTranslation("trpg");

  const servantDisplay = header.trueNameRevealed
    ? `${header.servantClass} → ${header.servantName}`
    : `${header.servantClass} → ???`;

  const noFateDelay = 0.4 + lines.length * 0.15;

  return (
    <div className="portrait-stage-root memoir-screen">
      <div className="memoir-screen-scroll">
        <p className="memoir-title">{t("panels.memoir.title")}</p>

        <div className="memoir-ledger">
          <div className="memoir-ledger-row">
            <span className="memoir-ledger-label">{t("panels.memoir.master")}</span>
            <span className="memoir-ledger-value">{header.masterLabel}</span>
          </div>
          <div className="memoir-ledger-row">
            <span className="memoir-ledger-label">{t("panels.memoir.servant")}</span>
            <span className="memoir-ledger-value">{servantDisplay}</span>
          </div>
          <div className="memoir-ledger-row">
            <span className="memoir-ledger-label">{t("panels.memoir.relationship")}</span>
            <span className="memoir-ledger-value">{header.relationshipArc}</span>
          </div>
          <div className="memoir-ledger-row">
            <span className="memoir-ledger-label">{t("panels.memoir.fate")}</span>
            <span className="memoir-ledger-value">
              {t("panels.memoir.fateValue", { setting: header.fateSetting, used: header.fateUsed })}
            </span>
          </div>
          <div className="memoir-ledger-row">
            <span className="memoir-ledger-label">{t("panels.memoir.result")}</span>
            <span className="memoir-ledger-value">
              {header.resultLabel} · {t("panels.memoir.resultDay", { day: header.endDay })}
            </span>
          </div>
        </div>

        <div className="memoir-divider" aria-hidden="true" />

        <div className="memoir-lines">
          {lines.map((line, i) => {
            const isDayMarker = DAY_MARKER_RE.test(line.text.trim());
            return (
              <motion.p
                key={i}
                className={
                  isDayMarker
                    ? `script-text-${line.effect} memoir-line memoir-line-day-marker`
                    : `script-text-${line.effect} memoir-line`
                }
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.15 + i * 0.15 }}
              >
                {line.text}
              </motion.p>
            );
          })}
        </div>

        {header.fateUsed === 0 && (
          <motion.p
            className="memoir-no-fate-line"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.7, delay: noFateDelay }}
          >
            {t("panels.memoir.noFateUsed")}
          </motion.p>
        )}

        <div className="memoir-divider" aria-hidden="true" />

        <p className="memoir-roll-stats">
          {t("panels.memoir.rollTotal")} {header.rollStats.total} · {t("panels.memoir.rollCrits")}{" "}
          {header.rollStats.crits} · {t("panels.memoir.rollFumbles")} {header.rollStats.fumbles} ·{" "}
          {t("panels.memoir.rollLuckSaves")} {header.rollStats.luckSaves}
        </p>
      </div>

      <div className="memoir-actions">
        <button type="button" className="memoir-copy-btn" onClick={onCopyText}>
          {t("panels.memoir.copyText")}
        </button>
        <button type="button" className="memoir-restart-btn" onClick={onRestart}>
          {t("panels.memoir.restart")}
        </button>
      </div>
    </div>
  );
}
