// T17 — 밸런스 검증 (플랜 §10 "runAutoCombat 100전 매트릭스" + 스펙 §6.2 / §8.1).
//
// 단위 검증이 아니라 **통계 관측**이다: 실제 리듀서 파이프라인을 시드별로 수천 번 돌려
// 승률·판정률·전투 길이·종결 사유 분포를 재고, 설계서가 약속한 성질이 실제로 성립하는지 본다.
// 수치는 전부 `--disableConsoleIntercept` 로 볼 수 있게 콘솔에 남긴다.
//
// ── 방법론 ──────────────────────────────────────────────────────────────
// · 굴림은 state.rng 가 굴린다. runAutoCombat 의 `rng` 옵션은 정책용이고 현 정책은 완전
//   결정적이라 굴림에 영향이 없다 → **시드 변주는 게임 시드로 한다**(`seed-i`). 재현 가능.
// · 친밀도는 클래스별 성격 기본값이 매치업을 오염시키므로 전부 중립 50(롤 보정 0)으로 정규화.
// · 스탯 라인은 6스탯 동일 랭크로 고정(E/D/C/B/A/EX) — 스탯 격차만 남긴다.
// · "정보" 조건 = 단서 4축 + 진명(= INFO-04 상한 +6) + nextCombatBuff 3 (마력공급 대성공).
//
// ── 스펙이 실제로 약속하는 것 (오독 방지) ──────────────────────────────
// §6.2 DICE-07 은 **단일 판정** 최소 승률 2.7% 를 보장한다(전투 승률이 아니다).
// §8.1 의 13.3% → 24.9% → 31.7% 도 전부 **판정당** 수치이며, 스펙 스스로
//   "정보는 격차를 두 랭크만큼 좁히는 것", "격차가 세 랭크 이상이면 정보만으로는 여전히 벽이고
//    그때는 DICE-08 비례 붕괴 채널로 가야 한다" 고 못박는다.
// DICE-08 채널(즉사 판정·개인 스킬)은 R2 범위라 R1 에는 없다 → 3랭크 이상 격차의
// **전투 승률 0% 는 R1 스코프의 귀결**이지 주사위 엔진의 결함이 아니다. 아래 테스트는
// 그 경계를 측정해서 명시적으로 기록한다 (assertion 을 조용히 낮추지 않는다).

import { describe, it, expect } from "vitest";

import type { Servant, ServantClass } from "../data/types";
import { CLUE_AXES } from "../data/config/info";
import { AUTO_COMBAT_MAX_TURNS, HP_MAX, NP_GAUGE_FULL } from "../data/config/combat";
import { TOTAL_GAP_CAP } from "../data/config/dice";
import { MAX_DAYS } from "./coreConfig";

import type { GameState } from "./state";
import { playerFaction } from "./state";
import type { GameAction } from "./reducer";
import { gameReducer } from "./reducer";
import { createNewGame } from "./init";
import { opsOf } from "./reducer/endgame";
import { addClue, grantTrueName } from "./systems/intel";
import { runAutoCombat } from "./systems/combatAi";
import type { ClueAxis } from "./intelTypes";
import type { CombatEndReason } from "./combatTypes";

// ─────────────────────────────── 픽스처 ───────────────────────────────

const PLAYER_ID = 9701;
const ENEMY_ID = 9702;
const BATTLES = 200;

