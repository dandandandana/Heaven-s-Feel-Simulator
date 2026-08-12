import { useEffect, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { GameState } from "../../core/state";
import { factionById, playerFaction } from "../../core/state";
import type { CombatCommand, CombatState, DistanceMove, NpResponse } from "../../core/combatTypes";
import type { FactionState } from "../../core/factionTypes";
import type { Servant } from "../../data/types";
import { HP_MAX } from "../../data/config/combat";
import { validateCommand } from "../../core/reducer/combatReducer";
import { availableNpResponses } from "../../core/systems/combatMath";
import ScreenEffects, { type ScreenEffectsHandle } from "../../components/simulation/ScreenEffects";
import DiceRollCard from "./DiceRollCard";
import DistanceGauge from "./DistanceGauge";
import StatusIcons from "./StatusIcons";
import NpGaugeBar from "./NpGaugeBar";
import CommandMenu, { type CommandOption } from "./CommandMenu";
import NpResponseMenu, { type NpResponseOption } from "./NpResponseMenu";

export interface CombatScreenProps {
  state: GameState;
  /** T11 ScriptRunner 큐 (연출 오버레이) — 통합(T10)이 채운다. 이 화면 자체는 타입을 몰라도 된다. */
  scriptQueue?: unknown;
  onCommand: (c: CombatCommand) => void;
  onNpResponse: (c: NpResponse) => void;
  onConfirmRoll: () => void;
  onRerollDice: () => void;
  /** combatIntro / combatTurnResolve 를 다음 칸으로 (advancePhase). T10b 배선. */
  onAdvance?: () => void;
  /** combatEnd → 오버월드 복귀 (closeCombat). T10b 배선. */
  onCloseCombat?: () => void;
}

/**
 * CombatScreen이 실제로 그리는 데 필요한 최소 뷰 모델.
 * GameState 전체를 매 하위 컴포넌트에 흘려보내는 대신, 여기서 한 번만 파생해 둔다.
 *
 * T10b(통합): availableCommands/npResponseOptions 의 enabled/reasonKey 는 더 이상
 * 프레젠테이션 근사치가 아니라 **코어 정본**이다 —
 *   validateCommand()      (core/reducer/combatReducer)  → 커맨드 합법성 + 거부 사유 키
 *   availableNpResponses() (core/systems/combatMath)     → INFO-10 대응 게이트
 * 덕분에 "버튼은 눌리는데 리듀서가 조용히 거부" 하는 소프트락이 구조적으로 사라진다.
 */
interface CombatViewData {
  combat: CombatState;
  playerFaction: FactionState;
  playerServant: Servant;
  enemyFaction: FactionState;
  enemyServant: Servant | null;
  /** 진명이 아직 특정되지 않았다 (INFO-10) — 이름 표시와 방어/맞보구 잠금에 쓰인다 */
  enemyMasked: boolean;
  availableCommands: CommandOption[];
  npResponseOptions: NpResponseOption[];
}

const ATTACK_MOVES: DistanceMove[] = ["advance", "hold", "retreat"];

function buildCombatViewData(state: GameState): CombatViewData | null {
  const combat = state.combat;
  if (!combat) return null;

  const pFaction = playerFaction(state);
  const eFaction = factionById(state, combat.enemy.factionId);
  if (!pFaction || !eFaction) return null;

  const playerServant = state.servantMap[pFaction.servantId];
  const enemyServant = state.servantMap[eFaction.servantId] ?? null;
  if (!playerServant) return null;

  // 진명 인지 여부: intel 매트릭스가 배선돼 있으면 그것을, 아직 없으면(픽스처 등)
  // 적이 NP를 이미 개방했는지로 근사한다 (개방 시 전 진영에 진명 공개 — MANA-01).
  const trueNameKnown: boolean =
    state.intel?.[pFaction.id]?.[eFaction.id]?.trueNameKnown ?? combat.enemy.npUnveiled;

  // ── 커맨드 게이트 = 코어 정본 (validateCommand) ──
  const gate = (command: CombatCommand): CommandOption => {
    const verdict = validateCommand(state, command);
    return verdict.ok
      ? { command, enabled: true }
      : { command, enabled: false, reasonKey: verdict.reasonKey };
  };

  const availableCommands: CommandOption[] = [
    ...ATTACK_MOVES.map((move) => gate({ kind: "attack", move })),
    gate({ kind: "evade" }),
    gate({ kind: "stance", stance: "offense" }),
    gate({ kind: "stance", stance: "harass" }),
    gate({ kind: "stance", stance: "observe" }),
    gate({ kind: "npUnveil" }),
    gate({ kind: "disengage", move: "retreat" }),
    gate({ kind: "sealEscape" }),
    gate({ kind: "propose" }),
  ];

  // ── NP 대응 게이트 = 코어 정본 (availableNpResponses, INFO-10) ──
  const allowedResponses = new Set(availableNpResponses(state, "player"));
  const hasSeals = pFaction.commandSeals > 0;
  const npResponseOptions: NpResponseOption[] = (
    ["evade", "guard", "sealEscape", "disengage", "counterNp"] as const
  ).map((choice) => {
    if (allowedResponses.has(choice)) return { choice, enabled: true };
    const reasonKey =
      choice === "sealEscape" && !hasSeals
        ? "combat.npResponse.reason.noSeals"
        : choice === "counterNp" && trueNameKnown
          ? "combat.npResponse.reason.npNotFull"
          : "combat.npResponse.reason.trueNameUnknown";
    return { choice, enabled: false, reasonKey };
  });

  return {
    combat,
    playerFaction: pFaction,
    playerServant,
    enemyFaction: eFaction,
    enemyServant,
    enemyMasked: !trueNameKnown,
    availableCommands,
    npResponseOptions,
  };
}

// 전투 화면 조립 — 세로 스택: 적 스트립 → 거리 게이지 → 플레이어 스트립 → 상호작용 영역.
// 상호작용 영역은 phase/pendingRoll에 따라 DiceRollCard ⇄ NpResponseMenu ⇄ CommandMenu 중 하나.
export default function CombatScreen(props: CombatScreenProps) {
  const { state, onCommand, onNpResponse, onConfirmRoll, onRerollDice, onAdvance, onCloseCombat } =
    props;
  const { t } = useTranslation("trpg");
  const fxRef = useRef<ScreenEffectsHandle>(null);
  const prevHpRef = useRef<{ player: number; enemy: number } | null>(null);

  const view = useMemo(() => buildCombatViewData(state), [state]);

  useEffect(() => {
    if (!view) return;
    const prev = prevHpRef.current;
    if (prev && (view.combat.player.hp < prev.player || view.combat.enemy.hp < prev.enemy)) {
      fxRef.current?.shake();
    }
    prevHpRef.current = { player: view.combat.player.hp, enemy: view.combat.enemy.hp };
  }, [view]);

  if (!view) {
    return (
      <div className="combat-screen combat-screen-empty">
        <ScreenEffects ref={fxRef} />
        <p className="combat-waiting-hint">{t("combat.screen.noCombat")}</p>
      </div>
    );
  }

  const { combat, playerServant, enemyServant, enemyMasked, availableCommands, npResponseOptions } = view;
  const playerHpPct = Math.max(0, Math.min(100, (combat.player.hp / HP_MAX) * 100));
  const enemyHpPct = Math.max(0, Math.min(100, (combat.enemy.hp / HP_MAX) * 100));

  const pendingRoll = state.pendingRoll;
  const isPlayerRoll = pendingRoll ? pendingRoll.record.actorFactionId === view.playerFaction.id : false;

  return (
    <div className="combat-screen">
      <ScreenEffects ref={fxRef} />

      <div className="combat-strip combat-strip-enemy">
        <div className="combat-strip-header">
          {enemyServant?.imageUrl && !enemyMasked && (
            <img src={enemyServant.imageUrl} alt="" className="combat-portrait-thumb" />
          )}
          <span className="combat-name">
            {enemyMasked ? t("combat.screen.unknownServant") : (enemyServant?.name ?? "???")}
          </span>
        </div>
        <div className="combat-hp-bar">
          <div className="combat-hp-fill combat-hp-fill-crimson" style={{ width: `${enemyHpPct}%` }} />
        </div>
        <NpGaugeBar gauge={combat.enemy.npGauge} masked />
        <StatusIcons statuses={combat.enemy.statuses} />
      </div>

      <DistanceGauge
        distance={combat.distance}
        playerClass={playerServant.class}
        enemyClass={enemyServant?.class ?? playerServant.class}
        playerName={playerServant.name}
        enemyName={enemyServant?.name ?? "???"}
        enemyMasked={enemyMasked}
      />

      <div className="combat-strip combat-strip-player">
        <div className="combat-strip-header">
          <span className="combat-name">{playerServant.name}</span>
          <span className="combat-stance-badge">{t(`combat.command.stance.${combat.player.stance}`)}</span>
        </div>
        <div className="combat-hp-bar">
          <div className="combat-hp-fill combat-hp-fill-gold" style={{ width: `${playerHpPct}%` }} />
        </div>
        <NpGaugeBar gauge={combat.player.npGauge} masked={false} />
        <StatusIcons statuses={combat.player.statuses} />
      </div>

      <div className="combat-interaction-zone">
        {pendingRoll ? (
          <DiceRollCard
            record={pendingRoll.record}
            isPlayer={isPlayerRoll}
            rerollsUsed={pendingRoll.rerollsUsed}
            fateSetting={state.fate.setting}
            onConfirm={onConfirmRoll}
            onReroll={onRerollDice}
          />
        ) : state.phase === "npResponsePrompt" ? (
          <NpResponseMenu options={npResponseOptions} onChoose={onNpResponse} />
        ) : state.phase === "combatActionSelect" || state.phase === "combatIntro" ? (
          // combatIntro 도 커맨드를 받는다 (core: handleCombatAction 이 두 페이즈를 함께 허용).
          <CommandMenu combat={combat} availableCommands={availableCommands} onCommand={onCommand} />
        ) : state.phase === "combatEnd" ? (
          <button type="button" className="dice-btn-confirm" onClick={onCloseCombat}>
            {t("combat.screen.close")}
          </button>
        ) : onAdvance ? (
          <button type="button" className="dice-btn-confirm" onClick={onAdvance}>
            {t("combat.screen.advance")}
          </button>
        ) : (
          <p className="combat-waiting-hint">{t("combat.screen.waiting")}</p>
        )}
      </div>
    </div>
  );
}
