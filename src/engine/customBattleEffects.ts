import { isCustomServant } from "../data/customServants";
import type { CustomBattleEffect, Servant, ServantClass } from "../data/types";
import type { Intent, SkillEffect } from "./types";

interface CustomBattleModifiers {
  applied: boolean;
  selfScore: number;
  opponentScore: number;
  winRatePoints: number;
}

const noModifiers: Readonly<CustomBattleModifiers> = { applied: false, selfScore: 0, opponentScore: 0, winRatePoints: 0 };
const effectKeys = { score: "trpg:customScoreEffect", winRate: "trpg:customWinRateEffect" } as const;

export function isCustomBattleEffectKey(key: string): boolean {
  return key === effectKeys.score || key === effectKeys.winRate;
}

function matchesTrigger(effect: CustomBattleEffect, intent: Intent, opponentClass: ServantClass): boolean {
  return effect.trigger === "always"
    || effect.trigger === intent
    || (effect.trigger === "versusClass" && effect.targetClass === opponentClass);
}

export function collectCustomBattleModifiers(
  servant: Servant, opponent: Servant, intent: Intent, skillEffects: SkillEffect[],
): Readonly<CustomBattleModifiers> {
  if (!isCustomServant(servant.id)) return noModifiers;

  const modifiers: CustomBattleModifiers = { ...noModifiers };
  for (const skill of [...servant.classSkills, ...servant.personalSkills]) {
    for (const effect of skill.battleEffects ?? []) {
      if (!matchesTrigger(effect, intent, opponent.class)) continue;
      if (effect.chance < 100 && Math.random() * 100 >= effect.chance) continue;

      modifiers.applied = true;
      const affectsSelf = effect.target === "self";
      const target = affectsSelf ? servant : opponent;
      if (effect.kind === "score") {
        if (affectsSelf) modifiers.selfScore += effect.amount;
        else modifiers.opponentScore += effect.amount;
      } else {
        const points = affectsSelf ? effect.amount : -effect.amount;
        modifiers.winRatePoints += points;
      }

      skillEffects.push({
        key: effectKeys[effect.kind],
        params: {
          name: servant.name, skill: skill.name, target: target.name,
          amount: effect.amount > 0 ? `+${effect.amount}` : String(effect.amount),
        },
        servantRefs: { name: servant.id, target: target.id },
      });
    }
  }
  return modifiers;
}
