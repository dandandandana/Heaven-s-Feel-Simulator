import type { CustomBattleEffect } from "../data/types";
import { classLabel } from "./display";

const zhCN = {
  title: "自设从者",
  back: "返回",
  backToList: "返回从者列表",
  localNote: "自设从者保存在当前浏览器。",
  create: "新建从者",
  edit: "编辑",
  duplicate: "复制",
  delete: "删除",
  empty: "暂无自设从者",
  officialTemplates: "复制官方从者",
  searchOfficial: "搜索官方从者",
  noOfficialMatches: "没有找到符合条件的官方从者。",
  officialLoading: "正在加载从者……",
  copyAsDraft: "作为草稿复制",
  confirmDelete: "确认删除",
  cancelDelete: "取消删除",
  deletePrompt: "删除「{{name}}」？",
  createTitle: "新建从者",
  editTitle: "编辑从者",
  identity: "从者资料",
  name: "从者姓名",
  class: "职阶",
  image: "图片 URL（可选）",
  imageHint: "可填写以 http:// 或 https:// 开头的图片地址。",
  profile: "简介与设定",
  parameters: "从者参数",
  noblePhantasm: "宝具",
  npName: "宝具名称",
  npRuby: "宝具读音",
  npType: "宝具类型",
  npDetail: "宝具说明",
  rank: "等级",
  classSkills: "职阶技能",
  personalSkills: "固有技能",
  skillName: "技能名称",
  skillDetail: "技能说明",
  unranked: "未指定",
  addClassSkill: "添加职阶技能",
  addPersonalSkill: "添加固有技能",
  removeSkill: "移除技能",
  save: "保存从者",
  cancel: "取消编辑",
  saved: "从者已保存。",
  deleted: "从者已删除。",
  nameRequired: "请填写从者姓名。",
  skillNameRequired: "请填写每个已添加技能的名称。",
  invalid: "无法保存，请检查字段长度、等级和图片地址。",
  storage: "浏览器无法写入自设从者。请检查站点存储设置后重试。",
  missing: "该从者已不在列表中。请返回列表后重试。",
};

export type EditorText = Record<keyof typeof zhCN, string>;

const en: EditorText = {
  title: "Custom Servants",
  back: "Back",
  backToList: "Back to Servants",
  localNote: "Custom Servants are saved in this browser.",
  create: "New Servant",
  edit: "Edit",
  duplicate: "Duplicate",
  delete: "Delete",
  empty: "No custom Servants yet",
  officialTemplates: "Copy an Official Servant",
  searchOfficial: "Search official Servants",
  noOfficialMatches: "No matching official Servants.",
  officialLoading: "Loading Servants…",
  copyAsDraft: "Copy as Draft",
  confirmDelete: "Confirm Delete",
  cancelDelete: "Keep Servant",
  deletePrompt: "Delete “{{name}}”?",
  createTitle: "New Servant",
  editTitle: "Edit Servant",
  identity: "Servant Profile",
  name: "Servant name",
  class: "Class",
  image: "Image URL (optional)",
  imageHint: "Enter an image address beginning with http:// or https://.",
  profile: "Background",
  parameters: "Parameters",
  noblePhantasm: "Noble Phantasm",
  npName: "Noble Phantasm name",
  npRuby: "Noble Phantasm reading",
  npType: "Noble Phantasm type",
  npDetail: "Noble Phantasm description",
  rank: "Rank",
  classSkills: "Class Skills",
  personalSkills: "Personal Skills",
  skillName: "Skill name",
  skillDetail: "Skill description",
  unranked: "Unspecified",
  addClassSkill: "Add Class Skill",
  addPersonalSkill: "Add Personal Skill",
  removeSkill: "Remove Skill",
  save: "Save Servant",
  cancel: "Cancel",
  saved: "Servant saved.",
  deleted: "Servant deleted.",
  nameRequired: "Enter a Servant name.",
  skillNameRequired: "Enter a name for each skill you added.",
  invalid: "Check the field lengths, ranks and image address before saving.",
  storage: "This browser could not save your Servants. Check site storage settings and try again.",
  missing: "This Servant is no longer in the list. Return to the list and try again.",
};

