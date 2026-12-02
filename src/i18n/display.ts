import i18n from "i18next";
import type { ServantClass } from "../data/types";

const chineseClasses: Record<ServantClass, string> = {
  Saber: "剑士", Archer: "弓兵", Lancer: "枪兵", Rider: "骑兵",
  Caster: "魔术师", Assassin: "暗匿者", Berserker: "狂战士",
  Ruler: "裁定者", Avenger: "复仇者", MoonCancer: "月之癌",
  AlterEgo: "他人格", Foreigner: "降临者", Pretender: "身披角色者", Shielder: "盾兵",
};

/** Class identifiers also drive combat, filtering and remote ranking records. */
export function classLabel(value: string, lang = i18n.language): string {
  return lang === "zh-CN" && Object.hasOwn(chineseClasses, value)
    ? chineseClasses[value as ServantClass]
    : value;
}
