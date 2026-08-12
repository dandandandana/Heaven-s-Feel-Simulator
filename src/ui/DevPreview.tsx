import { useMemo, useState } from "react";
import PortraitStage from "./layout/PortraitStage";
import ScriptRunner from "./script/ScriptRunner";
import MapViewport, { type MapEnemyMarker, type MapSegment } from "./map/MapViewport";
import ServantPanel from "./panels/ServantPanel";
import IntelPanel, { type IntelPanelEntry } from "./panels/IntelPanel";
import ChroniclePanel, { type ChroniclePanelEntry } from "./panels/ChroniclePanel";
import SupplyPanel from "./supply/SupplyPanel";
import MemoirScreen, { type MemoirHeader } from "./screens/MemoirScreen";
import type { ScriptEvent } from "../text/scriptTypes";
import { nodeId } from "../core/base";
import type { NodeId } from "../core/base";
import { makeFixtureState, makeFixturePendingRoll, FIXTURE_SERVANTS } from "../core/fixtures";
import { fogLevelView, infoBonus } from "../core/systems/intel";
import { estimateWinRate, displayWinRate } from "../core/systems/winrateEstimate";
import type { IntelState } from "../core/intelTypes";
import type { SupplyMethod } from "../core/manaTypes";
import type { NarrativeLine } from "../text/narrativeTypes";
import CombatScreen from "./combat/CombatScreen";
import DiceRollCard from "./combat/DiceRollCard";
import DistanceGauge from "./combat/DistanceGauge";
import StatusIcons from "./combat/StatusIcons";
import NpCinematic from "./combat/NpCinematic";
import NpResponseMenu, { type NpResponseOption } from "./combat/NpResponseMenu";
import type { PendingRoll } from "../core/state";
import type {
  CombatCommand,
  CombatantState,
  CombatState,
  NpResponse,
  StatusInstance,
} from "../core/combatTypes";
import type { RollOutcome, RollRecord } from "../core/diceTypes";
import { CLASS_COLORS } from "../data/types";

// ?preview=1 로 진입하는 독립 프리뷰 화면. PortraitStage + 더미 사이드 패널 +
// ADV/NVL/LOG가 섞인 데모 큐로 스크립트 시스템을 눈으로 검증하기 위한 것.
const DEMO_QUEUE: ScriptEvent[] = [
  {
    id: "intro-1",
    mode: "nvl",
    lines: [
      { text: "후유키 시, 겨울의 끝자락.", effect: "normal", speed: "normal", delay: 200 },
      { text: "제6차 성배전쟁의 서막이 오른다.", effect: "normal", speed: "normal", delay: 400 },
    ],
  },
  {
    id: "encounter-1",
    mode: "adv",
    speaker: { name: "세이버" },
    fx: "flashGold",
    lines: [
      { text: "「...적인가.」", effect: "servant_dialogue", speed: "normal", delay: 200 },
      { text: "「나쁘지 않은 기척이군.」", effect: "servant_dialogue", speed: "normal", delay: 300 },
    ],
  },
  {
    id: "dice-1",
    mode: "log",
    diceRef: 1,
    lines: [{ text: "> 판정 d32 → 27 ★성공★", effect: "normal", speed: "fast", delay: 0 }],
  },
  {
    id: "combat-1",
    mode: "adv",
    fx: "shake",
    lines: [{ text: "세이버의 검이 허공을 갈랐다.", effect: "critical", speed: "fast", delay: 100 }],
  },
  {
    id: "np-1",
    mode: "nvl",
    fx: "flashGold",
    lines: [
      { text: "『황금율의 검(엑스칼리버)』", effect: "np_glow", speed: "slow", delay: 300 },
      { text: "빛이 전장을 뒤덮는다.", effect: "np_glow", speed: "normal", delay: 300 },
    ],
  },
  {
    id: "dice-2",
    mode: "log",
    lines: [{ text: "> 행운 판정 [50 − 15 = 35] → d32 12 ★실패★", effect: "normal", speed: "fast", delay: 0 }],
  },
  {
    id: "outro-1",
    mode: "adv",
    speaker: { name: "내레이션" },
    lines: [{ text: "밤은 다시 고요해졌다.", effect: "stealth_fade", speed: "normal", delay: 200 }],
  },
];

