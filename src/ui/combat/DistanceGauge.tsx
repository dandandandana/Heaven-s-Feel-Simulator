import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import type { Distance, DistanceMove } from "../../core/combatTypes";
import type { ServantClass } from "../../data/types";
import { CLASS_RANGE } from "../../data/config/classes";

export interface DistanceGaugeProps {
  distance: Distance;
  playerClass: ServantClass;
  enemyClass: ServantClass;
  playerName: string;
  enemyName: string;
  enemyMasked: boolean;
  pendingMove?: DistanceMove;
}

const TICKS = [0, 1, 2, 3, 4] as const;

const MOVE_GLYPH: Record<DistanceMove, string> = {
  advance: "▶ ",
  hold: "─ ",
  retreat: "◀ ",
};

/** optimal:[lo,hi] (0~4) → 트랙 위 퍼센트 band. hi===lo면 폭 0.4틱만큼 시각적 여유를 준다. */
function bandStyle(optimal: [number, number]): { left: string; width: string } {
  const [lo, hi] = optimal;
  const padded = hi > lo ? [lo, hi] : [Math.max(0, lo - 0.4), Math.min(4, hi + 0.4)];
  const left = (padded[0] / 4) * 100;
  const width = ((padded[1] - padded[0]) / 4) * 100;
  return { left: `${left}%`, width: `${width}%` };
}

// CBT-08 거리(간합) 게이지 — 세로 우선 레이아웃에서도 동작하는 독립 가로 스트립.
// 플레이어 최적 간합 = 트랙 아래쪽 gold 밴드, 적 최적 간합 = 트랙 위쪽 crimson 밴드 (frontend.md §1).
export default function DistanceGauge({
  distance,
  playerClass,
  enemyClass,
  playerName,
  enemyName,
  enemyMasked,
  pendingMove,
}: DistanceGaugeProps) {
  const { t } = useTranslation("trpg");

  const playerProfile = CLASS_RANGE[playerClass];
  const enemyProfile = CLASS_RANGE[enemyClass];
  const playerBand = bandStyle(playerProfile.optimal);
  const enemyBand = bandStyle(enemyProfile.optimal);
  const markerLeft = `${(distance / 4) * 100}%`;

  return (
    <div className="distance-gauge">
      <div className="distance-gauge-header">
        <span className="distance-gauge-name distance-gauge-name-player">{playerName}</span>
        <span className="distance-gauge-name distance-gauge-name-enemy">
          {enemyMasked ? t("combat.distance.unknownEnemy") : enemyName}
        </span>
      </div>

      <div className="distance-gauge-track-wrap">
        <div className="distance-gauge-band distance-gauge-band-enemy" style={enemyBand} aria-hidden="true" />

        <div className="distance-gauge-track">
          {TICKS.map((tick) => (
            <span key={tick} className="distance-gauge-tick-dot" style={{ left: `${(tick / 4) * 100}%` }} />
          ))}
          <motion.div
            className="distance-gauge-marker"
            animate={{ left: markerLeft }}
            transition={{ type: "spring", stiffness: 260, damping: 24 }}
          />
        </div>

        <div className="distance-gauge-band distance-gauge-band-player" style={playerBand} aria-hidden="true" />
      </div>

      <div className="distance-gauge-ticklabels">
        {TICKS.map((tick) => (
          <span key={tick} className="distance-gauge-tick-label">
            {t(`combat.distance.tick.${tick}`)}
          </span>
        ))}
      </div>

      {pendingMove && (
        <p className="distance-gauge-pending-hint">
          {MOVE_GLYPH[pendingMove]}
          {t(`combat.distance.pendingMove.${pendingMove}`)}
        </p>
      )}
    </div>
  );
}
