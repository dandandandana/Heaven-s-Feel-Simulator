import { useCallback, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { useGrailWar } from "./hooks/useGrailWar";
import { clearSavedGame, hasSavedGame, loadSavedGame } from "./hooks/useGame";
import SummonScreen from "./ui/screens/SummonScreen";
import GachaAnimation from "./components/GachaAnimation";
import CatalystModal from "./components/CatalystModal";
import GameScreen from "./ui/GameScreen";
import LanguageSwitcher from "./components/LanguageSwitcher";
import { ServantDataProvider, useServantData } from "./contexts/ServantDataContext";
import type { Servant } from "./data/types";
import type { GameState } from "./core/state";
import DevPreview from "./ui/DevPreview";

// 신규 프론트엔드(src/ui) 개발용 프리뷰 라우트. ?preview=1 로 진입 시 정상 플로우를 건너뛴다.
// 모듈 로드 시 1회만 읽는다 (라우터 없이 최소 변경으로 훅).
const isDevPreview =
  typeof window !== "undefined" && new URLSearchParams(window.location.search).get("preview") === "1";

export default function App() {
  if (isDevPreview) {
    return <DevPreview />;
  }
  return (
    <ServantDataProvider>
      <AppShell />
      <LanguageSwitcher />
    </ServantDataProvider>
  );
}

/**
 * 앱 셸: start(SummonScreen) → gacha(GachaAnimation) → game(GameScreen).
 * 「이어하기」는 가챠를 건너뛰고 복원된 GameState 로 바로 GameScreen 에 들어간다.
 */
function AppShell() {
  const { phase, war, startWar, gachaComplete, goHome, fateSetting, setFateSetting } = useGrailWar();
  const { byId } = useServantData();
  const [showCatalyst, setShowCatalyst] = useState(false);
  const [resumed, setResumed] = useState<GameState | null>(null);

  const handleCatalystSelect = (servant: Servant) => {
    setShowCatalyst(false);
    startWar(servant);
  };

  const handleContinue = useCallback(() => {
    const restored = loadSavedGame(byId);
    if (!restored) {
      // 세이브가 깨졌거나 서번트 데이터가 바뀌었다 — 조용히 버리고 새 전쟁을 권한다.
      clearSavedGame();
      return;
    }
    setResumed(restored);
  }, [byId]);

  const handleExit = useCallback(() => {
    clearSavedGame();
    setResumed(null);
    goHome();
  }, [goHome]);

  // ── 이어하기 ──
  if (resumed) {
    const playerId = resumed.factions.find((f) => f.isPlayer)?.servantId ?? -1;
    return (
      <GameScreen
        key="resumed"
        participants={Object.values(resumed.servantMap)}
        playerServantId={playerId}
        fateSetting={resumed.fate.setting}
        resumeState={resumed}
        onExit={handleExit}
      />
    );
  }

  return (
    <>
      <AnimatePresence mode="wait">
        {phase === "start" && (
          <SummonScreen
            key="start"
            onStart={(fate) => {
              setFateSetting(fate);
              startWar();
            }}
            onCatalyst={(fate) => {
              setFateSetting(fate);
              setShowCatalyst(true);
            }}
            onContinue={hasSavedGame() ? handleContinue : undefined}
          />
        )}
        {phase === "game" && war && (
          <GameScreen
            key="game"
            participants={war.participants}
            playerServantId={war.playerServant.id}
            fateSetting={fateSetting}
            catalystServantId={war.catalyst?.id}
            onExit={handleExit}
          />
        )}
      </AnimatePresence>

      {phase === "gacha" && war && (
        <GachaAnimation
          servant={war.playerServant}
          isExtraInvasion={war.hasExtraInvasion}
          onComplete={gachaComplete}
          onSkip={gachaComplete}
        />
      )}

      <AnimatePresence>
        {showCatalyst && (
          <CatalystModal
            onSelect={handleCatalystSelect}
            onClose={() => setShowCatalyst(false)}
          />
        )}
      </AnimatePresence>
    </>
  );
}