// ── 맵 데모용 픽스처 배선 (T12) ──
// makeFixtureState()의 진영 0(플레이어=세이버)을 기준으로 서번트/마스터
// 위치를 일부러 분리해 MAP-08 "분리 운용" 마커를 시연한다.
// 적 마커 3개: 진영1·3 = 고스트(마지막 확인 위치), 진영5 = 확정 위치.
function buildMapDemoProps() {
  const fixture = makeFixtureState();
  const player = fixture.factions[0];

  const playerServantNode = player.servantNode;
  const playerMasterNode: NodeId = nodeId("miyama-res:crossroads");

  const enemyMarkers: MapEnemyMarker[] = [
    { factionId: fixture.factions[1].id, node: fixture.factions[1].servantNode, ghost: true },
    { factionId: fixture.factions[3].id, node: fixture.factions[3].servantNode, ghost: true },
    { factionId: fixture.factions[5].id, node: fixture.factions[5].servantNode, ghost: false },
  ];

  const selectableNodes: NodeId[] = [
    nodeId("miyama-res:matou-manor"),
    nodeId("miyama-res:crossroads"),
    nodeId("ryuudou:mountain-gate"),
  ];

  return { playerServantNode, playerMasterNode, enemyMarkers, selectableNodes };
}

function MapDemoSection() {
  const [segment, setSegment] = useState<MapSegment>("night");
  const [selectedLog, setSelectedLog] = useState<string[]>([]);
  const demo = useMemo(() => buildMapDemoProps(), []);

  return (
    <div className="w-full flex flex-col gap-3 p-4">
      <div className="flex items-center justify-between">
        <p style={{ color: "var(--color-gold)" }} className="text-sm">
          MapViewport 데모 — 팬/휠줌/핀치, 더블탭 fit, {segment === "day" ? "낮" : "밤"} 팔레트
        </p>
        <button
          type="button"
          onClick={() => setSegment((s) => (s === "day" ? "night" : "day"))}
          className="text-xs px-3 py-1.5 rounded cursor-pointer"
          style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
        >
          {segment === "day" ? "낮 → 밤 전환" : "밤 → 낮 전환"}
        </button>
      </div>

      <MapViewport
        segment={segment}
        playerServantNode={demo.playerServantNode}
        playerMasterNode={demo.playerMasterNode}
        enemyMarkers={demo.enemyMarkers}
        selectableNodes={demo.selectableNodes}
        onNodeSelect={(id) => setSelectedLog((log) => [`노드 선택: ${String(id)}`, ...log].slice(0, 6))}
        onDistrictSelect={(id) => setSelectedLog((log) => [`구역 선택: ${String(id)}`, ...log].slice(0, 6))}
      />

      <div className="text-xs space-y-1" style={{ color: "var(--color-ink-dim)" }}>
        <p style={{ color: "var(--color-gold-dim)" }}>선택 로그 (selectableNodes 데모 — 3개 노드만 탭 가능):</p>
        {selectedLog.length === 0 && <p>아직 선택 없음. 금색 펄스가 있는 노드를 탭해보세요.</p>}
        {selectedLog.map((line, i) => (
          <p key={i} className="font-mono">{line}</p>
        ))}
      </div>
    </div>
  );
}

// ── 패널·기록서 데모용 픽스처 배선 (T15) ──
// makeFixtureState()의 진영 0(플레이어=세이버)을 기준으로 IntelPanel/ChroniclePanel/
// SupplyPanel/MemoirScreen 4개 신규 컴포넌트를 전부 실제 core 타입으로 시연한다.

const INTEL_UNKNOWN_ENEMY = FIXTURE_SERVANTS[1]; // 에미야(아처) — 클래스도 아직 모른다는 설정으로 servant=null
const INTEL_PARTIAL_ENEMY = FIXTURE_SERVANTS[2]; // 쿠 훌린(랜서)
const INTEL_FULL_ENEMY = FIXTURE_SERVANTS[5]; // 랜슬롯(버서커)

