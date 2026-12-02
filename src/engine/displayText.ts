import i18n from "i18next";
import type { Servant } from "../data/types";
import { getChineseServant } from "../data/zhServants";
import { classLabel } from "../i18n/display";
import { TILE_NAMES } from "./map";
import { localizeManaSupplyNarration, RESULT_LABELS_ZH } from "./manaSupply";
import { chineseIntentLabel, localizeTrpgMessage } from "./trpgNarrativeText";
import type { LogEntry, SkillEffect, TileId } from "./types";

const traitLabels: Record<string, string> = {
  artoria: "亚瑟",
  brynhild_beloved: "布伦希尔德所爱之人",
  demon: "魔性",
  divine: "神性",
  dragon: "龙",
  female: "女性",
  humanoid: "人型",
  king: "王",
  male: "男性",
  roman: "罗马",
  saberface: "阿尔托莉雅脸",
  servant: "从者",
};

const commandSealLabels: Record<string, string> = {
  boost: "战力强化",
  escape: "强制撤退",
  npFullPower: "全力解放宝具",
  madControl: "压制狂化",
  forceCommand: "强制控制从者",
};

export function displayServant(servant: Servant, lang = i18n.language): Servant {
  return lang === "zh-CN" ? getChineseServant(servant) : servant;
}

export function displayIntent(intent: string): string {
  return chineseIntentLabel(intent);
}

function localizeReferences(
  params: Record<string, string>,
  refs: Record<string, number> | undefined,
  findServant: (id: number) => Servant | undefined,
): Record<string, string> {
  const displayed = { ...params };
  for (const [key, id] of Object.entries(refs ?? {})) {
    const servant = findServant(id);
    if (servant && Object.hasOwn(displayed, key)) {
      displayed[key] = getChineseServant(servant).name;
    }
  }
  return displayed;
}

export function localizeSkillEffectParams(
  effect: SkillEffect,
  findServant: (id: number) => Servant | undefined,
  lang = i18n.language,
): Record<string, string> {
  if (lang !== "zh-CN") return effect.params;
  const params = localizeReferences(effect.params, effect.servantRefs, findServant);
  const casterId = effect.servantRefs?.attacker ?? effect.servantRefs?.name;
  const caster = casterId === undefined ? undefined : findServant(casterId);
  if (caster) {
    const displayCaster = getChineseServant(caster);
    if (params.npName) params.npName = displayCaster.noblePhantasm.name;
    if (params.np) params.np = displayCaster.noblePhantasm.name;
    if (params.skill) {
      const index = caster.personalSkills.findIndex(skill => skill.name === params.skill);
      params.skill = displayCaster.personalSkills[index]?.name ?? params.skill;
    }
  }
  if (params.traits) {
    params.traits = params.traits.split(",").map(trait => {
      const code = trait.trim();
      return Object.hasOwn(traitLabels, code) ? traitLabels[code] : code;
    }).join("、");
  }
  if (params.multiplier) params.multiplier = params.multiplier.replace(/x$/, " 倍");
  return params;
}

export function localizeLogParams(
  entry: LogEntry,
  servants: Record<number, Servant>,
  lang = i18n.language,
): Record<string, string> {
  if (lang !== "zh-CN") return entry.params;
  const params = localizeReferences(entry.params, entry.servantRefs, id => servants[id]);
  const narrator = servants[entry.servantRefs?.name ?? -1];
  if (narrator && entry.key === "trpg:log.nightStatus") {
    params.message = localizeTrpgMessage(params.message, narrator, lang);
  }
  if (narrator && entry.key === "trpg:log.manaSupply") {
    params.narration = localizeManaSupplyNarration(params.narration, narrator, params.result, lang);
  }
  for (const key of ["class", "classA", "classB", "enemyClass"]) {
    if (params[key]) params[key] = classLabel(params[key], lang);
  }
  for (const key of ["ordered", "actual", "originalIntent", "overriddenIntent"]) {
    if (params[key]) params[key] = displayIntent(params[key]);
  }
  if (Object.hasOwn(commandSealLabels, params.type)) params.type = commandSealLabels[params.type];
  if (Object.hasOwn(RESULT_LABELS_ZH, params.result)) {
    params.result = RESULT_LABELS_ZH[params.result as keyof typeof RESULT_LABELS_ZH];
  }
  if (params.victim === "마스터") params.victim = "御主";
  if (params.tile) {
    const tile = Object.keys(TILE_NAMES["zh-CN"]).find(key =>
      key === params.tile || Object.values(TILE_NAMES).some(names => names[key as TileId] === params.tile));
    if (tile) params.tile = TILE_NAMES["zh-CN"][tile as TileId].replace(/[\p{Extended_Pictographic}\uFE0F]/gu, "");
  }

  if (params.np) {
    const id = entry.servantRefs?.attacker ?? entry.servantRefs?.name;
    const caster = id === undefined ? undefined : servants[id];
    if (caster) params.np = getChineseServant(caster).noblePhantasm.name;
  }
  if (entry.key === "trpg:log.allianceFormed") {
    const a = servants[entry.servantRefs?.a ?? -1];
    const b = servants[entry.servantRefs?.b ?? -1];
    if (a) params.nameA = getChineseServant(a).name;
    if (b) params.nameB = getChineseServant(b).name;
  }
  for (const key of ["a", "b", "name"]) {
    if (params[key] && entry.servantRefs?.[key] === undefined) {
      const servant = Object.values(servants).find(s => s.name === params[key]);
      if (servant) params[key] = getChineseServant(servant).name;
    }
  }
  return params;
}