const ja: EditorText = {
  title: "オリジナルサーヴァント",
  back: "戻る",
  backToList: "サーヴァント一覧に戻る",
  localNote: "オリジナルサーヴァントはこのブラウザーに保存されます。",
  create: "サーヴァントを作成",
  edit: "編集",
  duplicate: "複製",
  delete: "削除",
  empty: "オリジナルサーヴァントはまだいません",
  officialTemplates: "公式サーヴァントをコピー",
  searchOfficial: "公式サーヴァントを検索",
  noOfficialMatches: "条件に合う公式サーヴァントが見つかりません。",
  officialLoading: "サーヴァントを読み込み中…",
  copyAsDraft: "下書きにコピー",
  confirmDelete: "削除する",
  cancelDelete: "削除を取り消す",
  deletePrompt: "「{{name}}」を削除しますか？",
  createTitle: "サーヴァントを作成",
  editTitle: "サーヴァントを編集",
  identity: "サーヴァント情報",
  name: "サーヴァント名",
  class: "クラス",
  image: "画像URL（任意）",
  imageHint: "http:// または https:// で始まる画像URLを入力できます。",
  profile: "プロフィール",
  parameters: "パラメーター",
  noblePhantasm: "宝具",
  npName: "宝具名",
  npRuby: "宝具の読み",
  npType: "宝具の種別",
  npDetail: "宝具の説明",
  rank: "ランク",
  classSkills: "クラススキル",
  personalSkills: "保有スキル",
  skillName: "スキル名",
  skillDetail: "スキルの説明",
  unranked: "未指定",
  addClassSkill: "クラススキルを追加",
  addPersonalSkill: "保有スキルを追加",
  removeSkill: "スキルを削除",
  save: "サーヴァントを保存",
  cancel: "編集を取り消す",
  saved: "サーヴァントを保存しました。",
  deleted: "サーヴァントを削除しました。",
  nameRequired: "サーヴァント名を入力してください。",
  skillNameRequired: "追加したすべてのスキルに名前を入力してください。",
  invalid: "文字数、ランク、画像URLを確認してください。",
  storage: "サーヴァントを保存できませんでした。ブラウザーのサイトデータ設定を確認してください。",
  missing: "このサーヴァントは一覧にありません。一覧に戻ってやり直してください。",
};

const ko: EditorText = {
  title: "자작 서번트",
  back: "뒤로",
  backToList: "서번트 목록으로",
  localNote: "자작 서번트는 현재 브라우저에 저장됩니다.",
  create: "새 서번트",
  edit: "편집",
  duplicate: "복제",
  delete: "삭제",
  empty: "아직 자작 서번트가 없습니다",
  officialTemplates: "공식 서번트 복제",
  searchOfficial: "공식 서번트 검색",
  noOfficialMatches: "조건에 맞는 공식 서번트가 없습니다.",
  officialLoading: "서번트를 불러오는 중…",
  copyAsDraft: "초안으로 복제",
  confirmDelete: "삭제 확인",
  cancelDelete: "삭제 취소",
  deletePrompt: "‘{{name}}’ 삭제하시겠어요?",
  createTitle: "새 서번트",
  editTitle: "서번트 편집",
  identity: "서번트 정보",
  name: "서번트 이름",
  class: "클래스",
  image: "이미지 URL (선택)",
  imageHint: "http:// 또는 https://로 시작하는 이미지 주소를 입력할 수 있습니다.",
  profile: "프로필",
  parameters: "능력치",
  noblePhantasm: "보구",
  npName: "보구 이름",
  npRuby: "보구 읽는 법",
  npType: "보구 유형",
  npDetail: "보구 설명",
  rank: "랭크",
  classSkills: "클래스 스킬",
  personalSkills: "보유 스킬",
  skillName: "스킬 이름",
  skillDetail: "스킬 설명",
  unranked: "미지정",
  addClassSkill: "클래스 스킬 추가",
  addPersonalSkill: "보유 스킬 추가",
  removeSkill: "스킬 삭제",
  save: "서번트 저장",
  cancel: "편집 취소",
  saved: "서번트가 저장되었습니다.",
  deleted: "서번트가 삭제되었습니다.",
  nameRequired: "서번트 이름을 입력해 주세요.",
  skillNameRequired: "추가한 스킬의 이름을 모두 입력해 주세요.",
  invalid: "글자 수, 랭크, 이미지 주소를 확인해 주세요.",
  storage: "저장할 수 없습니다. 브라우저의 사이트 저장소 설정을 확인하고 다시 시도해 주세요.",
  missing: "이 서번트는 목록에 없습니다. 목록으로 돌아가 다시 시도해 주세요.",
};