function buildIntelDemoEntries(): IntelPanelEntry[] {
  const playerServant = FIXTURE_SERVANTS[0];

  const unknownIntel: IntelState = {
    targetFactionId: 1,
    clues: [],
    trueNameKnown: false,
    lastKnownNode: null,
    lastKnownDay: null,
  };
  const partialIntel: IntelState = {
    targetFactionId: 2,
    clues: ["weapon", "origin"],
    trueNameKnown: false,
    lastKnownNode: nodeId("miyama-res:crossroads"),
    lastKnownDay: 2,
  };
  const fullIntel: IntelState = {
    targetFactionId: 5,
    clues: ["weapon", "origin", "gender", "trait"],
    trueNameKnown: true,
    lastKnownNode: nodeId("harbor:warehouse"),
    lastKnownDay: 3,
  };

  return [
    {
      factionId: 1,
      servant: null,
      intel: unknownIntel,
      fogLevel: fogLevelView(unknownIntel, false),
      winrate: displayWinRate(
        estimateWinRate(playerServant, INTEL_UNKNOWN_ENEMY, infoBonus(unknownIntel)),
        unknownIntel,
      ),
    },
    {
      factionId: 2,
      servant: INTEL_PARTIAL_ENEMY,
      intel: partialIntel,
      fogLevel: fogLevelView(partialIntel, true),
      winrate: displayWinRate(
        estimateWinRate(playerServant, INTEL_PARTIAL_ENEMY, infoBonus(partialIntel)),
        partialIntel,
      ),
      lastSeenLabel: "2일차 밤 · 교차로",
    },
    {
      factionId: 5,
      servant: INTEL_FULL_ENEMY,
      intel: fullIntel,
      fogLevel: fogLevelView(fullIntel, true),
      winrate: displayWinRate(
        estimateWinRate(playerServant, INTEL_FULL_ENEMY, infoBonus(fullIntel)),
        fullIntel,
      ),
      lastSeenLabel: "3일차 밤 · 창고",
    },
  ];
}

const CHRONICLE_DEMO_ENTRIES: ChroniclePanelEntry[] = [
  { id: "c1", day: 1, segment: "밤", text: "성배전쟁의 서막이 올랐다.", kind: "system" },
  { id: "c2", day: 1, segment: "밤", text: "세이버가 후유키 대교로 이동했다.", kind: "normal" },
  { id: "c3", day: 2, segment: "낮", text: "토오사카 저택 부근에서 마력의 흔적을 발견했다.", kind: "normal" },
  { id: "c4", day: 2, segment: "밤", text: "랜서와 조우 — 격전 끝에 무승부.", kind: "combat" },
  { id: "c5", day: 3, segment: "밤", text: "[판정] d32 27 → 성공 — 은신 대항 승리", kind: "system" },
  { id: "c6", day: 3, segment: "밤", text: "창고 부근에서 버서커의 기척이 느껴졌다.", kind: "normal" },
  { id: "c7", day: 3, segment: "밤", text: "마력공급 — 의식: 만족", kind: "system" },
];

const MEMOIR_DEMO_LINES: NarrativeLine[] = [
  { text: "성배전쟁이 시작되었다.", effect: "normal", speed: "normal", delay: 0 },
  { text: "3일차 밤 ── 신도의 영맥에서 화살이 날아왔다.", effect: "normal", speed: "normal", delay: 0 },
  { text: "세이버와 아처가 격돌했다.", effect: "critical", speed: "normal", delay: 0 },
  {
    text: "5일차 낮 ── 교회에서 아틀라스원의 연금술사와 불가침 조약을 맺었다.",
    effect: "normal",
    speed: "normal",
    delay: 0,
  },
  { text: "『약속된 승리의 검(엑스칼리버)』이 어둠을 갈랐다.", effect: "np_glow", speed: "normal", delay: 0 },
  { text: "7일차 밤 ── 그녀는 약속을 지키지 않았다.", effect: "normal", speed: "normal", delay: 0 },
  { text: "랜서가 소멸했다.", effect: "elimination", speed: "normal", delay: 0 },
  { text: "둘의 유대는 조용히 깊어져 갔다.", effect: "servant_dialogue", speed: "normal", delay: 0 },
  { text: "12일차 밤 ── 최후의 결전이 벌어졌다.", effect: "critical", speed: "normal", delay: 0 },
  { text: "세이버가 최후의 일격을 가했다.", effect: "np_glow", speed: "normal", delay: 0 },
];

