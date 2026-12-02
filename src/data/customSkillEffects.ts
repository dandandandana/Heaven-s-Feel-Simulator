import { CLASS_COLORS } from "./types";
import type { CustomBattleEffect, ServantClass } from "./types";

export const MAX_CUSTOM_BATTLE_EFFECTS = 3;
export const CUSTOM_BATTLE_EFFECT_LIMITS = {
  score: { min: -10, max: 10 },
  winRate: { min: -30, max: 30 },
  chance: { min: 1, max: 100 },
} as const;

function isIntegerInRange(value: unknown, { min, max }: { min: number; max: number }): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isServantClass(value: unknown): value is ServantClass {
  return typeof value === "string" && Object.hasOwn(CLASS_COLORS, value);
}

export function normalizeCustomBattleEffects(value: unknown): CustomBattleEffect[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.length > MAX_CUSTOM_BATTLE_EFFECTS) {
    throw new Error("invalid", { cause: "battleEffects" });
  }

  return Array.from(value, (entry: unknown, index) => {
    const invalid = (field?: string) => new Error("invalid", {
      cause: `battleEffects[${index}]${field ? `.${field}` : ""}`,
    });
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) throw invalid();
    const { trigger, targetClass, target, kind, amount, chance } = entry as Record<string, unknown>;
    if (trigger !== "always" && trigger !== "hunt" && trigger !== "guard" && trigger !== "versusClass") {
      throw invalid("trigger");
    }
    if (target !== "self" && target !== "opponent") throw invalid("target");
    if (kind !== "score" && kind !== "winRate") throw invalid("kind");
    if (!isIntegerInRange(amount, CUSTOM_BATTLE_EFFECT_LIMITS[kind]) || amount === 0) throw invalid("amount");
    if (!isIntegerInRange(chance, CUSTOM_BATTLE_EFFECT_LIMITS.chance)) throw invalid("chance");
    if ((trigger === "versusClass" || targetClass !== undefined) && !isServantClass(targetClass)) {
      throw invalid("targetClass");
    }

    const effect: CustomBattleEffect = { trigger, target, kind, amount, chance };
    if (isServantClass(targetClass)) effect.targetClass = targetClass;
    return effect;
  });
}
