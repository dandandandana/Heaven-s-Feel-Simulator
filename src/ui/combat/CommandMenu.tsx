import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { CombatCommand, CombatState, DistanceMove, Stance } from "../../core/combatTypes";

export interface CommandOption {
  command: CombatCommand;
  enabled: boolean;
  reasonKey?: string;
}

export interface CommandMenuProps {
  combat: CombatState;
  availableCommands: CommandOption[];
  onCommand: (c: CombatCommand) => void;
}

const MOVE_ORDER: DistanceMove[] = ["advance", "hold", "retreat"];
const STANCE_ORDER: Stance[] = ["offense", "harass", "observe"];

function isAttack(
  option: CommandOption,
): option is CommandOption & { command: Extract<CombatCommand, { kind: "attack" }> } {
  return option.command.kind === "attack";
}

function isStance(
  option: CommandOption,
): option is CommandOption & { command: Extract<CombatCommand, { kind: "stance" }> } {
  return option.command.kind === "stance";
}

function find(options: CommandOption[], kind: CombatCommand["kind"]): CommandOption | undefined {
  return options.find((o) => o.command.kind === kind);
}

// CBT-15 턴 행동 커맨드 메뉴. 공격은 "트리거 버튼 + 3-way 이동 세그먼트"로 단순화하고,
// 결단(보구 개방/이탈/영주 탈출/제안)은 별도 그룹으로 묶는다. 순수 프레젠테이션 —
// enabled/reasonKey는 전부 상위(통합 태스크)가 core/systems 판정 결과로 채워 넣는다.
export default function CommandMenu({ combat, availableCommands, onCommand }: CommandMenuProps) {
  const { t } = useTranslation("trpg");
  const [selectedMove, setSelectedMove] = useState<DistanceMove>("hold");

  const attackEntries = availableCommands.filter(isAttack);
  const currentAttack = attackEntries.find((e) => e.command.move === selectedMove);
  const evadeEntry = find(availableCommands, "evade");
  const stanceEntries = availableCommands.filter(isStance);
  const npUnveilEntry = find(availableCommands, "npUnveil");
  const disengageEntry = find(availableCommands, "disengage");
  const sealEscapeEntry = find(availableCommands, "sealEscape");
  const proposeEntry = find(availableCommands, "propose");

  return (
    <div className="command-menu">
      <div className="command-menu-section">
        <p className="command-menu-section-title">{t("combat.command.title.attack")}</p>
        <div className="command-menu-row">
          <button
            type="button"
            className="command-menu-btn command-menu-btn-primary"
            disabled={!currentAttack?.enabled}
            onClick={() => currentAttack?.enabled && onCommand(currentAttack.command)}
          >
            {t("combat.command.title.attack")}
          </button>
          <div className="command-menu-move-toggle">
            {MOVE_ORDER.map((move) => {
              const entry = attackEntries.find((e) => e.command.move === move);
              return (
                <button
                  key={move}
                  type="button"
                  className={
                    selectedMove === move
                      ? "command-menu-move-btn command-menu-move-btn-active"
                      : "command-menu-move-btn"
                  }
                  disabled={!entry?.enabled}
                  onClick={() => setSelectedMove(move)}
                >
                  {t(`combat.command.move.${move}`)}
                </button>
              );
            })}
          </div>
        </div>
        {!currentAttack?.enabled && currentAttack?.reasonKey && (
          <p className="command-menu-reason">{t(currentAttack.reasonKey)}</p>
        )}
      </div>

      <div className="command-menu-section">
        <button
          type="button"
          className="command-menu-btn"
          disabled={!evadeEntry?.enabled}
          onClick={() => evadeEntry?.enabled && onCommand(evadeEntry.command)}
        >
          {t("combat.command.title.evade")}
        </button>
        {!evadeEntry?.enabled && evadeEntry?.reasonKey && (
          <p className="command-menu-reason">{t(evadeEntry.reasonKey)}</p>
        )}
      </div>

      <div className="command-menu-section">
        <p className="command-menu-section-title">{t("combat.command.title.stance")}</p>
        <div className="command-menu-row">
          {STANCE_ORDER.map((stance) => {
            const entry = stanceEntries.find((e) => e.command.stance === stance);
            const active = combat.player.stance === stance;
            return (
              <button
                key={stance}
                type="button"
                className={
                  active ? "command-menu-stance-btn command-menu-stance-btn-active" : "command-menu-stance-btn"
                }
                disabled={!entry?.enabled}
                onClick={() => entry?.enabled && onCommand(entry.command)}
              >
                {t(`combat.command.stance.${stance}`)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="command-menu-section">
        <p className="command-menu-section-title">{t("combat.command.title.decision")}</p>
        <div className="command-menu-decision-group">
          {(
            [
              ["npUnveil", npUnveilEntry],
              ["disengage", disengageEntry],
              ["sealEscape", sealEscapeEntry],
              ["propose", proposeEntry],
            ] as const
          ).map(([key, entry]) => (
            <div key={key} className="command-menu-decision-item">
              <button
                type="button"
                className="command-menu-decision-btn"
                disabled={!entry?.enabled}
                onClick={() => entry?.enabled && onCommand(entry.command)}
              >
                {t(`combat.command.decision.${key}`)}
              </button>
              {!entry?.enabled && entry?.reasonKey && (
                <p className="command-menu-reason">{t(entry.reasonKey)}</p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
