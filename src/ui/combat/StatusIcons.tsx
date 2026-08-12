import { useTranslation } from "react-i18next";
import type { StatusId, StatusInstance } from "../../core/combatTypes";

export interface StatusIconsProps {
  statuses: StatusInstance[];
}

// CBT-19 7종 상태이상 — 미니멀 세리프 글리프 (이모지 대신, index.css ruby 톤과 어울리게).
const GLYPH: Record<StatusId, string> = {
  curse: "呪",
  fear: "怖",
  stun: "昏",
  skillSeal: "封",
  npSeal: "縛",
  bleed: "血",
  daze: "眩",
};

// 상태이상 칩 스트립. 스택 수는 위첨자, 지속 턴은 작은 배지, 이름+설명은 hover 툴팁 (CBT-20).
export default function StatusIcons({ statuses }: StatusIconsProps) {
  const { t } = useTranslation("trpg");

  if (statuses.length === 0) return null;

  return (
    <div className="status-icons">
      {statuses.map((status, i) => (
        <span key={`${status.id}-${i}`} className={`status-chip status-chip-${status.id}`}>
          <span className="status-chip-glyph" aria-hidden="true">
            {GLYPH[status.id]}
          </span>
          {status.stacks > 1 && <sup className="status-chip-stack">{status.stacks}</sup>}
          <span className="status-chip-turns">{status.turns}</span>
          <span className="status-chip-tooltip" role="tooltip">
            <strong>{t(`combat.status.${status.id}.name`)}</strong>
            <br />
            {t(`combat.status.${status.id}.desc`)}
          </span>
        </span>
      ))}
    </div>
  );
}
