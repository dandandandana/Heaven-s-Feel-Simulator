import type { PersonalityTag } from "../data/servantPersonality";
import type { ManaSupplyResult } from "./manaSupply";

type NarrationPool = Record<ManaSupplyResult, string[]>;

export const DEFAULT_NARRATIONS: Record<PersonalityTag, NarrationPool> = {
  assassin: {
    perfect: [
      "{name}的气息瞬间消失，旋即恢复。魔力已经完全补足。",
      "{name}在阴影里轻轻点头，状态已恢复到最佳。",
    ],
    good: [
      "{name}一言不发地接受了魔力。结果还不错。",
      "{name}无声地离开了，似乎对结果很满意。",
    ],
    normal: ["{name}悄然消失了，魔力似乎已经够用。"],
    poor: ["{name}冷冷地扫了御主一眼。「下次做得好些。」"],
    critical_fail: ["{name}似有若无地亮出刀刃，又把它收了回去。那是警告。"],
  },
  cool: {
    perfect: [
      "{name}的眼神和先前明显不同了。",
      "{name}留下一句「足够了」，露出一丝微笑。",
    ],
    good: [
      "{name}只说了一句「足够了」，便离开了房间。",
      "{name}确认了一下魔力的流动，似乎对结果很满意。",
    ],
    normal: ["魔力供给顺利完成，{name}没多说什么，便离开了。"],
    poor: ["{name}似乎对御主有些失望。"],
    critical_fail: ["双方都没有开口，默契地将这件事当作从未发生。"],
  },
  tsundere: {
    perfect: ["{name}转过头去，却没能掩住发红的耳朵。"],
    good: ["{name}说了句「嗯，也就那样吧」，神情却不算差。"],
    normal: ["{name}叹了口气，看来还是接受了供给的魔力。"],
    poor: ["{name}瞥了御主一眼。「……下次再上心一点。」"],
    critical_fail: ["{name}丢出一个枕头，正好砸在脸上。"],
  },
  cheerful: {
    perfect: ["{name}竖起了大拇指！这次魔力供给再好不过！"],
    good: ["{name}竖起了大拇指，反应简单，却让人心情愉快。"],
    normal: ["{name}点了点头。「没关系，下次会更顺利的！」"],
    poor: ["{name}看来有些不满意，却还是决定鼓励御主。"],
    critical_fail: ["{name}笑着说：「……下次一起做得更好吧。」也不知是在宽慰，还是在威胁……"],
  },
  royal: {
    perfect: ["{name}第一次放下「臣下」这个称呼，称御主为「友人」。"],
    good: ["{name}宣告：「合格了。」算是得到了王的认可。"],
    normal: ["{name}打了个哈欠。这可不像什么好兆头。"],
    poor: ["{name}又开始用「杂种」称呼御主了。"],
    critical_fail: ["{name}原本要将宝具对准御主，动作却停了下来。大约是出于慈悲。"],
  },
  berserker: {
    perfect: ["{name}停止了咆哮，心情似乎不错……大概吧。"],
    good: ["{name}安静了下来。这应该是满意的表现……吧。"],
    normal: ["{name}发出低吼，和平时没什么两样。"],
    poor: ["{name}看上去很不悦，最好暂且别靠近。"],
    critical_fail: ["{name}毁掉了墙壁。魔力供给无暇再顾，眼下得先保命。"],
  },
  saint: {
    perfect: ["{name}轻轻握住御主的手，神圣的魔力包裹了两人。"],
    good: ["{name}献上感恩的祷告，魔力暖暖地流了进来。"],
    normal: ["{name}微微一笑。「谢谢您，御主。」"],
    poor: ["{name}轻轻叹了口气，却没有责怪御主。"],
    critical_fail: ["{name}正在为御主祷告……看来需要救赎的是御主。"],
  },
  avenger: {
    perfect: ["{name}的憎恨似乎暂时平息了。这已经是能给御主的最大善意。"],
    good: ["{name}点了点头。透过仇恨的火焰，依稀能看到一丝信任。"],
    normal: ["{name}面无表情地接受了魔力。"],
    poor: ["{name}眼神一冷。「……毫无用处。」"],
    critical_fail: ["{name}背过身去，看来对御主的信任受到了重创。"],
  },
};

export const NARRATION_OVERRIDES: Record<number, Partial<NarrationPool>> = {
  12: {
    perfect: ["英雄王第一次称御主为「友人」。"],
    poor: ["吉尔伽美什又开始用「杂种」称呼御主。"],
    critical_fail: ["吉尔伽美什刚要将乖离剑·EA指向御主，又停了下来。"],
  },
  20: {
    perfect: ["库·丘林放声大笑。「太棒了，御主！」"],
    good: ["库·丘林竖起拇指。「不错嘛。」"],
  },
  66: {
    perfect: ["贞德握住了御主的手。圣女的祝福温暖地包裹过来。"],
    critical_fail: ["贞德正在为御主祷告……看来需要救赎的是御主。"],
  },
  1: {
    perfect: ["玛修的脸涨得通红。「前……前辈……！」"],
    good: ["玛修微微一笑。「御主的魔力一直都很温暖。」"],
  },
};
