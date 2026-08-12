// OWNED BY T10b (통합 2 — UI 컷오버). 페이즈 라우터 / 합성 루트.
//
// 이 파일 하나가 "코어 상태 → 화면"의 유일한 분기점이다. 하위 컴포넌트(src/ui/**)는
// 전부 프레젠테이션이며, 여기서만 useGame()의 액션 크리에이터를 호출한다.
//
// 커버하는 페이즈 집합은 src/core/operations.test.ts 의 헤드리스 드라이버(step)와 1:1이다:
//   intro / dayActions / nightActions / diceResult / encounterPrompt /
//   combatIntro|combatActionSelect|combatTurnResolve|npResponsePrompt|combatEnd /
//   beheadPrompt / betrayalPrompt / manaSupplyPrompt / nightEnd / grailWish / memoir / gameOver
//
// 거부된 액션은 코어가 **같은 참조**를 돌려주므로(리듀서 규약) 화면은 아무 일도 없던 것처럼
// 유지된다 — 다만 그게 소프트락이 되지 않도록, 눌리는 버튼은 전부 사전 게이트를 건다.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import type { Servant } from "../data/types";
import type { GameState } from "../core/state";
import { factionById, playerFaction } from "../core/state";
import type { LogEntry, NodeId } from "../core/base";
import type { Distance } from "../core/combatTypes";
import type { FactionState, Intent } from "../core/factionTypes";
import type { SupplyMethod } from "../core/manaTypes";
import { AP_COSTS, AP_PER_SEGMENT } from "../data/config/map";
import { MAX_DAYS } from "../core/coreConfig";
import { NODE_BY_ID } from "../data/map/fuyuki";
import {
  canInvestigate,
  leylineLevel,
  mapRuntime,
  moveCost,
  reachableNodes,
} from "../core/systems/movement";
import { fogLevelView, getIntel, infoBonus } from "../core/systems/intel";
import { displayWinRate, estimateWinRate } from "../core/systems/winrateEstimate";
import { buildMemoirData, opsOf } from "../core/reducer/endgame";

import { useGame } from "../hooks/useGame";
import { buildScript } from "../text/scriptBuilder";
import type { ScriptEvent } from "../text/scriptTypes";
import { memoirToPlainText, toMemoirView } from "../text/memoirAdapter";

import PortraitStage from "./layout/PortraitStage";
import ScriptRunner from "./script/ScriptRunner";
import MapViewport, { type MapEnemyMarker } from "./map/MapViewport";
import { mapNameKey } from "./map/mapNameKey";
import ServantPanel from "./panels/ServantPanel";
import IntelPanel, { type IntelPanelEntry } from "./panels/IntelPanel";
import ChroniclePanel, { type ChroniclePanelEntry } from "./panels/ChroniclePanel";
import SupplyPanel from "./supply/SupplyPanel";
import MemoirScreen from "./screens/MemoirScreen";
import CombatScreen from "./combat/CombatScreen";
import DiceRollCard from "./combat/DiceRollCard";

// ─────────────────────────────── props ───────────────────────────────

export interface GameScreenProps {
  participants: Servant[];
  playerServantId: number;
  fateSetting: number;
  catalystServantId?: number;
  /** 이어하기로 복원된 상태 (있으면 새 게임을 만들지 않는다) */
  resumeState?: GameState | null;
  /** 「새로운 전쟁」 — 앱 셸을 시작 화면으로 되돌린다 */
  onExit: () => void;
}

const COMBAT_PHASES = new Set([
  "combatIntro",
  "combatActionSelect",
  "combatTurnResolve",
  "npResponsePrompt",
  "combatEnd",
]);

const INTENTS: readonly Intent[] = ["hunt", "guard", "hide"];
const DISTANCES: readonly Distance[] = [0, 1, 2, 3, 4];

// ─────────────────────────────── 소도구 ───────────────────────────────

/**
 * react-i18next 의 TFunction 은 오버로드가 많아 그대로 값으로 넘기기 어렵다.
 * src/text 의 순수 변환기(buildScript / toMemoirView)가 요구하는 최소 시그니처로 좁혀 쓴다.
 */
type Translate = (key: string, params?: Record<string, unknown>) => string;

function useTranslate(): Translate {
  const { t } = useTranslation("trpg");
  return useCallback(
    (key: string, params?: Record<string, unknown>) => String(t(key, params ?? {})),
    [t],
  );
}

