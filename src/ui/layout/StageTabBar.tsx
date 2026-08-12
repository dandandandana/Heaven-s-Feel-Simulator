// 모바일 전용 하단 탭 바 — 좌/우 드로어를 여는 슬림 바.
// PortraitStage가 isMobile일 때만 렌더링한다.

interface StageTabBarProps {
  onOpenLeft?: () => void;
  onOpenRight?: () => void;
  leftLabel: string;
  rightLabel: string;
}

export default function StageTabBar({ onOpenLeft, onOpenRight, leftLabel, rightLabel }: StageTabBarProps) {
  if (!onOpenLeft && !onOpenRight) return null;

  return (
    <nav className="stage-tab-bar" aria-label="stage panels">
      {onOpenLeft && (
        <button type="button" className="stage-tab-bar-btn" onClick={onOpenLeft}>
          {leftLabel}
        </button>
      )}
      {onOpenRight && (
        <button type="button" className="stage-tab-bar-btn" onClick={onOpenRight}>
          {rightLabel}
        </button>
      )}
    </nav>
  );
}