const copies: Record<string, EditorText> = { "zh-CN": zhCN, en, ja, ko };

export function getEditorText(language: string): EditorText {
  return copies[language] ?? zhCN;
}

type SkillEffectText = {
  title: string;
  add: string;
  remove: string;
  trigger: string;
  targetClass: string;
  selectClass: string;
  target: string;
  kind: string;
  amount: string;
  amountHint: string;
  chance: string;
  modeHint: string;
  invalid: string;
  invalidRule: string;
  preview: string;
  winRateUnit: string;
  triggers: Record<CustomBattleEffect["trigger"], string>;
  targets: Record<CustomBattleEffect["target"], string>;
  kinds: Record<CustomBattleEffect["kind"], string>;
  kindHints: Record<CustomBattleEffect["kind"], string>;
  conditions: Record<CustomBattleEffect["trigger"], string>;
};

const zhCNEffects: SkillEffectText = {
  title: "战斗效果",
  add: "添加战斗效果",
  remove: "移除效果",
  trigger: "触发条件",
  targetClass: "对手职阶",
  selectClass: "请选择职阶",
  target: "作用对象",
  kind: "效果类型",
  amount: "变动量",
  amountHint: "输入 {{min}} 至 {{max}} 的非零整数。",
  chance: "触发概率（%）",
  modeHint: "每条技能最多添加 {{max}} 条战斗效果，每条单独判定。添加后，这些规则会替代该技能按名称匹配的效果。技能说明仅作展示。",
  invalid: "请补全或修正所有战斗效果后再保存。",
  invalidRule: "检查触发职阶、变动量及触发概率，概率须为 1 至 100 的整数。",
  preview: "{{condition}}时，有 {{chance}}% 概率使{{target}}的{{kind}} {{amount}}{{unit}}。",
  winRateUnit: " 个百分点",
  triggers: { always: "每次交战", hunt: "狩猎", guard: "警戒", versusClass: "对阵指定职阶" },
  targets: { self: "自身", opponent: "对手" },
  kinds: { score: "战力分", winRate: "胜率" },
  kindHints: {
    score: "先调整本次交战的参数总分，再换算基础胜率。",
    winRate: "在其他修正之后直接加减百分点。例如 50% 加 5 个百分点变为 55%。",
  },
  conditions: { always: "每次交战", hunt: "狩猎", guard: "警戒", versusClass: "对阵{{class}}" },
};

const enEffects: SkillEffectText = {
  title: "Battle Effect",
  add: "Add Battle Effect",
  remove: "Remove Effect",
  trigger: "Trigger condition",
  targetClass: "Opponent class",
  selectClass: "Select a class",
  target: "Affects",
  kind: "Effect type",
  amount: "Amount",
  amountHint: "Enter a nonzero integer between {{min}} and {{max}}.",
  chance: "Trigger chance (%)",
  modeHint: "Each skill can have up to {{max}} battle effects, checked independently. Added rules replace effects matched by the skill name. The skill description is shown for reference.",
  invalid: "Complete or correct all battle effects before saving.",
  invalidRule: "Check the opponent class, amount, and trigger chance. The chance must be an integer from 1 to 100.",
  preview: "{{condition}}, a {{chance}}% chance to apply {{amount}}{{unit}} to {{target}} {{kind}}.",
  winRateUnit: " percentage points",
  triggers: { always: "Every battle", hunt: "Hunt", guard: "Guard", versusClass: "Against a specific class" },
  targets: { self: "Self", opponent: "Opponent" },
  kinds: { score: "Combat score", winRate: "Win chance" },
  kindHints: {
    score: "Changes the total parameter score for this battle before calculating the base win chance.",
    winRate: "Adds or subtracts percentage points after other adjustments. For example, adding 5 points to 50% gives 55%.",
  },
  conditions: { always: "In each battle", hunt: "When hunting", guard: "When guarding", versusClass: "Against {{class}}" },
};