function nodeLabel(node: NodeId, t: Translate): string {
  const def = NODE_BY_ID.get(node);
  return def ? t(mapNameKey(def.nameKey)) : String(node);
}

/**
 * LogEntry → 템플릿 변수.
 * core 는 이름을 굽지 않으므로(순수성) 여기서 servantRefs(슬롯→id)를 실제 서번트 이름으로,
 * 노드 id 문자열을 지역화된 지명으로 풀어 준다. 이게 렌더 레이어의 존재 이유다.
 */
function resolveLogParams(
  entry: LogEntry,
  state: GameState,
  t: Translate,
): Record<string, string | number> {
  const out: Record<string, string | number> = { ...entry.params };
  for (const [key, value] of Object.entries(out)) {
    if (typeof value === "string" && NODE_BY_ID.has(value as NodeId)) {
      out[key] = nodeLabel(value as NodeId, t);
    }
  }
  for (const [slot, servantId] of Object.entries(entry.servantRefs ?? {})) {
    out[slot] = state.servantMap[servantId]?.name ?? "???";
  }
  return out;
}

interface ActionButtonProps {
  label: string;
  hint?: string;
  disabled?: boolean;
  primary?: boolean;
  onClick: () => void;
}

function ActionButton({ label, hint, disabled, primary, onClick }: ActionButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="text-left rounded px-3 py-2 text-sm cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
      style={{
        border: `1px solid ${primary ? "var(--color-gold-dim)" : "var(--color-line)"}`,
        background: primary ? "rgba(201, 169, 97, 0.06)" : "transparent",
        color: primary ? "var(--color-gold)" : "var(--color-ink)",
      }}
    >
      {label}
      {hint && (
        <span className="ml-1.5 text-[11px]" style={{ color: "var(--color-ink-dim)" }}>
          {hint}
        </span>
      )}
    </button>
  );
}

function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <p
      className="text-[11px] tracking-[0.2em] uppercase mb-1.5"
      style={{ color: "var(--color-gold-dim)" }}
    >
      {children}
    </p>
  );
}

// ─────────────────────────────── 본체 ───────────────────────────────

