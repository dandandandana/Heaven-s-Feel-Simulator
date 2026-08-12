// OWNED BY T10b (UI 컷오버) — MemoirData(core, 순수 데이터) → MemoirScreen props.
//
// 원칙: **키 주도**. 여기서는 문장을 짓지 않고 `t()` 를 호출할 뿐이며, 실제 한국어 문장은
// i18n(T16)이 소유한다. 키가 아직 없으면 i18next 가 키 자체를 돌려주므로 화면은 깨지지 않는다.
//
//   마일스톤 1건 → `memoir.<type>` 1줄
//   날짜가 바뀌면 그 앞에 `N일차` 마커 1줄 (MemoirScreen 이 정규식으로 인식해 강조한다)

import type { MemoirData, MemoirMilestone } from "../core/operationsTypes";
import type { GameState } from "../core/state";
import type { MemoirHeader } from "../ui/screens/MemoirScreen";
import type { NarrativeEffect, NarrativeLine } from "./narrativeTypes";

export type TFunction = (key: string, params?: Record<string, unknown>) => string;

export interface MemoirView {
  header: MemoirHeader;
  lines: NarrativeLine[];
}

/** 마일스톤 종류별 연출 (index.css `.script-text-*`) */
const EFFECT_BY_TYPE: Partial<Record<MemoirMilestone["type"], NarrativeEffect>> = {
  npDeploy: "np_glow",
  elimination: "elimination",
  victory: "critical",
  defeat: "critical",
  draw: "draw",
  betrayal: "critical",
  quietNight: "stealth_fade",
  manaSupply: "servant_dialogue",
};

function line(text: string, effect: NarrativeEffect = "normal"): NarrativeLine {
  return { text, effect, speed: "normal", delay: 0 };
}

/**
 * 마일스톤 params 에는 진영 id 만 들어 있는 경우가 많다 (core 는 이름을 굽지 않는다).
 * servantRefs(A/B → servantId) 를 실제 이름으로 풀어 템플릿 변수로 넘긴다.
 */
function milestoneParams(
  milestone: MemoirMilestone,
  state: GameState,
): Record<string, string | number> {
  const params: Record<string, string | number> = { ...milestone.params, day: milestone.day };
  for (const [slot, servantId] of Object.entries(milestone.servantRefs)) {
    params[slot] = state.servantMap[servantId]?.name ?? "???";
  }
  return params;
}

export function toMemoirView(data: MemoirData, state: GameState, t: TFunction): MemoirView {
  const servant = state.servantMap[data.playerServantId] ?? null;

  // 최종 진명 공개 여부 — 플레이어 서번트의 진명은 본인이 늘 알지만,
  // 「기록서」는 "세상이 이 서번트를 알아봤는가"를 적는다: 보구 개방/전투 노출 기록 기준.
  const trueNameRevealed = state.log.some(
    (entry) =>
      entry.key === "log.war.npDeploy" &&
      Object.values(entry.servantRefs ?? {}).includes(data.playerServantId),
  );

  const header: MemoirHeader = {
    masterLabel: t("panels.memoir.defaultMaster"),
    servantName: servant?.name ?? "???",
    servantClass: servant?.class ?? "???",
    trueNameRevealed,
    relationshipArc: t(`affection.${data.affectionTier}`),
    fateSetting: data.fate.setting,
    fateUsed: data.fate.totalRerolls,
    resultLabel: t(`panels.memoir.outcome.${data.outcome}`),
    endDay: data.days,
    rollStats: {
      total: data.rollStats.total,
      crits: data.rollStats.crits,
      fumbles: data.rollStats.fumbles,
      luckSaves: data.rollStats.luckSaves,
    },
  };

  const lines: NarrativeLine[] = [];

  lines.push(
    line(
      t(
        data.outcome === "victory"
          ? "memoir.opening.victory"
          : data.outcome === "defeat"
            ? "memoir.opening.defeat"
            : "memoir.opening.unfinished",
        { servant: header.servantName, days: data.days },
      ),
    ),
  );

  let lastDay = -1;
  for (const milestone of data.milestones) {
    if (milestone.day !== lastDay) {
      lines.push(line(t("memoir.dayMarker", { day: milestone.day })));
      lastDay = milestone.day;
    }
    lines.push(
      line(
        t(`memoir.${milestone.type}`, milestoneParams(milestone, state)),
        EFFECT_BY_TYPE[milestone.type] ?? "normal",
      ),
    );
  }

  if (data.wish) {
    lines.push(line(t("memoir.wish", { wish: data.wish }), "np_glow"));
  }

  lines.push(
    line(
      t(`memoir.closing.${data.affectionTier}`, {
        servant: header.servantName,
        master: header.masterLabel,
      }),
      "servant_dialogue",
    ),
  );

  return { header, lines };
}

/** 텍스트 공유용 평문 (MemoirScreen 「기록 복사」) */
export function memoirToPlainText(view: MemoirView): string {
  const { header, lines } = view;
  return [
    `제6차 성배전쟁 — ${header.resultLabel} (${header.endDay}일차)`,
    `${header.servantClass} / ${header.servantName}`,
    `운명점 ${header.fateSetting} 설정 · ${header.fateUsed} 사용`,
    "",
    ...lines.map((l) => l.text),
  ].join("\n");
}
