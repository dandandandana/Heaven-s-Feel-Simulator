// OWNED BY T3 (MAP) — 시야 / 은폐 대항 (스펙 §9.3, MAP-05/06).
//
//   거리 ≤ 2            → 은폐 불문 **무조건 상호 발견** ("최소한의 저항선")
//   3 ~ 시야범위        → 대항 판정: 관측측 [행운 + 감지] vs 은신측 [행운 + 기척차단 + 지형]
//   시야범위 초과       → 스쳐 지나간다
//
// 결과는 EncounterSeed 배열로만 돌려준다. 조우 진입(초기 거리 CBT-23), 미행,
// lastKnown 갱신은 각각 T10(encounter)·T5(intel) 도메인의 몫이다 — 여기서 건드리지 않는다.

import type { NodeId } from "../base";
import type { LogEntry } from "../base";
import type { RollModifier } from "../diceTypes";
import type { FactionState } from "../factionTypes";
import type { GameState } from "../state";
import { factionById } from "../state";
import { resolveRollNow, statBonus } from "../dice";
import { statRankToScore } from "../../data/types";
import type { ServantClass } from "../../data/types";
import {
  AUTO_DETECT_RANGE,
  VISION_BASE,
  VISION_BY_CLASS,
  VISION_DISTANCE_PENALTY,
  VISION_MAX,
} from "../../data/config/map";
import { DISTRICT_BY_ID, NODE_BY_ID } from "../../data/map/fuyuki";
import { districtOf, nodeDistance } from "./movement";

/** 조우 리듀서(T10)가 소비하는 발견 1건 */
export interface EncounterSeed {
  detectorId: number;
  detectedId: number;
  /** 양측이 서로를 발견했는가 (거리 2 중립 진입 — CBT-23) */
  mutual: boolean;
  /** 발견당한 쪽이 있던 노드 */
  node: NodeId;
}

/**
 * 진영별 스킬 효과 보정.
 * INTEGRATION(orchestrator): 값은 effects 시스템(T9 classSkills — 기척차단/기척감지/천리안)
 * 이 만들어 넘긴다. 여기서는 스킬 문자열을 해석하지 않는다.
 */
export interface VisionSkillBonus {
  /** 은폐 판정 보정 (기척 차단 등) */
  conceal: number;
  /** 발견 판정 보정 (기척 감지 등) */
  detect: number;
  /** 시야 **거리** 자체를 늘리는 효과 (천리안 등, vision_bonus 프리미티브) */
  visionBonus?: number;
}

/** 클래스 시야 (OPEN-05). 스킬 보너스는 caller 가 더해 넘긴다. */
export function visionRange(servantClass: ServantClass, bonus = 0): number {
  const base = VISION_BY_CLASS[servantClass] ?? VISION_BASE;
  return Math.max(1, Math.min(VISION_MAX, base + bonus));
}

function luckBonus(state: GameState, faction: FactionState): number {
  const servant = state.servantMap[faction.servantId];
  const score = servant ? statRankToScore(servant.stats.luck) : null;
  return statBonus(score ?? 5.5);
}

function servantClassOf(state: GameState, faction: FactionState): ServantClass {
  return state.servantMap[faction.servantId]?.class ?? "Saber";
}

function districtStealth(node: NodeId): number {
  const district = districtOf(node);
  return (district && DISTRICT_BY_ID.get(district)?.stealthMod) ?? 0;
}

function districtExposure(node: NodeId): number {
  const district = districtOf(node);
  return (district && DISTRICT_BY_ID.get(district)?.exposureMod) ?? 0;
}

/** 관측측 보정 묶음 (DiceRollCard 표기용으로도 그대로 쓸 수 있다) */
export function observerMods(
  state: GameState,
  observer: FactionState,
  hiderNode: NodeId,
  detect: number,
  distance: number,
): RollModifier[] {
  return [
    { key: "mod.stat.luck", kind: "stat", value: luckBonus(state, observer) },
    { key: "mod.skill.detection", kind: "skill", value: detect },
    { key: "mod.situation.areaExposure", kind: "situation", value: districtExposure(hiderNode) },
    {
      key: "mod.situation.visionDistance",
      kind: "situation",
      value: -(distance - AUTO_DETECT_RANGE) * VISION_DISTANCE_PENALTY,
    },
  ];
}

/** 은신측 보정 묶음 */
export function hiderMods(
  state: GameState,
  hider: FactionState,
  conceal: number,
): RollModifier[] {
  const node = hider.servantNode;
  return [
    { key: "mod.stat.luck", kind: "stat", value: luckBonus(state, hider) },
    { key: "mod.skill.presenceConcealment", kind: "skill", value: conceal },
    {
      key: "mod.situation.areaConcealment",
      kind: "situation",
      value: (NODE_BY_ID.get(node)?.concealMod ?? 0) + districtStealth(node),
    },
  ];
}

