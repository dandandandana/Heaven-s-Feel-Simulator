const english = {
  title: "Lineup Editor",
  selectServant: "Select Servant",
  apply: "Apply",
  cancel: "Cancel",
  reset: "Restore Original Parameters",
  currentPower: "Current combat score",
  npParameter: "Noble Phantasm parameter",
  npRank: "Noble Phantasm rank",
  npHint: "An edited rank is used when a Command Spell releases the Noble Phantasm.",
  modified: "This war has been modified.",
  applied: "Changes applied to this Servant.",
  restored: "Original parameters restored for all Servants.",
};

const texts: Record<string, typeof english> = {
  en: english,
  "zh-CN": {
    title: "阵容修改器",
    selectServant: "选择从者",
    apply: "套用",
    cancel: "取消",
    reset: "恢复本局原始参数",
    currentPower: "当前战力",
    npParameter: "宝具参数",
    npRank: "宝具等级",
    npHint: "修改后的宝具等级用于令咒全力解放。",
    modified: "本局阵容已修改。",
    applied: "已套用当前从者的参数。",
    restored: "已恢复本局所有从者的原始参数。",
  },
  ko: {
    title: "참전 편성 편집",
    selectServant: "서번트 선택",
    apply: "적용",
    cancel: "취소",
    reset: "이번 전쟁의 원래 능력치 복원",
    currentPower: "현재 전투력",
    npParameter: "보구 능력치",
    npRank: "보구 랭크",
    npHint: "변경한 랭크는 영주를 사용해 보구를 전력으로 전개할 때 적용됩니다.",
    modified: "이번 전쟁의 편성이 수정되었습니다.",
    applied: "선택한 서번트의 변경을 적용했습니다.",
    restored: "모든 서번트의 원래 능력치를 복원했습니다.",
  },
  ja: {
    title: "編成エディター",
    selectServant: "サーヴァントを選択",
    apply: "適用",
    cancel: "キャンセル",
    reset: "今回の初期パラメータに戻す",
    currentPower: "現在の戦闘力",
    npParameter: "宝具パラメータ",
    npRank: "宝具ランク",
    npHint: "変更したランクは令呪で宝具を全力解放する際に適用されます。",
    modified: "今回の編成は変更済みです。",
    applied: "選択したサーヴァントに変更を適用しました。",
    restored: "全サーヴァントの初期パラメータに戻しました。",
  },
};

export function getModifierText(lang: string): typeof english {
  return Object.hasOwn(texts, lang) ? texts[lang] : english;
}
