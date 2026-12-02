import i18n from "i18next";
import type { SkillPrefixes } from "../engine/types";

export const SKILL_PREFIXES: Record<string, SkillPrefixes> = {
  ko: {
    presenceConcealment: "기척 차단",
    magicResistance: "대 마력",
    itemConstruction: "도구작성",
    territoryCreation: "진지작성",
    riding: "기승",
    independentAction: "단독행동",
    independentManifestation: "단독현현",
    presenceDetection: "기척감지",
    madEnhancement: "광화",
    divinity: "신성",
  },
  en: {
    presenceConcealment: "Presence Concealment",
    magicResistance: "Magic Resistance",
    itemConstruction: "Item Construction",
    territoryCreation: "Territory Creation",
    riding: "Riding",
    independentAction: "Independent Action",
    independentManifestation: "Independent Manifestation",
    presenceDetection: "Presence Detection",
    madEnhancement: "Mad Enhancement",
    divinity: "Divinity",
  },
  ja: {
    presenceConcealment: "気配遮断",
    magicResistance: "対魔力",
    itemConstruction: "道具作成",
    territoryCreation: "陣地作成",
    riding: "騎乗",
    independentAction: "単独行動",
    independentManifestation: "単独顕現",
    presenceDetection: "気配感知",
    madEnhancement: "狂化",
    divinity: "神性",
  },
};

export function getSkillPrefixes(lang: string): SkillPrefixes {
  return SKILL_PREFIXES[lang] ?? SKILL_PREFIXES.ko;
}

const customSkillAliases: Record<keyof SkillPrefixes, string[]> = {
  presenceConcealment: ["气息遮断", "气息阻断"],
  magicResistance: ["对魔力", "抗魔力"],
  itemConstruction: ["道具作成", "道具制作", "道具制造"],
  territoryCreation: ["阵地建造", "阵地作成", "阵地制作"],
  riding: ["骑乘", "Riding Skill"],
  independentAction: ["单独行动", "独立行动"],
  independentManifestation: ["单独显现", "独立显现"],
  presenceDetection: ["气息感知", "气息探知"],
  madEnhancement: ["狂化"],
  divinity: ["神性"],
};

const customPrefixes = new Map<string, string[]>();
for (const key of Object.keys(customSkillAliases) as (keyof SkillPrefixes)[]) {
  const aliases = [...customSkillAliases[key], ...Object.values(SKILL_PREFIXES).map((language) => language[key])];
  for (const alias of aliases) customPrefixes.set(alias, aliases);
}

export function getCustomSkillPrefixes(prefix: string): readonly string[] {
  return customPrefixes.get(prefix) ?? [prefix];
}

// A war keeps the skill names its cards had at summon time, even if the UI changes language.
let warSkillLanguage: string | undefined;

export function setWarSkillLanguage(lang?: string): void {
  warSkillLanguage = lang;
}

export function getWarSkillPrefixes(): SkillPrefixes {
  return getSkillPrefixes(warSkillLanguage ?? i18n.language);
}