function bonusOf(
  skillBonuses: Record<number, VisionSkillBonus>,
  id: number,
): VisionSkillBonus {
  return skillBonuses[id] ?? { conceal: 0, detect: 0 };
}

function visionLog(
  state: GameState,
  observerId: number,
  hiderId: number,
  node: NodeId,
  spotted: boolean,
  rollRef?: number,
): LogEntry {
  const entry: LogEntry = {
    day: state.day,
    segment: state.segment,
    phase: String(state.phase),
    key: spotted ? "log.map.vision.spotted" : "log.map.vision.missed",
    params: { observer: observerId, hider: hiderId, node: String(node) },
  };
  if (rollRef !== undefined) entry.rollRef = rollRef;
  return entry;
}

/**
 * 세그먼트 시야 처리. 생존 진영의 **서번트 위치** 쌍마다 1회씩 판정한다.
 *
 * 무작위성은 state.rng 를 통과하는 resolveRollNow(T2)로만 흐른다 — 굴림이 rollLog 에
 * 남아 리플레이 결정성이 유지된다. (그래서 별도 Rng 인자를 받지 않는다.)
 *
 * INTEGRATION(orchestrator): 플레이어가 은신측/관측측인 대항은 원래 beginRoll 로
 * pendingRoll(운명점 재굴림 가능)을 태워야 한다. resume 컨텍스트는 이미 준비돼 있다 —
 *   { kind: "concealContest", observerId, hiderId }  (mapTypes.MapResume)
 * R1 통합 시 플레이어 쌍만 beginRoll 경로로 분기하고 나머지는 여기 인라인을 쓰면 된다.
 */
export function runVisionPhase(
  state: GameState,
  skillBonuses: Record<number, VisionSkillBonus>,
): { state: GameState; encounters: EncounterSeed[] } {
  const encounters: EncounterSeed[] = [];
  const alive = state.factions.filter((f) => f.servantAlive).sort((a, b) => a.id - b.id);

  let next = state;

  for (let i = 0; i < alive.length; i++) {
    for (let j = i + 1; j < alive.length; j++) {
      const a = factionById(next, alive[i].id) ?? alive[i];
      const b = factionById(next, alive[j].id) ?? alive[j];
      const distance = nodeDistance(a.servantNode, b.servantNode);
      if (!Number.isFinite(distance)) continue;

      // ① 2칸 이내 = 무조건 상호 발견
      if (distance <= AUTO_DETECT_RANGE) {
        encounters.push({
          detectorId: a.id,
          detectedId: b.id,
          mutual: true,
          node: b.servantNode,
        });
        next = {
          ...next,
          log: [...next.log, visionLog(next, a.id, b.id, b.servantNode, true)],
        };
        continue;
      }

      // ② 3칸 이상 = 방향별 은폐 대항
      const pairs: { observer: FactionState; hider: FactionState }[] = [
        { observer: a, hider: b },
        { observer: b, hider: a },
      ];
      const spotted: boolean[] = [];

      for (const { observer, hider } of pairs) {
        const range = visionRange(
          servantClassOf(next, observer),
          bonusOf(skillBonuses, observer.id).visionBonus ?? 0,
        );
        if (distance > range) {
          spotted.push(false);
          continue;
        }

        const rolled = resolveRollNow(
          next,
          {
            mods: observerMods(
              next,
              observer,
              hider.servantNode,
              bonusOf(skillBonuses, observer.id).detect,
              distance,
            ),
            opposedMods: hiderMods(next, hider, bonusOf(skillBonuses, hider.id).conceal),
            // 동점은 은신측 승 — 숨은 쪽이 이득을 본다
            advantaged: "b",
          },
          {
            actorFactionId: observer.id,
            purposeKey: "roll.purpose.vision",
            vsFactionId: hider.id,
            hideMods: !observer.isPlayer,
          },
        );

        const won = rolled.record.opposed?.won === true;
        next = {
          ...rolled.state,
          log: [
            ...rolled.state.log,
            visionLog(
              rolled.state,
              observer.id,
              hider.id,
              hider.servantNode,
              won,
              rolled.state.rollLog.length - 1,
            ),
          ],
        };
        spotted.push(won);
      }

      const [aSpots, bSpots] = spotted;
      if (aSpots && bSpots) {
        encounters.push({ detectorId: a.id, detectedId: b.id, mutual: true, node: b.servantNode });
      } else if (aSpots) {
        encounters.push({ detectorId: a.id, detectedId: b.id, mutual: false, node: b.servantNode });
      } else if (bSpots) {
        encounters.push({ detectorId: b.id, detectedId: a.id, mutual: false, node: a.servantNode });
      }
    }
  }

  return { state: next, encounters };
}