const jaEffects: SkillEffectText = {
  title: "戦闘効果",
  add: "戦闘効果を追加",
  remove: "効果を削除",
  trigger: "発動条件",
  targetClass: "相手のクラス",
  selectClass: "クラスを選択",
  target: "効果対象",
  kind: "効果の種類",
  amount: "変動量",
  amountHint: "{{min}}から{{max}}までの、0以外の整数を入力してください。",
  chance: "発動確率（%）",
  modeHint: "スキルごとに戦闘効果を最大{{max}}件まで追加でき、各効果は個別に判定します。追加した効果は、スキル名により判定される効果に代わります。説明文は表示用です。",
  invalid: "戦闘効果の入力を確認してから保存してください。",
  invalidRule: "相手のクラス、変動量、発動確率を確認してください。確率は1から100までの整数です。",
  preview: "{{condition}}、{{chance}}%の確率で{{target}}の{{kind}}が{{amount}}{{unit}}変動。",
  winRateUnit: "ポイント",
  triggers: { always: "毎回の戦闘", hunt: "索敵時", guard: "警戒時", versusClass: "指定クラスとの戦闘" },
  targets: { self: "自身", opponent: "相手" },
  kinds: { score: "戦力", winRate: "勝率" },
  kindHints: {
    score: "この戦闘でのパラメーター合計を変動させてから、基本勝率を計算します。",
    winRate: "他の補正後の勝率に直接加減します。たとえば50%に5ポイントを加えると55%になります。",
  },
  conditions: { always: "戦闘のたびに", hunt: "索敵時", guard: "警戒時", versusClass: "{{class}}との戦闘時" },
};

const koEffects: SkillEffectText = {
  title: "전투 효과",
  add: "전투 효과 추가",
  remove: "효과 제거",
  trigger: "발동 조건",
  targetClass: "상대 클래스",
  selectClass: "클래스 선택",
  target: "적용 대상",
  kind: "효과 유형",
  amount: "변화량",
  amountHint: "{{min}}에서 {{max}} 사이의 0이 아닌 정수를 입력하세요.",
  chance: "발동 확률(%)",
  modeHint: "스킬 하나에 전투 효과를 최대 {{max}}개 추가할 수 있으며, 각 효과는 개별 판정합니다. 추가한 규칙은 해당 스킬의 이름으로 판정하던 효과를 대체합니다. 설명은 표시용입니다.",
  invalid: "모든 전투 효과를 입력하거나 수정한 뒤 저장하세요.",
  invalidRule: "상대 클래스, 변화량, 발동 확률을 확인하세요. 확률은 1에서 100 사이의 정수여야 합니다.",
  preview: "{{condition}} {{chance}}% 확률로 {{target}}의 {{kind}} {{amount}}{{unit}}.",
  winRateUnit: "%p",
  triggers: { always: "매 전투", hunt: "사냥", guard: "경계", versusClass: "지정 클래스 상대" },
  targets: { self: "자신", opponent: "상대" },
  kinds: { score: "전투력", winRate: "승률" },
  kindHints: {
    score: "이번 전투의 능력치 합계를 먼저 바꾼 뒤 기본 승률을 계산합니다.",
    winRate: "다른 보정이 끝난 뒤 승률에 퍼센트포인트를 더하거나 뺍니다. 예를 들어 50%에 5%p를 더하면 55%입니다.",
  },
  conditions: { always: "전투할 때마다", hunt: "사냥 시", guard: "경계 시", versusClass: "{{class}} 상대 시" },
};

const effectCopies: Record<string, SkillEffectText> = { "zh-CN": zhCNEffects, en: enEffects, ja: jaEffects, ko: koEffects };

export function getSkillEffectText(language: string): SkillEffectText {
  return effectCopies[language] ?? zhCNEffects;
}

export function formatCustomBattleEffect(effect: CustomBattleEffect, language: string): string {
  const text = getSkillEffectText(language);
  const condition = text.conditions[effect.trigger].replace("{{class}}", () =>
    effect.targetClass ? classLabel(effect.targetClass, language) : text.selectClass);
  const amount = effect.amount > 0 ? `+${effect.amount}` : String(effect.amount);
  const values: Record<string, string> = {
    condition,
    chance: String(effect.chance),
    target: language === "en"
      ? effect.target === "self" ? "your own" : "the opponent's"
      : text.targets[effect.target],
    kind: language === "en" ? text.kinds[effect.kind].toLowerCase() : text.kinds[effect.kind],
    amount,
    unit: effect.kind === "winRate" ? text.winRateUnit : "",
  };
  return text.preview.replace(/\{\{(\w+)\}\}/gu, (_, key: string) => values[key]);
}
