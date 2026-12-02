import i18n from "i18next";
import type { Servant } from "../data/types";
import { getChineseServant } from "../data/zhServants";
import { fixParticles } from "../utils/josa";
import type { Intent } from "./types";
import type { AffectionTier } from "./affection";

type Message = readonly [ko: string, zh: string];

export const AFFECTION_MESSAGES = {
  battleWon: ["전투를 승리했다! {name}은(는) 마스터를 더욱 깊이 신뢰하게 된다.", "战斗胜利！{name}更加信任御主了。"],
  battleLost: ["{name}은(는) 패배에 불안한 표정을 짓고 있다.", "败北之后，{name}显得很不安。"],
  likedOrder: ["{name}은(는) 마스터의 방침을 마음에 들어하는 듯 하다.", "{name}似乎赞同御主的方针。"],
  dislikedOrder: ["{name}은(는) 이번 마스터의 선택이 마음에 들지 않는 눈치다.", "{name}似乎对御主这次的决定有些不满。"],
  followedOrder: ["{name}은(는) 별말 없이 마스터의 명령을 따랐다.", "{name}没说什么，照御主的命令行动了。"],
  escaped: ["{name}은(는) 마스터의 판단에 안도한 듯 하다.", "御主作出决定后，{name}似乎松了口气。"],
  escapedDefeat: ["위기를 넘겼다. {name}은(는) 마스터의 판단에 안도한 듯 하다.", "危机已经过去，{name}似乎为御主的判断松了口气。"],
  refusedRetreat: ["{name}은(는) 후퇴를 거부하고 싸움을 속행한다! (마스터 신뢰: 낮음)", "{name}拒绝撤退，坚持战斗！（对御主的信任较低）"],
  likedMana: ["{name}은(는) 마력공급에 만족한 듯 하다.", "{name}似乎对魔力供给感到满意。"],
  dislikedMana: ["{name}은(는) 이번 마력공급이 마음에 들지 않은 눈치다.", "{name}似乎对这次魔力供给有些不满。"],
  betrayalControlled: ["영주의 힘으로 {name}을(를) 강제로 제어했다. 그러나 {name}의 눈빛이 더욱 차가워졌다.", "借令咒之力强行控制了{name}，{name}的眼神却变得更冷了。"],
} satisfies Record<string, Message>;

export const PENALTY_MESSAGES: readonly Message[] = [
  ["{name}은(는) 패배의 여파로 고통스러워 하고 있다.", "{name}还在忍受败北后的伤痛。"],
  ["{name}은(는) 아직 영기 손상을 입은 상태다.", "{name}受损的灵基尚未恢复。"],
  ["{name}의 마력 흐름이 불안정하다. 영핵에 금이 간 것 같다.", "{name}的魔力流动不稳，灵核似乎出现了裂痕。"],
];

export const NIGHT_AFFECTION_MESSAGES: Record<AffectionTier, readonly Message[]> = {
  hostile: [
    ["{name}은(는) 마스터를 적대하고 있다. 조심해야 할 것 같다.", "{name}对御主怀有敌意，看来得小心提防。"],
    ["{name}의 눈빛에서 경계심이 사라지지 않는다.", "{name}的眼中仍带着戒备。"],
  ],
  wary: [
    ["아직 {name}은(는) 마스터를 신뢰하지 못한다.", "{name}仍未能信任御主。"],
    ["{name}은(는) 마스터와 거리를 유지하고 있다.", "{name}与御主保持着距离。"],
  ],
  neutral: [["{name}은(는) 마스터와 보통의 관계를 유지하고 있다.", "{name}与御主相处得还算平常。"]],
  trusting: [
    ["{name}은(는) 마스터를 신뢰하고 있다.", "{name}信任着御主。"],
    ["{name}은(는) 마스터의 옆에서 안정적으로 행동하고 있다.", "{name}安心地留在御主身边行动。"],
  ],
  intimate: [["{name}은(는) 마스터와 깊은 유대를 쌓고 있다.", "{name}与御主之间的羁绊愈发深厚。"]],
  devoted: [["{name}은(는) 마스터를 위해서라면 무엇이든 하겠다고 다짐하고 있다.", "{name}已经下定决心，愿为御主做任何事。"]],
};

const KO_INTENTS: Record<Intent, string> = { hunt: "사냥", guard: "경계", hide: "은신" };
const ZH_INTENTS: Record<Intent, string> = { hunt: "狩猎", guard: "警戒", hide: "隐匿" };
const intents = Object.keys(KO_INTENTS) as Intent[];

export function chineseIntentLabel(value: string): string {
  if (value === "escape") return "撤退";
  const intent = intents.find(key => key === value || KO_INTENTS[key] === value);
  return intent ? ZH_INTENTS[intent] : value;
}

function refusalMessage(ordered: Intent, actual: Intent): Message {
  return [
    `{name}은(는) 명령을 거부했다! (${KO_INTENTS[ordered]} → ${KO_INTENTS[actual]})`,
    `{name}拒绝了命令！（${ZH_INTENTS[ordered]} → ${ZH_INTENTS[actual]}）`,
  ];
}

const visibleMessages = [
  ...Object.values(AFFECTION_MESSAGES),
  ...PENALTY_MESSAGES,
  ...Object.values(NIGHT_AFFECTION_MESSAGES).flat(),
  ...intents.flatMap(ordered => intents.map(actual => refusalMessage(ordered, actual))),
];

function insertName(template: string, name: string): string {
  return template.replaceAll("{name}", () => name);
}

export function renderTrpgMessage(servant: Servant, [ko, zh]: Message, lang = i18n.language): string {
  return lang === "zh-CN"
    ? insertName(zh, getChineseServant(servant).name)
    : fixParticles(insertName(ko, servant.name));
}

export function renderRefusalMessage(servant: Servant, ordered: Intent, actual: Intent): string {
  return renderTrpgMessage(servant, refusalMessage(ordered, actual));
}

export function localizeTrpgMessage(text: string, servant: Servant, lang = i18n.language): string {
  if (lang !== "zh-CN" || !/\p{Script=Hangul}/u.test(text)) return text;
  const message = visibleMessages.find(pair => renderTrpgMessage(servant, pair, "ko") === text);
  return message ? renderTrpgMessage(servant, message, lang) : text;
}