function buildMemoirHeaderSample(fateUsed: number): MemoirHeader {
  return {
    masterLabel: "이름 없는 일반인",
    servantName: FIXTURE_SERVANTS[0].name,
    servantClass: FIXTURE_SERVANTS[0].class,
    trueNameRevealed: true,
    relationshipArc: "중립 → 최상",
    fateSetting: 3,
    fateUsed,
    resultLabel: "우승",
    endDay: 12,
    rollStats: { total: 84, crits: 6, fumbles: 3, luckSaves: 2 },
  };
}

interface PanelsDemoSectionProps {
  supplyLog: string[];
  onSupply: (method: SupplyMethod, input: number) => void;
  onSkip: () => void;
  fateUsed: number;
  onToggleFateUsed: () => void;
  onOpenMemoir: () => void;
}

function PanelsDemoSection({
  supplyLog,
  onSupply,
  onSkip,
  fateUsed,
  onToggleFateUsed,
  onOpenMemoir,
}: PanelsDemoSectionProps) {
  const fixture = useMemo(() => makeFixtureState(), []);
  const faction = fixture.factions[0];
  const servant = FIXTURE_SERVANTS[0];

  return (
    <div className="w-full flex flex-col gap-4 p-4">
      <p style={{ color: "var(--color-gold)" }} className="text-sm">
        패널·기록서 데모 — 좌: ServantPanel / 우: IntelPanel+ChroniclePanel / 중앙: SupplyPanel+MemoirScreen
      </p>

      <SupplyPanel faction={faction} servant={servant} apLeft={2} onSupply={onSupply} onSkip={onSkip} />

      <div className="text-xs space-y-1 font-mono" style={{ color: "var(--color-ink-dim)" }}>
        <p style={{ color: "var(--color-gold-dim)" }}>공급 이벤트 로그:</p>
        {supplyLog.length === 0 && <p>아직 이벤트 없음.</p>}
        {supplyLog.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>

      <div className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid var(--color-line)" }}>
        <label className="flex items-center gap-2 text-xs" style={{ color: "var(--color-ink-dim)" }}>
          <input type="checkbox" checked={fateUsed === 0} onChange={onToggleFateUsed} />
          MemoirScreen 샘플 — 운명점 미사용(0) 강조 라인 보기
        </label>
        <button
          type="button"
          onClick={onOpenMemoir}
          className="text-xs px-3 py-1.5 rounded cursor-pointer self-start"
          style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
        >
          기록서 전체화면으로 열기
        </button>
      </div>
    </div>
  );
}

// ── 전투 UI 데모용 픽스처 배선 (T13) ──
// makeFixtureState()의 진영 0(플레이어=세이버)·1(적=에미야/아처)을 기준으로
// CombatState를 직접 조립한다 (core/fixtures.ts는 T1 소유라 combat 픽스처가 없다 — 여기서만 만든다).

function mkDemoCombatant(
  factionId: number,
  hp: number,
  npGauge: number,
  statuses: StatusInstance[] = [],
): CombatantState {
  return {
    factionId,
    hp,
    npGauge,
    stance: "offense",
    statuses,
    npUnveiled: false,
    postureBrokenTurns: 0,
    luckSaveUsed: false,
    distanceHeld4: 0,
  };
}

const COMBAT_DEMO_STATE: CombatState = {
  turn: 3,
  distance: 2,
  player: mkDemoCombatant(0, 74, 62, [{ id: "bleed", stacks: 1, turns: 2 }]),
  enemy: mkDemoCombatant(1, 88, 0, [{ id: "fear", stacks: 2, turns: 1 }]),
  pendingNp: null,
  truce: false,
  ended: null,
  initialDistanceChooser: "player",
  initiative: "player",
};

const ALL_STATUSES_DEMO: StatusInstance[] = [
  { id: "curse", stacks: 1, turns: 3 },
  { id: "fear", stacks: 2, turns: 1 },
  { id: "stun", stacks: 1, turns: 1 },
  { id: "skillSeal", stacks: 1, turns: 2 },
  { id: "npSeal", stacks: 1, turns: 4 },
  { id: "bleed", stacks: 3, turns: 2 },
  { id: "daze", stacks: 1, turns: 1 },
];

const NP_RESPONSE_DEMO_OPTIONS: NpResponseOption[] = [
  { choice: "evade", enabled: true },
  { choice: "guard", enabled: false, reasonKey: "combat.npResponse.reason.trueNameUnknown" },
  { choice: "sealEscape", enabled: true },
  { choice: "disengage", enabled: true },
  { choice: "counterNp", enabled: false, reasonKey: "combat.npResponse.reason.trueNameUnknown" },
];

const ENEMY_DICE_DEMO_RECORD: RollRecord = {
  id: 99,
  day: 3,
  turn: 3,
  actorFactionId: 1,
  purposeKey: "roll.purpose.evade",
  result: {
    natural: 27,
    mods: [
      { key: "mod.stat.agility", kind: "stat", value: 4.5 },
      { key: "mod.skill.presenceConcealment", kind: "skill", value: 3 },
    ],
    modTotal: 7.5,
    total: 34.5,
    dc: 22,
    outcome: "success",
    margin: 12.5,
    capsApplied: { skillCap: false, gapCap: false },
  },
  rerollCount: 0,
  hideMods: true,
};

function computeDemoOutcome(natural: number, total: number, dc: number): RollOutcome {
  if (natural === 32) return "critSuccess";
  if (natural === 1) return "critFailure";
  return total >= dc ? "success" : "failure";
}

/** 재굴림 시 눈만 새로 뽑고 나머지(보정 내역)는 그대로 유지한 PendingRoll. */
function buildDemoPendingRoll(rerollsUsed: number): PendingRoll {
  const base = makeFixturePendingRoll();
  const natural = 1 + Math.floor(Math.random() * 32);
  const dc = base.record.result.dc ?? 22;
  const total = natural + base.record.result.modTotal;
  return {
    ...base,
    rerollsUsed,
    record: {
      ...base.record,
      rerollCount: rerollsUsed,
      result: {
        ...base.record.result,
        natural,
        total,
        margin: total - dc,
        outcome: computeDemoOutcome(natural, total, dc),
      },
    },
  };
}

const DEMO_FATE_SETTING = 3;

function CombatDemoSection() {
  const [phase, setPhase] = useState<"diceResult" | "combatActionSelect" | "npResponsePrompt">("diceResult");
  const [rerollsUsed, setRerollsUsed] = useState(0);
  const [rollNonce, setRollNonce] = useState(0);
  const [combatLog, setCombatLog] = useState<string[]>([]);
  const [showCinematic, setShowCinematic] = useState(false);

  const pendingRoll = useMemo(
    () => (phase === "diceResult" ? buildDemoPendingRoll(rerollsUsed) : null),
    // rollNonce는 재굴림을 누를 때마다 눈을 다시 뽑기 위한 트리거일 뿐 값 자체는 안 읽는다.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [phase, rollNonce],
  );

  const gameState = useMemo(
    () =>
      makeFixtureState({
        combat: COMBAT_DEMO_STATE,
        phase,
        pendingRoll,
        fate: { setting: DEMO_FATE_SETTING, totalRerolls: rerollsUsed },
      }),
    [phase, pendingRoll, rerollsUsed],
  );

  const handleCommand = (command: CombatCommand) => {
    setCombatLog((log) => [`커맨드: ${command.kind}`, ...log].slice(0, 6));
    if (command.kind === "npUnveil") setPhase("npResponsePrompt");
  };
  const handleNpResponse = (choice: NpResponse) => {
    setCombatLog((log) => [`대응 선택: ${choice}`, ...log].slice(0, 6));
    setPhase("combatActionSelect");
  };
  const handleConfirmRoll = () => {
    setCombatLog((log) => ["판정 확정", ...log].slice(0, 6));
    setRerollsUsed(0);
    setPhase("combatActionSelect");
  };
  const handleRerollDice = () => {
    setRerollsUsed((n) => Math.min(DEMO_FATE_SETTING, n + 1));
    setRollNonce((n) => n + 1);
  };

  return (
    <div className="w-full flex flex-col gap-4 p-4">
      <p style={{ color: "var(--color-gold)" }} className="text-sm">
        전투 UI 데모 (T13) — CombatScreen 조립 + 개별 컴포넌트
      </p>

      <div style={{ border: "1px solid var(--color-line)", borderRadius: "8px", minHeight: "420px" }}>
        <CombatScreen
          state={gameState}
          onCommand={handleCommand}
          onNpResponse={handleNpResponse}
          onConfirmRoll={handleConfirmRoll}
          onRerollDice={handleRerollDice}
        />
      </div>

      <div className="text-xs font-mono space-y-1" style={{ color: "var(--color-ink-dim)" }}>
        <p style={{ color: "var(--color-gold-dim)" }}>CombatScreen 이벤트 로그:</p>
        {combatLog.length === 0 && <p>아직 이벤트 없음.</p>}
        {combatLog.map((line, i) => (
          <p key={i}>{line}</p>
        ))}
      </div>

      <div className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid var(--color-line)" }}>
        <p style={{ color: "var(--color-gold)" }} className="text-sm">
          DistanceGauge — 거리별 (세이버 vs 아처)
        </p>
        {([0, 1, 2, 3, 4] as const).map((d) => (
          <DistanceGauge
            key={d}
            distance={d}
            playerClass="Saber"
            enemyClass="Archer"
            playerName="세이버"
            enemyName="에미야"
            enemyMasked={false}
          />
        ))}
      </div>

      <div className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid var(--color-line)" }}>
        <p style={{ color: "var(--color-gold)" }} className="text-sm">
          StatusIcons — 7종 전부
        </p>
        <StatusIcons statuses={ALL_STATUSES_DEMO} />
      </div>

      <div className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid var(--color-line)" }}>
        <p style={{ color: "var(--color-gold)" }} className="text-sm">
          NpCinematic — 보구 개방 연출
        </p>
        <button
          type="button"
          onClick={() => setShowCinematic(true)}
          className="text-xs px-3 py-1.5 rounded cursor-pointer self-start"
          style={{ border: "1px solid var(--color-gold-dim)", color: "var(--color-gold)" }}
        >
          연출 재생 (탭하여 스킵 가능)
        </button>
      </div>

      <div className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid var(--color-line)" }}>
        <p style={{ color: "var(--color-gold)" }} className="text-sm">
          NpResponseMenu — 잠긴 선택지 2개 (진명 미특정)
        </p>
        <NpResponseMenu
          options={NP_RESPONSE_DEMO_OPTIONS}
          onChoose={(c) => setCombatLog((log) => [`(독립 데모) 대응 선택: ${c}`, ...log].slice(0, 6))}
        />
      </div>

      <div className="flex flex-col gap-2 pt-2" style={{ borderTop: "1px solid var(--color-line)" }}>
        <p style={{ color: "var(--color-gold)" }} className="text-sm">
          DiceRollCard — 적 굴림 (보정 비공개, DICE-06)
        </p>
        <DiceRollCard
          record={ENEMY_DICE_DEMO_RECORD}
          isPlayer={false}
          rerollsUsed={0}
          fateSetting={DEMO_FATE_SETTING}
          onConfirm={() => {}}
          onReroll={() => {}}
        />
      </div>

      {showCinematic && (
        <NpCinematic
          servantName={FIXTURE_SERVANTS[0].name}
          npName={FIXTURE_SERVANTS[0].noblePhantasm.name}
          npRuby={FIXTURE_SERVANTS[0].noblePhantasm.ruby}
          npRank={FIXTURE_SERVANTS[0].noblePhantasm.rank}
          classColor={CLASS_COLORS[FIXTURE_SERVANTS[0].class]}
          skippable
          onDone={() => setShowCinematic(false)}
        />
      )}
    </div>
  );
}

export default function DevPreview() {
  const queue = useMemo(() => DEMO_QUEUE, []);
  const [tab, setTab] = useState<"script" | "map" | "panels" | "combat">("script");
  const [supplyLog, setSupplyLog] = useState<string[]>([]);
  const [fateUsed, setFateUsed] = useState(2);
  const [showMemoir, setShowMemoir] = useState(false);

  const intelEntries = useMemo(() => buildIntelDemoEntries(), []);

  const handleSupply = (method: SupplyMethod, input: number) => {
    setSupplyLog((log) => [`공급 개시: ${method} / 투입량 ${input}`, ...log].slice(0, 6));
  };
  const handleSkip = () => {
    setSupplyLog((log) => ["오늘 밤은 넘어간다", ...log].slice(0, 6));
  };

  if (showMemoir) {
    return (
      <MemoirScreen
        header={buildMemoirHeaderSample(fateUsed)}
        lines={MEMOIR_DEMO_LINES}
        onRestart={() => setShowMemoir(false)}
        onCopyText={() => setSupplyLog((log) => ["기록 복사 클릭됨", ...log].slice(0, 6))}
      />
    );
  }

  return (
    <PortraitStage
      left={
        tab === "panels" ? (
          <ServantPanel servant={FIXTURE_SERVANTS[0]} faction={makeFixtureState().factions[0]} />
        ) : (
          <div className="text-sm space-y-2" style={{ color: "var(--color-ink-dim)" }}>
            <p style={{ color: "var(--color-gold)" }}>서번트 패널 (더미)</p>
            <p>세이버 · HP 100 · 호감도 신뢰</p>
          </div>
        )
      }
      right={
        tab === "panels" ? (
          <div className="flex flex-col gap-4 h-full">
            <IntelPanel entries={intelEntries} />
            <div style={{ flex: 1, minHeight: "160px" }}>
              <ChroniclePanel entries={CHRONICLE_DEMO_ENTRIES} />
            </div>
          </div>
        ) : (
          <div className="text-sm space-y-2" style={{ color: "var(--color-ink-dim)" }}>
            <p style={{ color: "var(--color-gold)" }}>연대기 / 단서 패널 (더미)</p>
            <p>1일차 밤 — 조우 없음</p>
          </div>
        )
      }
    >
      <div className="flex" style={{ borderBottom: "1px solid var(--color-line)" }}>
        <button
          type="button"
          onClick={() => setTab("script")}
          className="flex-1 text-xs py-2 cursor-pointer"
          style={{ color: tab === "script" ? "var(--color-gold)" : "var(--color-ink-dim)" }}
        >
          스크립트 데모
        </button>
        <button
          type="button"
          onClick={() => setTab("map")}
          className="flex-1 text-xs py-2 cursor-pointer"
          style={{ color: tab === "map" ? "var(--color-gold)" : "var(--color-ink-dim)" }}
        >
          맵 데모
        </button>
        <button
          type="button"
          onClick={() => setTab("panels")}
          className="flex-1 text-xs py-2 cursor-pointer"
          style={{ color: tab === "panels" ? "var(--color-gold)" : "var(--color-ink-dim)" }}
        >
          패널·기록서
        </button>
        <button
          type="button"
          onClick={() => setTab("combat")}
          className="flex-1 text-xs py-2 cursor-pointer"
          style={{ color: tab === "combat" ? "var(--color-gold)" : "var(--color-ink-dim)" }}
        >
          전투
        </button>
      </div>

      {tab === "script" && <ScriptRunner queue={queue} onDrained={() => {}} />}
      {tab === "map" && <MapDemoSection />}
      {tab === "panels" && (
        <PanelsDemoSection
          supplyLog={supplyLog}
          onSupply={handleSupply}
          onSkip={handleSkip}
          fateUsed={fateUsed}
          onToggleFateUsed={() => setFateUsed((v) => (v === 0 ? 2 : 0))}
          onOpenMemoir={() => setShowMemoir(true)}
        />
      )}
      {tab === "combat" && <CombatDemoSection />}
    </PortraitStage>
  );
}