export default function GameScreen(props: GameScreenProps) {
  const { participants, playerServantId, fateSetting, catalystServantId, resumeState, onExit } =
    props;
  const t = useTranslate();

  const game = useGame({
    participants,
    playerServantId,
    fateSetting,
    catalystServantId,
    resumeState,
  });
  const { state } = game;

  const player = playerFaction(state);
  const playerServant = player ? state.servantMap[player.servantId] : undefined;

  // ── 스크립트 큐 (신규 LogEntry → ScriptEvent) ──
  const logCursor = useRef(resumeState ? resumeState.log.length : 0);
  const [queue, setQueue] = useState<ScriptEvent[]>([]);
  const inCombat = COMBAT_PHASES.has(String(state.phase));

  useEffect(() => {
    if (state.log.length <= logCursor.current) return;
    const fresh = state.log.slice(logCursor.current);
    logCursor.current = state.log.length;
    // 전투/판정 중에는 CombatScreen·DiceRollCard가 이미 연출을 맡는다 —
    // 커서만 밀어 두고 큐는 세우지 않는다 (매 턴 오버레이가 뜨는 것을 막는다).
    if (inCombat || state.phase === "diceResult") return;
    setQueue(
      buildScript(
        fresh.map((entry) => ({
          day: entry.day,
          key: `trpg:${entry.key}`,
          params: resolveLogParams(entry, state, t),
        })),
        t,
      ),
    );
    // t 는 언어가 바뀔 때만 바뀐다 — 로그 길이 변화에만 반응시킨다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.log]);

  const drainQueue = useCallback(() => setQueue([]), []);

  // ── 사이드 패널 ──
  const intelEntries = useMemo<IntelPanelEntry[]>(() => {
    if (!player || !playerServant || !state.intel) return [];
    return state.factions
      .filter((f) => f.id !== player.id)
      .map((enemy) => {
        const intel = getIntel(state.intel!, player.id, enemy.id);
        const servant = state.servantMap[enemy.servantId] ?? null;
        const bonus = infoBonus(intel);
        const entry: IntelPanelEntry = {
          factionId: enemy.id,
          servant,
          intel,
          fogLevel: fogLevelView(intel, servant !== null),
          winrate: servant
            ? displayWinRate(estimateWinRate(playerServant, servant, bonus), intel)
            : { kind: "unknown" },
        };
        if (intel.lastKnownNode) {
          entry.lastSeenLabel = `${intel.lastKnownDay ?? "?"}${t("panels.chronicle.dayUnit")} · ${nodeLabel(intel.lastKnownNode, t)}`;
        }
        return entry;
      });
  }, [state.factions, state.intel, state.servantMap, player, playerServant, t]);

  const chronicleEntries = useMemo<ChroniclePanelEntry[]>(
    () =>
      state.log.slice(-120).map((entry, i) => ({
        id: `${entry.day}-${entry.segment}-${i}-${entry.key}`,
        day: entry.day,
        segment: t(`segment.${entry.segment}`),
        text: t(entry.key, resolveLogParams(entry, state, t)),
        kind: entry.key.startsWith("log.combat")
          ? ("combat" as const)
          : entry.key.startsWith("log.war.")
            ? ("normal" as const)
            : ("system" as const),
      })),
    [state, t],
  );

  const [rightTab, setRightTab] = useState<"intel" | "chronicle">("chronicle");

  const left = player && playerServant ? <ServantPanel servant={playerServant} faction={player} /> : null;

  const right = (
    <div className="flex flex-col gap-3 h-full">
      <div className="flex" style={{ borderBottom: "1px solid var(--color-line)" }}>
        {(["chronicle", "intel"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setRightTab(tab)}
            className="flex-1 text-xs py-2 cursor-pointer"
            style={{ color: rightTab === tab ? "var(--color-gold)" : "var(--color-ink-dim)" }}
          >
            {t(`panels.${tab === "chronicle" ? "chronicle" : "intel"}.title`)}
          </button>
        ))}
      </div>
      {rightTab === "intel" ? (
        <IntelPanel entries={intelEntries} />
      ) : (
        <div style={{ flex: 1, minHeight: "200px" }}>
          <ChroniclePanel entries={chronicleEntries} />
        </div>
      )}
    </div>
  );

  return (
    <PortraitStage left={left} right={right}>
      <div className="relative w-full" style={{ minHeight: "100dvh" }}>
        <PhaseView game={game} onExit={onExit} />

        {queue.length > 0 && (
          <div
            className="absolute inset-0"
            style={{ zIndex: 40, background: "rgba(10, 10, 15, 0.72)" }}
          >
            <ScriptRunner queue={queue} onDrained={drainQueue} />
            <button
              type="button"
              onClick={drainQueue}
              className="absolute text-[11px] px-2 py-1 rounded cursor-pointer"
              style={{
                top: "0.75rem",
                left: "0.75rem",
                zIndex: 50,
                border: "1px solid var(--color-line)",
                color: "var(--color-ink-dim)",
                background: "rgba(18, 18, 26, 0.85)",
              }}
            >
              {t("game.script.skipAll")}
            </button>
          </div>
        )}
      </div>
    </PortraitStage>
  );
}

// ─────────────────────────────── 페이즈 분기 ───────────────────────────────

interface PhaseViewProps {
  game: ReturnType<typeof useGame>;
  onExit: () => void;
}

function PhaseView({ game, onExit }: PhaseViewProps) {
  const { state } = game;
  const { t } = useTranslation("trpg");
  const player = playerFaction(state);

  if (!player) {
    return <p className="p-6 text-sm">{t("game.error.noPlayer")}</p>;
  }

  switch (state.phase) {
    case "intro":
      return <IntroView onStart={game.endSegment} />;

    case "dayActions":
    case "nightActions":
      return <OverworldView game={game} player={player} />;

    case "diceResult":
      // 전투 중 판정은 전투 화면 안에서 굴린다 (CombatScreen 이 pendingRoll 을 최우선 렌더한다) —
      // 그래야 거리/HP/상태이상 맥락을 잃지 않는다.
      if (state.combat && !state.combat.ended) {
        return (
          <CombatScreen
            state={state}
            onCommand={game.combatCommand}
            onNpResponse={game.npResponse}
            onConfirmRoll={game.confirmRoll}
            onRerollDice={game.rerollDice}
            onAdvance={game.advancePhase}
            onCloseCombat={game.closeCombat}
          />
        );
      }
      return state.pendingRoll ? (
        <div className="p-4">
          <DiceRollCard
            record={state.pendingRoll.record}
            isPlayer={state.pendingRoll.record.actorFactionId === player.id}
            rerollsUsed={state.pendingRoll.rerollsUsed}
            fateSetting={state.fate.setting}
            onConfirm={game.confirmRoll}
            onReroll={game.rerollDice}
          />
        </div>
      ) : null;

    case "encounterPrompt":
      return <EncounterView game={game} player={player} />;

    case "combatIntro":
    case "combatActionSelect":
    case "combatTurnResolve":
    case "npResponsePrompt":
    case "combatEnd":
      return (
        <CombatScreen
          state={state}
          onCommand={game.combatCommand}
          onNpResponse={game.npResponse}
          onConfirmRoll={game.confirmRoll}
          onRerollDice={game.rerollDice}
          onAdvance={game.advancePhase}
          onCloseCombat={game.closeCombat}
        />
      );

    case "beheadPrompt":
      return (
        <DecisionCard
          titleKey="game.behead.title"
          bodyKey="game.behead.body"
          seals={player.commandSeals}
          acceptKey="game.behead.useSeal"
          declineKey="game.behead.refuse"
          onDecide={game.beheadDecision}
        />
      );

    case "betrayalPrompt":
      return (
        <DecisionCard
          titleKey="game.betrayal.title"
          bodyKey="game.betrayal.body"
          seals={player.commandSeals}
          acceptKey="game.betrayal.useSeal"
          declineKey="game.betrayal.accept"
          onDecide={game.betrayalDecision}
        />
      );

    case "manaSupplyPrompt": {
      const servant = state.servantMap[player.servantId];
      if (!servant) return null;
      return (
        <div className="p-4">
          <SupplyPanel
            faction={player}
            servant={servant}
            apLeft={state.ap}
            onSupply={game.manaSupply}
            onSkip={game.skipManaSupply}
          />
        </div>
      );
    }

    case "nightEnd":
      return <NightEndView game={game} />;

    case "grailWish":
      return <WishView onConfirm={game.setWish} />;

    case "memoir":
      return <MemoirView game={game} onExit={onExit} />;

    case "gameOver":
      return <GameOverView game={game} onExit={onExit} />;

    default:
      return null;
  }
}

// ─────────────────────────────── intro ───────────────────────────────

const INTRO_LINE_KEYS = ["game.intro.l1", "game.intro.l2", "game.intro.l3"];

function IntroView({ onStart }: { onStart: () => void }) {
  const { t } = useTranslation("trpg");
  return (
    <div className="w-full min-h-dvh flex flex-col items-center justify-center gap-6 px-6 text-center">
      <div className="flex flex-col gap-4">
        {INTRO_LINE_KEYS.map((key) => (
          <p key={key} className="script-text-normal text-[15px] leading-relaxed">
            {t(key)}
          </p>
        ))}
      </div>
      <button
        type="button"
        onClick={onStart}
        className="mt-4 px-6 py-3 rounded cursor-pointer text-sm"
        style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
      >
        {t("game.intro.begin")}
      </button>
    </div>
  );
}

// ─────────────────────────────── 오버월드 (낮/밤) ───────────────────────────────

interface OverworldProps {
  game: ReturnType<typeof useGame>;
  player: FactionState;
}

function OverworldView({ game, player }: OverworldProps) {
  const { state } = game;
  const t = useTranslate();
  const isDay = state.segment === "day";

  const [moveTarget, setMoveTarget] = useState<"servant" | "master">(isDay ? "master" : "servant");
  const [researchOpen, setResearchOpen] = useState(false);
  const [supplyOpen, setSupplyOpen] = useState(false);

  // 낮=마스터 / 밤=서번트가 기본 행동 주체 (MAP-11)
  useEffect(() => {
    setMoveTarget(isDay ? "master" : "servant");
    setResearchOpen(false);
    setSupplyOpen(false);
  }, [isDay, state.day]);

  const from = moveTarget === "servant" ? player.servantNode : player.masterNode;
  const canCrossRiver = state.ap >= AP_COSTS.moveCrossRiver;
  // AP 로 실제 갈 수 있는 곳만 탭 가능하게 남긴다 — 누르면 조용히 거부되는 노드를 만들지 않는다.
  // (구역 내부 이동은 0 AP 라 언제나 열려 있다)
  const selectableNodes = useMemo(
    () =>
      reachableNodes(from, { crossRiver: canCrossRiver }).filter(
        (node) => moveCost(from, node) <= state.ap,
      ),
    [from, canCrossRiver, state.ap],
  );

  const enemyMarkers = useMemo<MapEnemyMarker[]>(() => {
    if (!state.intel) return [];
    const out: MapEnemyMarker[] = [];
    for (const faction of state.factions) {
      if (faction.id === player.id || !faction.servantAlive) continue;
      const intel = getIntel(state.intel, player.id, faction.id);
      if (!intel.lastKnownNode) continue;
      out.push({
        factionId: faction.id,
        node: intel.lastKnownNode,
        ghost: intel.lastKnownDay !== state.day,
      });
    }
    return out;
  }, [state.intel, state.factions, state.day, player.id]);

  const handleNodeSelect = (node: NodeId) => {
    if (moveTarget === "servant") game.moveServant(player.id, node);
    else game.moveMaster(player.id, node);
  };

  const runtime = mapRuntime(state);
  const servant = state.servantMap[player.servantId];

  const leylineHere = leylineLevel(runtime, player.servantNode);
  const alreadyOccupied = runtime.leylineOccupants[player.servantNode] === player.id;
  const canOccupy =
    leylineHere > 0 && !alreadyOccupied && state.ap >= AP_COSTS.occupyLeyline && player.servantAlive;

  const investigateNodeId = moveTarget === "servant" ? player.servantNode : player.masterNode;
  const canScout = canInvestigate(state, investigateNodeId) && state.ap >= AP_COSTS.scout;

  const enemies = state.factions.filter((f) => f.id !== player.id && f.servantAlive);

  return (
    <div className="w-full flex flex-col gap-3 pb-6">
      {/* 헤더 — 일차 / 낮밤 / AP */}
      <div
        className="flex items-center justify-between px-4 py-2.5"
        style={{ borderBottom: "1px solid var(--color-line)" }}
      >
        <span className="text-sm" style={{ color: "var(--color-gold)" }}>
          {t("game.header.day", { day: state.day, max: MAX_DAYS })} ·{" "}
          {t(`segment.${state.segment}`)}
        </span>
        <span className="text-xs font-mono" style={{ color: "var(--color-ink-dim)" }}>
          {t("game.header.ap", { ap: state.ap, max: AP_PER_SEGMENT })}
        </span>
      </div>

      <MapViewport
        segment={state.segment}
        playerServantNode={player.servantNode}
        playerMasterNode={player.masterNode}
        enemyMarkers={enemyMarkers}
        selectableNodes={selectableNodes}
        onNodeSelect={handleNodeSelect}
      />

      <div className="px-4 flex flex-col gap-3">
        {/* 이동 주체 토글 */}
        <div>
          <SectionTitle>{t("game.move.title")}</SectionTitle>
          <div className="flex gap-2">
            {(["servant", "master"] as const).map((target) => (
              <button
                key={target}
                type="button"
                onClick={() => setMoveTarget(target)}
                disabled={target === "servant" ? !player.servantAlive : !player.masterAlive}
                className="flex-1 text-xs py-1.5 rounded cursor-pointer disabled:opacity-35"
                style={{
                  border: `1px solid ${moveTarget === target ? "var(--color-gold-dim)" : "var(--color-line)"}`,
                  color: moveTarget === target ? "var(--color-gold)" : "var(--color-ink-dim)",
                }}
              >
                {t(`game.move.${target}`)}
              </button>
            ))}
          </div>
          <p className="mt-1 text-[11px]" style={{ color: "var(--color-ink-dim)" }}>
            {t("game.move.current", { node: nodeLabel(from, t) })}
          </p>
        </div>

        {/* 의도 */}
        <div>
          <SectionTitle>{t("intent.title")}</SectionTitle>
          <div className="flex gap-2">
            {INTENTS.map((intent) => (
              <button
                key={intent}
                type="button"
                onClick={() => game.setIntent(intent)}
                className="flex-1 text-xs py-1.5 rounded cursor-pointer"
                style={{
                  border: `1px solid ${player.intent === intent ? "var(--color-gold-dim)" : "var(--color-line)"}`,
                  color: player.intent === intent ? "var(--color-gold)" : "var(--color-ink-dim)",
                }}
              >
                {t(`intent.${intent}`)}
              </button>
            ))}
          </div>
        </div>

        {/* 행동 */}
        <div>
          <SectionTitle>{t("game.actions.title")}</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            <ActionButton
              label={t("game.actions.scout")}
              hint={`${AP_COSTS.scout}AP`}
              disabled={!canScout}
              onClick={() => game.investigateNode(player.id, investigateNodeId)}
            />
            <ActionButton
              label={t("game.actions.occupyLeyline")}
              hint={`${AP_COSTS.occupyLeyline}AP`}
              disabled={!canOccupy}
              onClick={() => game.occupyLeyline(player.id, player.servantNode)}
            />

            {isDay ? (
              <>
                <ActionButton
                  label={t("game.actions.research")}
                  hint={`${AP_COSTS.research}AP`}
                  disabled={
                    !player.masterAlive || state.ap < AP_COSTS.research || enemies.length === 0
                  }
                  onClick={() => setResearchOpen((v) => !v)}
                />
                <ActionButton
                  label={t("game.actions.workshopFortify")}
                  hint={`${AP_COSTS.workshopFortify}AP`}
                  disabled={!player.masterAlive || state.ap < AP_COSTS.workshopFortify}
                  onClick={game.workshopFortify}
                />
              </>
            ) : (
              <>
                <ActionButton
                  label={t("game.actions.ambush")}
                  hint={`${AP_COSTS.ambush}AP`}
                  disabled={!player.servantAlive || state.ap < AP_COSTS.ambush}
                  onClick={game.ambush}
                />
                <ActionButton
                  label={t("game.actions.territory")}
                  hint={`${AP_COSTS.territory}AP`}
                  disabled={!player.servantAlive || state.ap < AP_COSTS.territory}
                  onClick={game.buildTerritory}
                />
                <ActionButton
                  label={t("game.actions.supply")}
                  hint={`${AP_COSTS.supply}AP+`}
                  disabled={state.ap < AP_COSTS.supply}
                  onClick={() => setSupplyOpen((v) => !v)}
                />
              </>
            )}
          </div>
        </div>

        {/* 문헌조사 대상 선택 */}
        {isDay && researchOpen && (
          <div>
            <SectionTitle>{t("game.actions.researchTarget")}</SectionTitle>
            <div className="flex flex-wrap gap-2">
              {enemies.map((enemy) => {
                const intel = state.intel ? getIntel(state.intel, player.id, enemy.id) : null;
                const known = intel?.trueNameKnown ?? false;
                const enemyServant = state.servantMap[enemy.servantId];
                return (
                  <button
                    key={enemy.id}
                    type="button"
                    onClick={() => {
                      setResearchOpen(false);
                      game.research(enemy.id);
                    }}
                    className="text-xs px-3 py-1.5 rounded cursor-pointer"
                    style={{ border: "1px solid var(--color-line)", color: "var(--color-ink)" }}
                  >
                    {known && enemyServant ? enemyServant.name : t("game.actions.unknownTarget", { n: enemy.id })}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 마력 공급 */}
        {!isDay && supplyOpen && servant && (
          <SupplyPanel
            faction={player}
            servant={servant}
            apLeft={state.ap}
            onSupply={(method: SupplyMethod, input: number) => {
              setSupplyOpen(false);
              game.manaSupply(method, input);
            }}
            onSkip={() => setSupplyOpen(false)}
          />
        )}

        <button
          type="button"
          onClick={game.endSegment}
          className="mt-2 w-full py-3 rounded cursor-pointer text-sm"
          style={{
            border: "1px solid var(--color-gold-dim)",
            color: "var(--color-gold)",
            background: "rgba(201, 169, 97, 0.05)",
          }}
        >
          {t(isDay ? "game.endSegment.day" : "game.endSegment.night")}
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────── 조우 ───────────────────────────────

function EncounterView({ game, player }: OverworldProps) {
  const { state } = game;
  const t = useTranslate();
  const [distance, setDistance] = useState<Distance>(2);

  const ops = opsOf(state);
  const encounter = ops.pendingEncounters[0];
  if (!encounter) {
    return (
      <div className="p-6">
        <button
          type="button"
          onClick={game.endSegment}
          className="w-full py-3 rounded cursor-pointer text-sm"
          style={{ border: "1px solid var(--color-line)", color: "var(--color-ink)" }}
        >
          {t("game.encounter.continue")}
        </button>
      </div>
    );
  }

  const enemy = factionById(state, encounter.enemyFactionId);
  const enemyServant = enemy ? state.servantMap[enemy.servantId] : undefined;
  const intel = state.intel && enemy ? getIntel(state.intel, player.id, enemy.id) : null;
  const revealed = intel?.trueNameKnown ?? false;

  return (
    <div className="w-full min-h-dvh flex flex-col items-center justify-center gap-5 px-6">
      <p className="text-xs tracking-[0.25em] uppercase" style={{ color: "var(--color-crimson)" }}>
        {t("game.encounter.title")}
      </p>

      <div
        className="w-full rounded p-4 flex flex-col gap-2"
        style={{ border: "1px solid var(--color-line)", background: "var(--color-surface)" }}
      >
        <p className="text-lg" style={{ color: "var(--color-ink)" }}>
          {revealed && enemyServant ? enemyServant.name : t("combat.screen.unknownServant")}
        </p>
        <p className="text-xs" style={{ color: "var(--color-ink-dim)" }}>
          {t(`game.encounter.kind.${encounter.kind}`)} · {nodeLabel(encounter.node, t)}
        </p>
      </div>

      {encounter.chooser === "player" && (
        <div className="w-full">
          <SectionTitle>{t("game.encounter.pickDistance")}</SectionTitle>
          <div className="flex gap-1.5">
            {DISTANCES.map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setDistance(d)}
                className="flex-1 text-xs py-2 rounded cursor-pointer font-mono"
                style={{
                  border: `1px solid ${distance === d ? "var(--color-gold-dim)" : "var(--color-line)"}`,
                  color: distance === d ? "var(--color-gold)" : "var(--color-ink-dim)",
                }}
              >
                {d}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="w-full flex flex-col gap-2">
        <button
          type="button"
          onClick={() =>
            game.acceptEncounter(0, encounter.chooser === "player" ? distance : undefined)
          }
          className="w-full py-3 rounded cursor-pointer text-sm"
          style={{ border: "1px solid var(--color-crimson)", color: "var(--color-ink)" }}
        >
          {t("game.encounter.fight")}
        </button>
        <button
          type="button"
          disabled={!encounter.canDecline}
          onClick={() => game.declineEncounter(0)}
          className="w-full py-3 rounded cursor-pointer text-sm disabled:opacity-35 disabled:cursor-not-allowed"
          style={{ border: "1px solid var(--color-line)", color: "var(--color-ink-dim)" }}
        >
          {encounter.canDecline ? t("game.encounter.flee") : t("game.encounter.cannotFlee")}
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────── 결단 카드 (참수 / 배신) ───────────────────────────────

interface DecisionCardProps {
  titleKey: string;
  bodyKey: string;
  seals: number;
  acceptKey: string;
  declineKey: string;
  onDecide: (useSeal: boolean) => void;
}

function DecisionCard({
  titleKey,
  bodyKey,
  seals,
  acceptKey,
  declineKey,
  onDecide,
}: DecisionCardProps) {
  const { t } = useTranslation("trpg");
  return (
    <div className="w-full min-h-dvh flex flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="text-sm tracking-[0.25em] uppercase" style={{ color: "var(--color-crimson)" }}>
        {t(titleKey)}
      </p>
      <p className="text-[15px] leading-relaxed" style={{ color: "var(--color-ink)" }}>
        {t(bodyKey)}
      </p>
      <p className="text-xs font-mono" style={{ color: "var(--color-ink-dim)" }}>
        {t("game.seals.remaining", { count: seals })}
      </p>
      <div className="w-full flex flex-col gap-2">
        <button
          type="button"
          disabled={seals <= 0}
          onClick={() => onDecide(true)}
          className="w-full py-3 rounded cursor-pointer text-sm disabled:opacity-35 disabled:cursor-not-allowed"
          style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
        >
          {t(acceptKey)}
        </button>
        <button
          type="button"
          onClick={() => onDecide(false)}
          className="w-full py-3 rounded cursor-pointer text-sm"
          style={{ border: "1px solid var(--color-line)", color: "var(--color-ink-dim)" }}
        >
          {t(declineKey)}
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────── 밤 종료 ───────────────────────────────

function NightEndView({ game }: { game: ReturnType<typeof useGame> }) {
  const { state } = game;
  const t = useTranslate();
  const ops = opsOf(state);
  const tonight = state.log.filter((e) => e.day === state.day && e.segment === "night");

  return (
    <div className="w-full min-h-dvh flex flex-col items-center justify-center gap-5 px-6">
      <p className="text-sm tracking-[0.25em] uppercase" style={{ color: "var(--color-gold)" }}>
        {t("game.nightEnd.title", { day: state.day })}
      </p>

      <div className="w-full flex flex-col gap-1.5 max-h-[40dvh] overflow-y-auto">
        {ops.nightEvents === 0 && (
          <p className="script-text-stealth_fade text-sm text-center">{t("game.nightEnd.quiet")}</p>
        )}
        {tonight.slice(-8).map((entry, i) => (
          <p key={i} className="text-[13px]" style={{ color: "var(--color-ink-dim)" }}>
            {t(entry.key, resolveLogParams(entry, state, t))}
          </p>
        ))}
      </div>

      <button
        type="button"
        onClick={game.endSegment}
        className="w-full py-3 rounded cursor-pointer text-sm"
        style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
      >
        {t("game.nightEnd.dawn")}
      </button>
    </div>
  );
}

// ─────────────────────────────── 소원 ───────────────────────────────

function WishView({ onConfirm }: { onConfirm: (wish: string) => void }) {
  const { t } = useTranslation("trpg");
  const [wish, setWish] = useState("");

  return (
    <div className="w-full min-h-dvh flex flex-col items-center justify-center gap-5 px-6 text-center">
      <p className="text-sm tracking-[0.25em] uppercase" style={{ color: "var(--color-gold)" }}>
        {t("game.wish.title")}
      </p>
      <p className="text-[15px] leading-relaxed" style={{ color: "var(--color-ink)" }}>
        {t("game.wish.body")}
      </p>
      <textarea
        value={wish}
        onChange={(e) => setWish(e.target.value)}
        rows={3}
        placeholder={t("game.wish.placeholder")}
        className="w-full rounded p-3 text-sm"
        style={{
          border: "1px solid var(--color-line)",
          background: "var(--color-surface)",
          color: "var(--color-ink)",
          fontFamily: "var(--font-body)",
        }}
      />
      <button
        type="button"
        onClick={() => onConfirm(wish.trim())}
        className="w-full py-3 rounded cursor-pointer text-sm"
        style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
      >
        {t("game.wish.confirm")}
      </button>
    </div>
  );
}

// ─────────────────────────────── 기록서 ───────────────────────────────

function MemoirView({ game, onExit }: { game: ReturnType<typeof useGame>; onExit: () => void }) {
  const { state } = game;
  const t = useTranslate();

  const view = useMemo(() => toMemoirView(buildMemoirData(state), state, t), [state, t]);

  const handleCopy = () => {
    if (typeof navigator === "undefined" || !navigator.clipboard) return;
    void navigator.clipboard.writeText(memoirToPlainText(view));
  };

  return (
    <MemoirScreen
      header={view.header}
      lines={view.lines}
      onRestart={() => {
        game.advancePhase();
        onExit();
      }}
      onCopyText={handleCopy}
    />
  );
}

// ─────────────────────────────── 종료 ───────────────────────────────

function GameOverView({ game, onExit }: { game: ReturnType<typeof useGame>; onExit: () => void }) {
  const { state } = game;
  const { t } = useTranslation("trpg");
  const ops = opsOf(state);
  const [showMemoir, setShowMemoir] = useState(false);

  if (showMemoir) return <MemoirView game={game} onExit={onExit} />;

  return (
    <div className="w-full min-h-dvh flex flex-col items-center justify-center gap-6 px-6 text-center">
      <p
        className="text-2xl"
        style={{ color: ops.outcome === "victory" ? "var(--color-gold)" : "var(--color-crimson)" }}
      >
        {t(ops.outcome === "victory" ? "gameOver.victory" : "gameOver.defeat")}
      </p>
      <p className="text-sm" style={{ color: "var(--color-ink-dim)" }}>
        {t("game.over.days", { day: state.day })}
      </p>
      <div className="w-full flex flex-col gap-2">
        <button
          type="button"
          onClick={() => setShowMemoir(true)}
          className="w-full py-3 rounded cursor-pointer text-sm"
          style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
        >
          {t("game.over.openMemoir")}
        </button>
        <button
          type="button"
          onClick={onExit}
          className="w-full py-3 rounded cursor-pointer text-sm"
          style={{ border: "1px solid var(--color-line)", color: "var(--color-ink-dim)" }}
        >
          {t("game.over.newWar")}
        </button>
      </div>
    </div>
  );
}
