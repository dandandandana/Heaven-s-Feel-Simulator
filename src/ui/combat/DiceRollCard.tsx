import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { ModKind, RollOutcome, RollRecord } from "../../core/diceTypes";

export interface DiceRollCardProps {
  record: RollRecord;
  /** true = 이 카드가 그리는 result가 플레이어 자신의 굴림이다 (보정 내역 공개). */
  isPlayer: boolean;
  rerollsUsed: number;
  fateSetting: number;
  onConfirm: () => void;
  onReroll: () => void;
}

const DIE_SIDES = 24; // d32를 시각적으로 근사하는 다각형 변 수 (§7 DiceRollCard 스펙)
const TUMBLE_MS = 750;
const TUMBLE_TICK_MS = 45;

const KIND_CLASS: Record<ModKind, string> = {
  stat: "dice-mod-value-stat",
  skill: "dice-mod-value-skill",
  info: "dice-mod-value-info",
  situation: "dice-mod-value-situation",
  status: "dice-mod-value-status",
  stance: "dice-mod-value-stance",
  fate: "dice-mod-value-fate",
};

function polygonPoints(sides: number, cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const angle = (Math.PI * 2 * i) / sides - Math.PI / 2;
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(2)},${(cy + r * Math.sin(angle)).toFixed(2)}`);
  }
  return pts.join(" ");
}

function fmtSigned(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return rounded >= 0 ? `+${rounded}` : `${rounded}`;
}

function outcomeKey(outcome: RollOutcome): string {
  return `combat.dice.outcome.${outcome}`;
}

// d32 판정 카드 — 전투/판정 UI의 시그니처 컴포넌트.
// DICE-06: 적 굴림(!isPlayer || record.hideMods)은 자연값 + "+?" + 최종 결과만 노출한다.
// 보정 항목(record.result.mods)은 플레이어 자신의 굴림일 때만 라벨+값으로 펼쳐 보인다.
export default function DiceRollCard({
  record,
  isPlayer,
  rerollsUsed,
  fateSetting,
  onConfirm,
  onReroll,
}: DiceRollCardProps) {
  const { t } = useTranslation("trpg");
  const natural = record.result.natural;
  const tumbleKey = `${record.id}-${record.rerollCount}`;

  const [display, setDisplay] = useState(natural);
  const [landed, setLanded] = useState(false);
  const landedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setLanded(false);
    setDisplay(1 + Math.floor(Math.random() * 32));

    const interval = setInterval(() => {
      setDisplay(1 + Math.floor(Math.random() * 32));
    }, TUMBLE_TICK_MS);

    const stop = setTimeout(() => {
      clearInterval(interval);
      setDisplay(natural);
      landedTimerRef.current = setTimeout(() => setLanded(true), 140);
    }, TUMBLE_MS);

    return () => {
      clearInterval(interval);
      clearTimeout(stop);
      if (landedTimerRef.current) clearTimeout(landedTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tumbleKey, natural]);

  const hideMods = !isPlayer || record.hideMods === true;
  const isCritSuccess = landed && natural === 32;
  const isCritFailure = landed && natural === 1;

  const dieClassName = isCritSuccess
    ? "dice-die-svg dice-die-crit-gold"
    : isCritFailure
      ? "dice-die-svg dice-die-crit-crimson"
      : "dice-die-svg";

  const rerollDisabled = rerollsUsed >= fateSetting;

  const overwhelming = record.opposed ? record.opposed.result.margin >= 10 || record.result.margin >= 10 : false;

  return (
    <div className="dice-roll-card">
      <p className="dice-roll-purpose">{t(record.purposeKey)}</p>

      <div className="dice-die-wrap">
        <motion.div
          key={tumbleKey}
          className="dice-die-motion"
          initial={{ rotate: -560, scale: 0.35, opacity: 0 }}
          animate={{ rotate: 0, scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 110, damping: 13, duration: 0.8 }}
        >
          <svg viewBox="0 0 100 100" className={dieClassName} aria-hidden="true">
            <polygon points={polygonPoints(DIE_SIDES, 50, 50, 45)} />
            <text x="50" y="53" textAnchor="middle" dominantBaseline="middle" className="dice-die-number">
              {display}
            </text>
          </svg>
        </motion.div>

        {isCritSuccess && (
          <motion.p
            className="dice-crit-banner dice-crit-banner-gold"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25 }}
          >
            {t(outcomeKey("critSuccess"))}
          </motion.p>
        )}
        {isCritFailure && (
          <motion.p
            className="dice-crit-banner dice-crit-banner-crimson"
            initial={{ opacity: 0, scale: 0.7 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.25 }}
          >
            {t(outcomeKey("critFailure"))}
          </motion.p>
        )}
      </div>

      {hideMods ? (
        <div className="dice-hidden-row">
          <span className="dice-hidden-natural">{natural}</span>
          <span className="dice-hidden-marker">{t("combat.dice.hiddenMod")}</span>
        </div>
      ) : (
        <div className="dice-mod-list">
          {record.result.mods.map((mod, i) => (
            <div key={`${mod.key}-${i}`} className="dice-mod-row">
              <span className="dice-mod-label">{t(mod.key)}</span>
              <span className={`dice-mod-value ${KIND_CLASS[mod.kind]}`}>{fmtSigned(mod.value)}</span>
            </div>
          ))}

          {record.opposed ? (
            <div className="dice-opposed-row">
              <div className="dice-opposed-side">
                <span className="dice-opposed-label">{t("combat.dice.opposedMine")}</span>
                <span className="dice-opposed-total">{record.result.total}</span>
              </div>
              <div className="dice-opposed-side">
                <span className="dice-opposed-label">{t("combat.dice.opposedEnemy")}</span>
                <span className="dice-opposed-total">{record.opposed.result.total}</span>
              </div>
              <div className="dice-opposed-margin">
                {t("combat.dice.marginLabel")} {Math.abs(record.result.margin)}
                {overwhelming && <span className="dice-overwhelm-badge">{t("combat.dice.overwhelm")}</span>}
              </div>
            </div>
          ) : (
            <div className="dice-total-row">
              <span>{t("combat.dice.total")}</span>
              <span className="dice-total-value">{record.result.total}</span>
              {typeof record.result.dc === "number" && (
                <span className="dice-dc-value">{t("combat.dice.vsDc", { dc: record.result.dc })}</span>
              )}
            </div>
          )}
        </div>
      )}

      <p className="dice-outcome-banner" aria-live="polite">
        <span className={`dice-outcome-label dice-outcome-${record.result.outcome}`}>
          {t(outcomeKey(record.result.outcome))}
        </span>
        {!hideMods && (
          <span className="dice-outcome-margin">
            {t("combat.dice.marginLabel")} {Math.abs(record.result.margin)}
          </span>
        )}
      </p>

      {isPlayer && (
        <div className="dice-footer">
          <button type="button" className="dice-btn-confirm" onClick={onConfirm}>
            {t("combat.dice.confirm")}
          </button>
          <button
            type="button"
            className="dice-btn-reroll"
            disabled={rerollDisabled}
            onClick={onReroll}
          >
            {t("combat.dice.reroll", { used: rerollsUsed, max: fateSetting })}
          </button>
        </div>
      )}
    </div>
  );
}
