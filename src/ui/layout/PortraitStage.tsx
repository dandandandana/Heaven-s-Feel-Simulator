import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useIsMobile } from "../../hooks/useMediaQuery";
import Drawer from "./Drawer";
import StageTabBar from "./StageTabBar";

interface PortraitStageProps {
  left?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}

type DrawerSlot = "left" | "right" | null;

// 세로 우선 포탈 스테이지. PC(lg 폭)는 좌/우 사이드 패널을 나란히,
// 모바일은 하단 탭 바 + 바텀시트 드로어로 접어 넣는다.
// 레이아웃은 한 벌이고 패널 배치만 갈린다 (frontend.md §1).
export default function PortraitStage({ left, right, children }: PortraitStageProps) {
  const isMobile = useIsMobile();
  const { t } = useTranslation("trpg");
  const [drawer, setDrawer] = useState<DrawerSlot>(null);

  const leftLabel = t("stage.tabInfo");
  const rightLabel = t("stage.tabLog");

  return (
    <div className="portrait-stage-root">
      <div className="flex flex-col items-stretch lg:grid lg:grid-cols-[260px_minmax(360px,480px)_260px] lg:justify-center portrait-stage-grid">
        {!isMobile && left && (
          <aside className="portrait-stage-side portrait-stage-side-left">{left}</aside>
        )}
        <main className={isMobile ? "portrait-stage-mobile-main" : "portrait-stage-center"}>
          {children}
        </main>
        {!isMobile && right && (
          <aside className="portrait-stage-side portrait-stage-side-right">{right}</aside>
        )}
      </div>

      {isMobile && (left || right) && (
        <>
          <StageTabBar
            onOpenLeft={left ? () => setDrawer("left") : undefined}
            onOpenRight={right ? () => setDrawer("right") : undefined}
            leftLabel={leftLabel}
            rightLabel={rightLabel}
          />
          <Drawer open={drawer === "left"} onClose={() => setDrawer(null)} title={leftLabel}>
            {left}
          </Drawer>
          <Drawer open={drawer === "right"} onClose={() => setDrawer(null)} title={rightLabel}>
            {right}
          </Drawer>
        </>
      )}
    </div>
  );
}
