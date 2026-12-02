import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { Servant } from "../../data/types";
import { CLASS_COLORS, getServantTotalScore } from "../../data/types";
import type { TRPGGameState } from "../../engine/types";
import { getTileNames } from "../../engine/map";
import i18n from "../../i18n";
import { classLabel } from "../../i18n/display";
import { uiText } from "../../i18n/uiText";
import { useServantResolver } from "../../contexts/ServantDataContext";
import AffectionBar from "./AffectionBar";
import SkillEffectList from "../SkillEffectList";

interface Props {
  state: TRPGGameState;
  playerServant: Servant;
  onClose?: () => void;
}

export default function TRPGHeader({ state, playerServant, onClose }: Props) {
  const { t } = useTranslation("trpg");
  const resolve = useServantResolver();
  const resolved = resolve(playerServant);
  const tileNames = getTileNames(i18n.language);

  const playerMaster = state.masters.find(m => m.servantId === state.playerServantId);
  const classColor = CLASS_COLORS[playerServant.class];

  // 호감도 바 스포일러 방지: 전투 결과/패배 위기 페이즈 중에는 값 갱신을 지연
  const [displayAffection, setDisplayAffection] = useState(playerMaster?.affection ?? 0);
  useEffect(() => {
    const spoilerPhases = ["combatResult", "defeatEscapePrompt", "playerDefeated"];
    if (!spoilerPhases.includes(state.phase) && playerMaster) {
      setDisplayAffection(playerMaster.affection);
    }
  }, [playerMaster?.affection, state.phase, playerMaster]);

  return (
    <motion.div
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      className="w-full max-w-2xl mb-4"
    >
      <div className="rounded-xl p-4 max-sm:p-3" style={{ background: "#0d0d24", border: `1px solid ${classColor}33` }}>
        <div className="flex flex-wrap sm:flex-nowrap items-start sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1 sm:flex-none sm:shrink-0">
            {/* Face */}
            <div
              className="w-12 h-12 shrink-0 rounded-full overflow-hidden border-2"
              style={{ borderColor: classColor }}
            >
              {resolved.imageUrl ? (
                <img src={resolved.imageUrl} alt={resolved.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-sm" style={{ background: `${classColor}20` }}>⚔</div>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold max-sm:wrap-anywhere" style={{ color: classColor }}>{resolved.name}</p>
              <p className="text-xs text-gray-500">
                {classLabel(playerServant.class)}
                {" "}
                <span className="text-gray-400">
                  ({getServantTotalScore(playerServant)}{playerMaster && playerMaster.manaStatBonus !== 0 && (
                    <span style={{ color: playerMaster.manaStatBonus > 0 ? "#4ade80" : "#ef4444" }}>
                      {playerMaster.manaStatBonus > 0 ? ` +${playerMaster.manaStatBonus}` : ` ${playerMaster.manaStatBonus}`}
                    </span>
                  )}{playerMaster && playerMaster.escapePenalty > 0 && (
                    <span className="text-magic-red"> -{playerMaster.escapePenalty}</span>
                  )})
                </span>
              </p>
            </div>
          </div>

          {/* 스킬 목록 — 중앙, 2행 분할 */}
          <div className="order-3 sm:order-0 basis-full sm:basis-auto sm:flex-1 min-w-0 flex flex-col items-center gap-1 px-2">
            {(() => {
              const skillDisplay = i18n.language === "zh-CN" ? resolved : playerServant;
              const allSkills = [...skillDisplay.classSkills, ...skillDisplay.personalSkills];
              const mid = Math.ceil(allSkills.length / 2);
              const rows = [allSkills.slice(0, mid), allSkills.slice(mid)];
              return rows.map((row, ri) => (
                <div key={ri} className="flex flex-wrap justify-center gap-1">
                  {row.map((skill, i) => skill.battleEffects?.length ? (
                    <details key={i} className="max-w-full rounded border border-sky-400/30 px-1.5 py-0.5 text-[13px] text-sky-200">
                      <summary className="cursor-pointer wrap-anywhere">{skill.name}</summary>
                      <SkillEffectList effects={skill.battleEffects} />
                    </details>
                  ) : (
                    <span
                      key={i}
                      className="max-w-full text-[13px] px-1.5 py-0.5 rounded max-sm:wrap-anywhere sm:whitespace-nowrap"
                      style={{
                        background: `${classColor}12`,
                        border: `2px solid ${classColor}30`,
                        color: "#9ca3af",
                      }}
                    >
                      {skill.name}
                    </span>
                  ))}
                </div>
              ));
            })()}
          </div>

          <div className="text-right flex flex-col sm:flex-row items-end sm:items-start gap-2 shrink-0">
            <div>
              <p className="text-lg font-bold text-gold" style={{ fontFamily: "var(--font-serif)" }}>
                {t("header.day", { day: state.day })}
                <span className="block sm:inline text-xs text-gray-500 sm:ml-2">
                  {t("action.indicator", { current: state.actionCount + 1, max: 2 })}
                </span>
              </p>
              <p className="text-xs text-gray-500">
                {playerMaster && t("header.position", { tile: tileNames[playerMaster.position] })}
              </p>
            </div>
            {onClose && (
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={onClose}
                className="px-2 py-1 text-[10px] rounded border border-gray-700 bg-transparent text-gray-600 cursor-pointer hover:text-gray-400 hover:border-gray-500 transition-colors max-sm:min-h-11 max-sm:text-xs max-sm:text-gray-400"
              >
                {t("gameOver.backToDashboard")}
              </motion.button>
            )}
          </div>
        </div>

        {/* Command Seals + Affection */}
        {playerMaster && (
          <div className="mt-3 flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <img src="/Command_Seal.webp" alt={uiText("commandSeal", "영주")} className="w-5 h-5 object-contain" style={{ filter: "brightness(1.2)" }} />
              <span className="text-xs text-gray-500">{t("commandSeal.title")}:</span>
              <div className="flex gap-1">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div
                    key={i}
                    className="w-4 h-4 rounded-full"
                    style={{
                      background: i < playerMaster.commandSeals ? "#ff4a4a" : "#333",
                      border: `1px solid ${i < playerMaster.commandSeals ? "#ff6b6b" : "#555"}`,
                      boxShadow: i < playerMaster.commandSeals ? "0 0 6px rgba(255,74,74,0.4)" : "none",
                    }}
                  />
                ))}
              </div>
              <span className="text-xs text-gray-600 ml-1">
                {t("commandSeal.remaining", { count: playerMaster.commandSeals })}
              </span>
            </div>
            <AffectionBar affection={displayAffection} />
          </div>
        )}
      </div>
    </motion.div>
  );
}
