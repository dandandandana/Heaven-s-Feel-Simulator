import i18n from "i18next";

const zhCN = {
  title: "圣杯战争",
  copyright: "本作是非营利同人项目。Fate 系列及相关素材的权利归 TYPE-MOON 与 FGO PROJECT 所有。",
  grail: "圣杯",
  close: "关闭",
  removeServant: "移除{{name}}",
  versus: "对阵",
  mapPlayer: "我方",
  commandSeal: "令咒",
  logHeading: "{{night}}战报",
  finalVictory: "敌方从者{{name}}已被击败，第六次圣杯战争的胜者就此诞生。",
  unchangedAffection: "（好感度不变）",
  affectionDelta: "（{{tier}} {{delta}}）",
  enemyEscapedWithSeal: "{{name}}的御主使用了令咒！强制转移，{{name}}撤离了战场！",
  enemyEscaped: "{{name}}撤离了战场。",
  betrayalDefeatBlood: "你遭到了{{name}}的背叛。{{name}}丢下浑身是血的你，消失在夜色中。",
  betrayalDefeatContract: "{{name}}的刀刃刺穿了御主，契约就此解除。{{name}}一言不发地转身离去。",
  betrayalDefeatSeals: "{{name}}夺走御主的令咒，离开了战场。只剩冰冷的夜风吹过倒下的你。",
  spiritCoreDestroyed: "{{name}}的灵核已被摧毁，即将退场……",
  defeat: "战败了……",
  betrayalKillingIntent: "{{name}}的杀意直指御主。",
  betrayalDisobedience: "{{name}}似乎已经无意再服从御主的命令。",
  betrayalWarning: "从者企图背叛你！",
  betrayalUseSeal: "用令咒压制从者（消耗一划）",
  betrayalAccept: "任由事态发展……",
  betrayalNoSeal: "已无令咒可用……",
  dialogue: "{{name}}：「{{line}}」",
} as const;

/** Component copy that was previously embedded in the view. */
export function uiText(
  key: keyof typeof zhCN,
  fallback: string,
  params: Record<string, string> = {},
): string {
  if (i18n.language !== "zh-CN") return fallback;
  return zhCN[key].replace(/\{\{(\w+)\}\}/g, (_, param: string) => params[param] ?? "");
}