/** 6스탯 전부 같은 랭크인 통제 서번트. PERSONALITY_OVERRIDES(≤432) 밖 id 대역. */
function mkServant(id: number, cls: ServantClass, rank: string): Servant {
  return {
    id,
    name: `bal-${cls}-${rank}-${id}`,
    class: cls,
    stats: { strength: rank, endurance: rank, agility: rank, mana: rank, luck: rank, np: rank },
    classSkills: [],
    personalSkills: [],
    noblePhantasm: { name: "np", ruby: "np", rank: "B", type: "대인보구", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

interface Matchup {
  label: string;
  playerClass: ServantClass;
  enemyClass: ServantClass;
  playerRank: string;
  enemyRank: string;
  /** 플레이어에게 INFO-04 상한 정보 보정(+6) + 마력공급 버프(+3) 를 준다 */
  informed?: boolean;
}

function newBattleState(m: Matchup, seed: string): GameState {
  const state = createNewGame({
    seed,
    participants: [
      mkServant(PLAYER_ID, m.playerClass, m.playerRank),
      mkServant(ENEMY_ID, m.enemyClass, m.enemyRank),
    ],
    playerServantId: PLAYER_ID,
    fateSetting: 0,
  });

  // 친밀도 정규화 — 중립(= AFFECTION_ROLL_MOD 0).
  const factions = state.factions.map((f) => ({
    ...f,
    affection: 50,
    nextCombatBuff: f.isPlayer && m.informed ? 3 : 0,
  }));

  let intel = state.intel;
  if (m.informed && intel) {
    for (const axis of CLUE_AXES as readonly ClueAxis[]) intel = addClue(intel, 0, 1, axis).matrix;
    intel = grantTrueName(intel, 0, 1);
  }

  return { ...state, factions, intel };
}

interface MatchupStats {
  label: string;
  battles: number;
  playerWins: number;
  enemyWins: number;
  reasons: Record<CombatEndReason, number>;
  avgTurns: number;
  turnCapRate: number;
  /** 전체 전투 대비 플레이어 승리 비율 */
  winRate: number;
  /** 승패가 갈린 전투만 놓고 본 플레이어 승률 (미러 대칭성 판정용) */
  decisiveWinRate: number;
  /** 플레이어의 **공격 판정** 승률 (스펙 §8.1 이 말하는 "판정당" 수치) */
  attackRollRate: number;
  attackRolls: number;
  /** 플레이어의 **방어 판정** 승률 */
  defendRollRate: number;
  /** 보구를 먼저 깐 쪽 집계 (미러 비대칭 원인 추적) */
  npFirstPlayer: number;
  npFirstEnemy: number;
  npNone: number;
}

const HYGIENE_FAILURES: string[] = [];

function runMatchup(m: Matchup, battles = BATTLES): MatchupStats {
  const reasons: Record<CombatEndReason, number> = {
    playerWin: 0,
    enemyWin: 0,
    playerEscaped: 0,
    enemyEscaped: 0,
    truce: 0,
    turnCap: 0,
  };
  let totalTurns = 0;
  let atkRolls = 0;
  let atkWins = 0;
  let defRolls = 0;
  let defWins = 0;
  let npFirstPlayer = 0;
  let npFirstEnemy = 0;
  let npNone = 0;

  for (let i = 0; i < battles; i++) {
    const state = newBattleState(m, `bal-${m.label}-${i}`);
    const { state: ended, summary } = runAutoCombat(state, 1, { quiet: true });

    reasons[summary.reason] += 1;
    totalTurns += summary.turns;

    const first = summary.npFired[0];
    if (!first) npNone += 1;
    else if (first.factionId === 0) npFirstPlayer += 1;
    else npFirstEnemy += 1;

    // 판정률 — 플레이어 진영은 언제나 굴림의 a측이다(combatReducer 의 actor 규약).
    for (const record of ended.rollLog) {
      if (record.actorFactionId !== 0 || !record.opposed) continue;
      if (record.purposeKey === "roll.purpose.attack") {
        atkRolls += 1;
        if (record.opposed.won) atkWins += 1;
      } else if (record.purposeKey === "roll.purpose.defend") {
        defRolls += 1;
        if (record.opposed.won) defWins += 1;
      }
    }

    // ── 종결 위생 ──
    const tag = `${m.label}#${i}`;
    if (summary.turns > AUTO_COMBAT_MAX_TURNS) HYGIENE_FAILURES.push(`${tag}: turns > cap`);
    const combat = ended.combat;
    if (!combat) {
      HYGIENE_FAILURES.push(`${tag}: combat 상태가 사라졌다`);
      continue;
    }
    for (const side of ["player", "enemy"] as const) {
      const c = combat[side];
      if (Number.isNaN(c.hp)) HYGIENE_FAILURES.push(`${tag}/${side}: HP NaN`);
      if (c.hp < 0) HYGIENE_FAILURES.push(`${tag}/${side}: HP 음수 (${c.hp})`);
      if (c.hp > HP_MAX) HYGIENE_FAILURES.push(`${tag}/${side}: HP 초과 (${c.hp})`);
      if (Number.isNaN(c.npGauge)) HYGIENE_FAILURES.push(`${tag}/${side}: 게이지 NaN`);
      if (c.npGauge < 0) HYGIENE_FAILURES.push(`${tag}/${side}: 게이지 음수 (${c.npGauge})`);
      if (c.npGauge > NP_GAUGE_FULL) HYGIENE_FAILURES.push(`${tag}/${side}: 게이지 초과`);
    }
    if (ended.pendingRoll) HYGIENE_FAILURES.push(`${tag}: pendingRoll 잔류`);
  }

  const decisive = reasons.playerWin + reasons.enemyWin;
  return {
    label: m.label,
    battles,
    playerWins: reasons.playerWin,
    enemyWins: reasons.enemyWin,
    reasons,
    avgTurns: totalTurns / battles,
    turnCapRate: reasons.turnCap / battles,
    winRate: reasons.playerWin / battles,
    decisiveWinRate: decisive === 0 ? 0 : reasons.playerWin / decisive,
    attackRolls: atkRolls,
    attackRollRate: atkRolls === 0 ? 0 : atkWins / atkRolls,
    defendRollRate: defRolls === 0 ? 0 : defWins / defRolls,
    npFirstPlayer,
    npFirstEnemy,
    npNone,
  };
}

const collected: MatchupStats[] = [];
function measure(m: Matchup, battles = BATTLES): MatchupStats {
  const stats = runMatchup(m, battles);
  collected.push(stats);
  return stats;
}

/** 사다리는 소수점 자리 승률을 다루므로 표본을 두 배로 늘린다 */
const LADDER_BATTLES = 400;

// ── ① 미러 (동일 스탯·동일 클래스) — 대칭성 관측 ──
const MIRROR_CLASSES: ServantClass[] = ["Saber", "Archer", "Lancer", "Berserker", "Rider"];
const mirrors = MIRROR_CLASSES.map((cls) =>
  measure({
    label: `mirror ${cls}(B)`,
    playerClass: cls,
    enemyClass: cls,
    playerRank: "B",
    enemyRank: "B",
  }),
);

// ── ② 스탯 격차 사다리 (플레이어가 언더독) — 정보 유무 대조 ──
const LADDER: [string, string, string][] = [
  ["1랭크", "B", "A"],
  ["2랭크", "C", "A"],
  ["3랭크", "D", "A"],
  ["5랭크", "E", "EX"],
];
const ladder = LADDER.map(([gapLabel, pr, er]) => ({
  gapLabel,
  bare: measure(
    {
      label: `underdog ${pr} vs ${er} (${gapLabel}) 무정보`,
      playerClass: "Saber",
      enemyClass: "Saber",
      playerRank: pr,
      enemyRank: er,
    },
    LADDER_BATTLES,
  ),
  informed: measure(
    {
      label: `underdog ${pr} vs ${er} (${gapLabel}) +정보6+버프3`,
      playerClass: "Saber",
      enemyClass: "Saber",
      playerRank: pr,
      enemyRank: er,
      informed: true,
    },
    LADDER_BATTLES,
  ),
}));

const gap1 = ladder[0];
const gap2 = ladder[1];
const gap3 = ladder[2];
const gap5 = ladder[3];

// ── ③ 역방향 대조군 ──
const favorite = measure({
  label: "favorite EX vs E (역방향 대조군)",
  playerClass: "Saber",
  enemyClass: "Saber",
  playerRank: "EX",
  enemyRank: "E",
});

// ── ④ 클래스 간합 (CBT-11) ──
const archerVsSaber = measure({
  label: "Archer(B) vs Saber(B)",
  playerClass: "Archer",
  enemyClass: "Saber",
  playerRank: "B",
  enemyRank: "B",
});
const saberVsArcher = measure({
  label: "Saber(B) vs Archer(B)",
  playerClass: "Saber",
  enemyClass: "Archer",
  playerRank: "B",
  enemyRank: "B",
});
const assassinVsBerserker = measure({
  label: "Assassin(B) vs Berserker(B)",
  playerClass: "Assassin",
  enemyClass: "Berserker",
  playerRank: "B",
  enemyRank: "B",
});

const saberMirror = mirrors[0];
const archerMirror = mirrors[1];

function fmt(s: MatchupStats): string {
  const r = s.reasons;
  return (
    `${s.label.padEnd(40)} n=${s.battles} ` +
    `win=${(s.winRate * 100).toFixed(1)}% dec=${(s.decisiveWinRate * 100).toFixed(1)}% ` +
    `atkRoll=${(s.attackRollRate * 100).toFixed(1)}% defRoll=${(s.defendRollRate * 100).toFixed(1)}% ` +
    `turns=${s.avgTurns.toFixed(2)} cap=${(s.turnCapRate * 100).toFixed(1)}% ` +
    `np(P${s.npFirstPlayer}/E${s.npFirstEnemy}/none${s.npNone}) | ` +
    `P${r.playerWin} E${r.enemyWin} pEsc${r.playerEscaped} eEsc${r.enemyEscaped} truce${r.truce} cap${r.turnCap}`
  );
}

// ═══════════════════════════ 리포트 ═══════════════════════════

describe("T17 전투 밸런스 매트릭스 (runAutoCombat, 시드 고정)", () => {
  it("매치업 요약을 출력한다", () => {
    // eslint-disable-next-line no-console
    console.log("\n── T17 전투 밸런스 매트릭스 ──\n" + collected.map(fmt).join("\n") + "\n");
    expect(collected.length).toBeGreaterThan(0);
  });

  // ─────────────── ① 미러 대칭성 ───────────────

  it("미러 매치는 45~55% 밴드 안에 있다 (보구 선점 편향 없음)", () => {
    const wins = mirrors.reduce((s, m) => s + m.playerWins, 0);
    const decisive = mirrors.reduce((s, m) => s + m.playerWins + m.enemyWins, 0);
    const pooled = wins / decisive;
    const npP = mirrors.reduce((s, m) => s + m.npFirstPlayer, 0);
    const npE = mirrors.reduce((s, m) => s + m.npFirstEnemy, 0);

    // eslint-disable-next-line no-console
    console.log(
      `\n[미러 대칭성] 통합 승패결정 승률 ${(pooled * 100).toFixed(1)}% (n=${decisive})\n` +
        mirrors.map((m) => `   ${m.label}: ${(m.decisiveWinRate * 100).toFixed(1)}%`).join("\n") +
        `\n   보구 선점: 플레이어 ${npP}회 / 적 ${npE}회\n`,
    );

    // 회귀 이력: 동시 개방 시 선언 순서가 진영 순서로 고정돼 있어 한쪽이 구조적으로 유리했다
    // (적 우선 고정 → 46.7%, 플레이어 우선 고정 → 55.6%). 지금은 민첩 우위 → 동률은 RNG 로 가른다.
    // 선언 턴에는 상대 행동이 통째로 소실되므로 이 편향은 곧바로 승률로 번역된다.
    expect(pooled, `미러 통합 승률 ${(pooled * 100).toFixed(1)}% — 45~55% 밴드 이탈`).toBeGreaterThan(
      0.45,
    );
    expect(pooled, `미러 통합 승률 ${(pooled * 100).toFixed(1)}% — 45~55% 밴드 이탈`).toBeLessThan(
      0.55,
    );

    // 동일 스탯이면 보구 선점도 반반이어야 한다 (어느 쪽도 60% 를 넘지 않는다)
    const npBias = Math.max(npP, npE) / (npP + npE);
    expect(npBias, `보구 선점이 한쪽으로 ${(npBias * 100).toFixed(0)}% 쏠렸다`).toBeLessThan(0.6);
  });

  // ─────────────── ② 약캐 역전 (스펙 §8.1) ───────────────

  it("§8.1 판정당 승률: 최대 격차(E vs EX)에서도 DICE-07 하한(2.7%)을 크게 웃돈다", () => {
    // eslint-disable-next-line no-console
    console.log(
      `\n[§8.1 판정당] E vs EX 공격 판정 승률 ` +
        `무정보 ${(gap5.bare.attackRollRate * 100).toFixed(1)}% → ` +
        `+정보6+버프3 ${(gap5.informed.attackRollRate * 100).toFixed(1)}% ` +
        `(스펙 예측 13.3% → 31.7%; 양측 공세 스탠스로 Δ가 15→11 로 줄어 실측이 더 높다)\n` +
        `           방어 판정 승률 ${(gap5.bare.defendRollRate * 100).toFixed(1)}% → ` +
        `${(gap5.informed.defendRollRate * 100).toFixed(1)}%\n`,
    );
    const floor = 1 / TOTAL_GAP_CAP / 10; // 2.7% 하한의 여유 있는 표현
    expect(gap5.bare.attackRollRate, "판정당 승률이 DICE-07 하한 아래다").toBeGreaterThan(floor);
    expect(gap5.bare.attackRollRate, "최대 스탯차인데 판정당 승률이 너무 높다").toBeLessThan(0.35);
    expect(
      gap5.informed.attackRollRate - gap5.bare.attackRollRate,
      "정보 보정이 판정당 승률을 못 올린다",
    ).toBeGreaterThanOrEqual(0.03);
  });

  it("§8.1 전투 승률: 정보로 메울 수 있는 격차(2랭크)에서 언더독은 0이 아니고, 정보가 유의하게 끌어올린다", () => {
    const bare = gap2.bare.winRate;
    const informed = gap2.informed.winRate;
    // eslint-disable-next-line no-console
    console.log(
      `\n[§8.1 전투] 2랭크 격차(C vs A) 언더독 전투 승률 ` +
        `${(bare * 100).toFixed(1)}% → ${(informed * 100).toFixed(1)}% ` +
        `(+${((informed - bare) * 100).toFixed(1)}pp)\n`,
    );
    expect(bare, `2랭크 언더독 승률 ${(bare * 100).toFixed(1)}% — 0% 는 원칙 8 위반`).toBeGreaterThan(
      0.01,
    );
    expect(bare, "스탯 우위가 무의미해졌다").toBeLessThan(0.35);
    expect(
      informed - bare,
      `정보 이득 ${((informed - bare) * 100).toFixed(1)}pp — 「정보는 화폐다」가 작동하지 않는다`,
    ).toBeGreaterThanOrEqual(0.03);
  });

  it("격차 사다리: 정보는 두 랭크를 메우고, 최대 격차는 R1 에서 벽으로 남는다", () => {
    // 스펙 §8.1 본문: "정보는 격차를 두 랭크만큼 좁히는 것이다. 격차가 세 랭크 이상이면
    // 정보만으로는 여전히 벽이고, 그때는 DICE-08 의 비례 붕괴 채널로 가야 한다."
    // DICE-08 채널(즉사 판정 / 개인 스킬)은 R2 범위 → R1 에는 없다.
    //
    // 측정 이력: 정보 보정을 명중 판정에만 얹던 시절엔 3랭크가 3.8%, 방어 판정까지
    // 확장(DICE-01 준수)한 뒤 8.0% 로 열렸다 — 정보가 피해 레이스의 양쪽을 다 건드리게 된 결과.
    // 5랭크(E vs EX)는 여전히 0% 이며, 이는 스펙이 예고한 대로 R2 의 몫이다.
    const table = ladder
      .map(
        (row) =>
          `   ${row.gapLabel}: 무정보 ${(row.bare.winRate * 100).toFixed(1)}% → ` +
          `+정보 ${(row.informed.winRate * 100).toFixed(1)}%`,
      )
      .join("\n");
    // eslint-disable-next-line no-console
    console.log(`\n[격차 사다리] 언더독 전투 승률\n${table}\n`);

    // 1~2 랭크는 정보로 살아난다
    expect(gap1.bare.winRate, "1랭크 격차에서 0승").toBeGreaterThan(0);
    expect(gap1.informed.winRate).toBeGreaterThan(gap1.bare.winRate);
    expect(gap2.informed.winRate).toBeGreaterThan(gap2.bare.winRate);

    // 3랭크 이상은 벽 — 그래도 정보가 0 을 0 이상으로 만드는 것까지는 확인한다
    expect(gap3.bare.winRate, "3랭크 무정보에서 승리가 나오면 스탯 격차가 무의미해진 것").toBeLessThan(
      0.03,
    );
    expect(
      gap3.informed.winRate,
      "3랭크에서 정보를 다 모아도 단 1승도 못 하면 정보 채널이 완전히 죽은 것",
    ).toBeGreaterThan(0);

    // 최대 격차(5랭크)는 R1 에서 사실상 0 — 회귀 감시를 위해 상한만 걸어둔다
    expect(gap5.informed.winRate).toBeLessThan(0.05);
  });

  it("스탯 우위는 여전히 결정적이다 (EX vs E 는 압도)", () => {
    expect(favorite.winRate).toBeGreaterThan(0.9);
  });

  // ─────────────── ③ 0% 금지 (DICE-07 / 원칙 8) ───────────────

  it("스펙이 승리 가능하다고 말하는 매치업에서 200전 0승이 나오지 않는다", () => {
    const winnable = [
      ...mirrors,
      gap1.bare,
      gap1.informed,
      gap2.bare,
      gap2.informed,
      favorite,
      archerVsSaber,
      saberVsArcher,
      assassinVsBerserker,
    ];
    const zeros = winnable.filter((s) => s.playerWins === 0).map((s) => s.label);
    expect(zeros, `0승 매치업(구조적 0% 금지 위반): ${zeros.join(", ")}`).toEqual([]);
    // 역방향 대조군(favorite)은 "적이 0승"이 기대 결과라 제외한다.
    const shutouts = winnable
      .filter((s) => s !== favorite && s.enemyWins === 0)
      .map((s) => s.label);
    expect(shutouts, `상대가 0승인 매치업: ${shutouts.join(", ")}`).toEqual([]);
  });

  it("모든 매치업에서 판정 자체는 0% 가 아니다 (DICE-07 의 진짜 보장)", () => {
    for (const stats of collected) {
      if (stats.attackRolls < 50) continue;
      expect(
        stats.attackRollRate,
        `${stats.label}: 공격 판정 승률 0% — 캡이 새고 있다`,
      ).toBeGreaterThan(0);
    }
  });

  // ─────────────── ④ 클래스 간합 (CBT-11) ───────────────

  it("간합이 어긋나는 대전(아처 vs 세이버)이 세이버 미러보다 길다", () => {
    const cross = (archerVsSaber.avgTurns + saberVsArcher.avgTurns) / 2;
    // eslint-disable-next-line no-console
    console.log(
      `\n[CBT-11 간합] 세이버 미러 ${saberMirror.avgTurns.toFixed(2)}턴 / ` +
        `아처 미러 ${archerMirror.avgTurns.toFixed(2)}턴 / ` +
        `아처↔세이버 교차 ${cross.toFixed(2)}턴\n` +
        `   해석: 최적 간합이 어긋나는 교차전은 접근·후퇴 턴이 끼어 길어진다. ` +
        `아처 미러는 양측이 같은 원거리대(2~3)에 머물러 오히려 짧다 — 간합계는 살아 있다.\n`,
    );
    expect(
      cross,
      `아처↔세이버 교차전 ${cross.toFixed(2)}턴 이 세이버 미러 ${saberMirror.avgTurns.toFixed(2)}턴 ` +
        `보다 짧다 — 간합 시스템이 전투 길이에 영향을 못 주고 있다`,
    ).toBeGreaterThan(saberMirror.avgTurns);
  });

  // ─────────────── ⑤ 종결 위생 ───────────────

  it("NaN/음수 HP·게이지, 턴 초과, 잔류 pendingRoll 이 없다", () => {
    expect(HYGIENE_FAILURES.slice(0, 20), HYGIENE_FAILURES.slice(0, 20).join("\n")).toEqual([]);
  });

  it("모든 전투가 유효한 종결 사유를 갖는다", () => {
    const VALID: CombatEndReason[] = [
      "playerWin",
      "enemyWin",
      "playerEscaped",
      "enemyEscaped",
      "truce",
      "turnCap",
    ];
    for (const stats of collected) {
      const counted = VALID.reduce((sum, r) => sum + stats.reasons[r], 0);
      expect(counted, `${stats.label}: 사유 합계 불일치`).toBe(stats.battles);
    }
  });

  it("turnCap 종결이 전체의 20% 를 넘지 않는다 (전투 교착 지표)", () => {
    const total = collected.reduce((s, m) => s + m.battles, 0);
    const caps = collected.reduce((s, m) => s + m.reasons.turnCap, 0);
    const rate = caps / total;
    // eslint-disable-next-line no-console
    console.log(`\n[turnCap] ${caps}/${total} = ${(rate * 100).toFixed(2)}%\n`);
    expect(rate, `turnCap 비율 ${(rate * 100).toFixed(1)}% — 전투가 상시 교착이다`).toBeLessThanOrEqual(
      0.2,
    );
  });
});

// ═══════════════════ 풀게임 결과 분포 (30 시드) ═══════════════════

const BASIC_CLASSES: ServantClass[] = [
  "Saber",
  "Archer",
  "Lancer",
  "Rider",
  "Caster",
  "Assassin",
  "Berserker",
];
const WAR_PARTICIPANTS = BASIC_CLASSES.map((cls, i) => mkServant(9801 + i, cls, "B"));

const dispatch = (s: GameState, a: GameAction): GameState => gameReducer(s, a);

/**
 * 헤드리스 플레이어 정책.
 *   aggressive = 조우를 전부 수락(붙는다)  /  cautious = 물러설 수 있으면 물러선다
 * 두 정책의 결과 분포 차이가 곧 "플레이 선택이 승패에 영향을 주는가" 의 척도다.
 */
function makeStep(policy: "aggressive" | "cautious") {
  return function step(state: GameState): GameState {
  if (state.pendingRoll) return dispatch(state, { type: "confirmRoll" });
  const seals = playerFaction(state)?.commandSeals ?? 0;

  switch (state.phase) {
    case "intro":
    case "dayActions":
    case "nightActions":
    case "nightEnd":
      return dispatch(state, { type: "endSegment" });
    case "encounterPrompt": {
      const seed = opsOf(state).pendingEncounters[0];
      if (!seed) return dispatch(state, { type: "endSegment" });
      return policy === "cautious" && seed.canDecline
        ? dispatch(state, { type: "declineEncounter", seedIndex: 0 })
        : dispatch(state, { type: "acceptEncounter", seedIndex: 0 });
    }
    case "beheadPrompt":
      return dispatch(state, { type: "beheadDecision", useSeal: seals > 0 });
    case "betrayalPrompt":
      return dispatch(state, { type: "betrayalDecision", useSeal: seals > 0 });
    case "manaSupplyPrompt":
      return dispatch(state, { type: "skipManaSupply" });
    case "combatIntro":
    case "combatActionSelect": {
      const candidates: GameAction[] = [
        { type: "combatCommand", command: { kind: "attack", move: "advance" } },
        { type: "combatCommand", command: { kind: "attack", move: "hold" } },
        { type: "combatCommand", command: { kind: "attack", move: "retreat" } },
        { type: "combatCommand", command: { kind: "evade" } },
        { type: "combatCommand", command: { kind: "stance", stance: "offense" } },
      ];
      for (const action of candidates) {
        const next = dispatch(state, action);
        if (next !== state) return next;
      }
      throw new Error("전투 소프트락: 합법 커맨드가 없다");
    }
    case "npResponsePrompt":
      return dispatch(state, { type: "npResponse", choice: "evade" });
    case "combatTurnResolve":
      return dispatch(state, { type: "advancePhase" });
    case "combatEnd":
      return dispatch(state, { type: "closeCombat" });
    case "grailWish":
      return dispatch(state, { type: "setWish", wish: "밸런스 검증" });
    case "memoir":
      return dispatch(state, { type: "advancePhase" });
    default:
      return state;
  }
  };
}

interface WarRun {
  outcomes: Record<string, number>;
  endDays: number[];
  avgEndDay: number;
}

function runWars(policy: "aggressive" | "cautious", count = 30): WarRun {
  const step = makeStep(policy);
  const outcomes: Record<string, number> = {};
  const endDays: number[] = [];

  for (let n = 0; n < count; n++) {
    let s = createNewGame({
      seed: `war-${String(n).padStart(2, "0")}`,
      participants: WAR_PARTICIPANTS,
      playerServantId: WAR_PARTICIPANTS[0].id,
      fateSetting: 3,
    });
    let terminated = false;
    for (let i = 0; i < 8000; i++) {
      if (s.phase === "gameOver") {
        terminated = true;
        break;
      }
      const next = step(s);
      if (next === s) throw new Error(`진행 정지: war-${n} phase=${String(s.phase)}`);
      s = next;
    }
    const outcome = terminated ? (opsOf(s).outcome ?? "null") : "STALLED";
    outcomes[outcome] = (outcomes[outcome] ?? 0) + 1;
    endDays.push(s.day);
  }

  return {
    outcomes,
    endDays,
    avgEndDay: endDays.reduce((a, b) => a + b, 0) / endDays.length,
  };
}

describe("T17 풀게임 결과 분포 (30 시드 × 2 정책)", () => {
  const aggressive = runWars("aggressive");
  const cautious = runWars("cautious");

  it("두 정책 모두 30 시드 전부 종결한다", () => {
    // eslint-disable-next-line no-console
    console.log(
      `\n── T17 풀게임 30 시드 ──\n` +
        `호전적: ${JSON.stringify(aggressive.outcomes)} 평균 종료일 ${aggressive.avgEndDay.toFixed(2)} ` +
        `(min ${Math.min(...aggressive.endDays)} / max ${Math.max(...aggressive.endDays)})\n` +
        `소극적: ${JSON.stringify(cautious.outcomes)} 평균 종료일 ${cautious.avgEndDay.toFixed(2)} ` +
        `(min ${Math.min(...cautious.endDays)} / max ${Math.max(...cautious.endDays)})\n`,
    );
    for (const run of [aggressive, cautious]) {
      expect(run.outcomes.STALLED ?? 0, "종결 실패한 시드가 있다").toBe(0);
      expect(run.outcomes.null ?? 0, "승패 미결정 시드가 있다").toBe(0);
      for (const day of run.endDays) expect(day).toBeLessThanOrEqual(MAX_DAYS);
    }
  });

  it("승리와 패배가 둘 다 발생한다 (한쪽만 나오면 게임이 고장난 것)", () => {
    const victories = (aggressive.outcomes.victory ?? 0) + (cautious.outcomes.victory ?? 0);
    const defeats = (aggressive.outcomes.defeat ?? 0) + (cautious.outcomes.defeat ?? 0);
    expect(victories, `승리 0회 — 호전 ${JSON.stringify(aggressive.outcomes)} / 소극 ${JSON.stringify(cautious.outcomes)}`).toBeGreaterThan(0);
    expect(defeats, `패배 0회 — 호전 ${JSON.stringify(aggressive.outcomes)} / 소극 ${JSON.stringify(cautious.outcomes)}`).toBeGreaterThan(0);
  });

  it("[FINDING] 플레이 선택이 결과를 바꾼다 — 소극적 정책이 호전적 정책보다 오래 산다", () => {
    // eslint-disable-next-line no-console
    console.log(
      `[정책 대조] 평균 생존일 호전적 ${aggressive.avgEndDay.toFixed(2)} vs ` +
        `소극적 ${cautious.avgEndDay.toFixed(2)}\n`,
    );
    expect(
      cautious.avgEndDay,
      "조우를 피해도 생존일이 늘지 않는다 — 도주/회피 선택지가 무의미하다",
    ).toBeGreaterThan(aggressive.avgEndDay);
  });
});
