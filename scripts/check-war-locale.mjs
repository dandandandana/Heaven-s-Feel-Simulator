import { deepEqual, equal, ok } from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const project = fileURLToPath(new URL("../", import.meta.url));
const baseline = process.argv[2] && resolve(process.argv[2]);
const roster = [2, 12, 17, 23, 31, 40, 47];
const lateRoster = [2, 12, 419, 23, 31, 40, 47];
const cases = [
  { seed: 1, player: 2 },
  { seed: 21, player: 2, evasive: true },
  { seed: 42, player: 12, seal: "npFullPower" },
  { seed: 1701, player: 17, catalyst: true, evasive: true },
  { seed: 90210, player: 23, catalyst: true, seal: "escape", evasive: true },
  { seed: 3382753, player: 31, seal: "boost" },
  { seed: 20261202, player: 40 },
  { seed: 16777619, player: 47, evasive: true, layLow: true },
  { seed: 104729, player: 419, ids: lateRoster, seal: "npFullPower" },
  { seed: 4192026, player: 419, ids: lateRoster, lang: "ja" },
];

function withRng(seed, run, onRoll = () => {}) {
  const original = Math.random;
  let value = seed;
  let calls = 0;
  Math.random = () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    onRoll(++calls);
    return value / 0x100000000;
  };
  try {
    const result = run(() => calls);
    return { result, calls };
  } finally {
    Math.random = original;
  }
}

function gameplayLog({ params, ...entry }) {
  const other = { ...params };
  delete other.message;
  delete other.narration;
  if (entry.key === "trpg:log.aiCombatSameTile") delete other.tile;
  if (entry.key === "trpg:log.draw") delete other.b;
  return { ...entry, params: other };
}

function gameplayState(state) {
  const { log, aiTurnResults, lastAffectionNotification, lastManaSupplyOutcome, lastRefusalMessage, ...mechanics } = state;
  return {
    ...mechanics,
    log: log.map(gameplayLog),
    aiTurnResults: aiTurnResults.map(gameplayLog),
    refused: Boolean(lastRefusalMessage),
    affectionNotification: lastAffectionNotification && {
      tier: lastAffectionNotification.tier,
      delta: lastAffectionNotification.delta,
    },
    manaOutcome: lastManaSupplyOutcome && {
      result: lastManaSupplyOutcome.result,
      statDelta: lastManaSupplyOutcome.statDelta,
      affectionDelta: lastManaSupplyOutcome.affectionDelta,
    },
  };
}

function nextAction(state, prefixes, modules, scenario) {
  const master = state.masters.find(candidate => candidate.isPlayer);
  const useSeal = master.commandSeals > 0;
  switch (state.phase) {
    case "intentSelection": {
      const preferred = scenario.layLow ? ["hide"] : scenario.evasive ? ["guard", "hide", "hunt"] : ["hunt", "guard", "hunt"];
      const intent = state.day >= 7 ? "hunt" : preferred[(state.day + state.actionCount) % preferred.length];
      return { type: "selectIntent", intent };
    }
    case "movementSelection": {
      const reachable = modules.map.getMovablePositions(master.position, state.servantMap[state.playerServantId], prefixes);
      const knownPositions = Object.values(state.enemyInfo).map(info => info.lastKnownPosition);
      const goal = scenario.evasive && state.playerIntent === "hide" ? "forest" : "bridge";
      const target = (state.playerIntent === "hunt" && reachable.find(tile => knownPositions.includes(tile)))
        || reachable.sort((a, b) => modules.fog.getDistanceBetween(a, goal) - modules.fog.getDistanceBetween(b, goal))[0];
      return { type: "selectMovement", target };
    }
    case "encounterDecision":
      if (useSeal && scenario.seal && (scenario.seal !== "escape" || state.day < 7)) {
        return { type: "useCommandSeal", sealType: scenario.seal };
      }
      return { type: "encounterDecision", fight: !scenario.evasive || state.day >= 7 || state.day % 2 === 0 };
    case "counterSealPrompt":
      return { type: "counterSealDecision", useSeal: useSeal && !scenario.evasive ? "boost" : null };
    case "defeatEscapePrompt":
      return state.isFinished ? { type: "advancePhase" } : { type: "defeatEscapeDecision", useSeal };
    case "aiTurn":
      return { type: "resolveAI" };
    case "betrayalPrompt":
      return { type: "betrayalDecision", useSeal };
    case "manaSupplyPrompt":
      return { type: "manaSupply" };
    case "grailWish":
      return { type: "setWish", wish: "和平" };
    case "combatResult":
    case "enemyEscaped":
    case "forcedBridgeNotice":
    case "manaSupplyResult":
    case "nightEnd":
    case "playerDefeated":
    case "playerEscaped":
      return { type: "advancePhase" };
    default:
      throw new Error(`Unexpected TRPG phase ${state.phase}`);
  }
}

function loadModules(server) {
  const paths = {
    i18n: "/src/i18n/index.ts",
    skills: "/src/i18n/skillKeys.ts",
    ko: "/src/data/servants.ts",
    ja: "/src/data/servants-ja.json",
    simulation: "/src/simulation/warEngine.ts",
    trpg: "/src/engine/trpgLoop.ts",
    map: "/src/engine/map.ts",
    fog: "/src/engine/fog.ts",
  };
  return Promise.all(Object.entries(paths).map(async ([key, path]) => [key, await server.ssrLoadModule(path)]))
    .then(Object.fromEntries);
}

function runCase(modules, scenario, displayMode, captureText = false) {
  const lang = scenario.lang ?? "ko";
  const i18n = modules.i18n.default;
  const { getSkillPrefixes, getWarSkillPrefixes, setWarSkillLanguage } = modules.skills;
  const source = modules[lang].default;
  const original = (scenario.ids ?? roster).map(id =>
    source.find(card => card.id === id) ?? modules.ja.default.find(card => card.id === id));
  ok(original.every(Boolean), `Seed ${scenario.seed} has an unknown servant`);
  const locked = getSkillPrefixes(lang);
  const prefixes = () => getWarSkillPrefixes ? getWarSkillPrefixes() : locked;

  function changeDisplay(language) {
    void i18n.changeLanguage(language);
    equal(i18n.language, language);
  }

  const switchDisplay = displayMode === "switch";
  if (switchDisplay) {
    equal(typeof getWarSkillPrefixes, "function");
    equal(typeof setWarSkillLanguage, "function");
  }
  const initialDisplay = displayMode === "zh" || (switchDisplay && lang === "ko") ? "zh-CN" : lang;
  const changedDisplay = lang === "ko" ? "ja" : "zh-CN";
  changeDisplay(initialDisplay);
  setWarSkillLanguage?.(lang === "ja" ? lang : initialDisplay);

  function switchAndCheck() {
    changeDisplay(changedDisplay);
    deepEqual(prefixes(), locked, "Skill prefixes changed during an active war");
    ok(getSkillPrefixes(changedDisplay).riding !== locked.riding, "The language switch must use a different skill dictionary");
  }

  const auto = withRng(scenario.seed, () => modules.simulation.simulateFullWar(original), calls => {
    if (switchDisplay && calls === 10) switchAndCheck();
  });
  if (switchDisplay) equal(i18n.language, changedDisplay);
  changeDisplay(initialDisplay);
  const textStates = [];
  const manual = withRng(scenario.seed, calls => {
    let state = modules.trpg.createInitialState(original, scenario.player, scenario.catalyst);
    const trace = [{ calls: calls(), state: gameplayState(state) }];
    while (state.phase !== "gameOver" && trace.length < 240) {
      if (switchDisplay && trace.length === 3) switchAndCheck();
      const action = nextAction(state, prefixes(), modules, scenario);
      const next = modules.trpg.trpgReducer(state, action, prefixes());
      ok(next !== state, `TRPG did not advance from ${state.phase}`);
      state = next;
      trace.push({ action, calls: calls(), state: gameplayState(state) });
      if (captureText) textStates.push(state);
    }
    equal(state.phase, "gameOver", `Seed ${scenario.seed} did not finish within the action budget`);
    if (switchDisplay) equal(i18n.language, changedDisplay);
    return trace;
  });
  return { auto, manual, textStates };
}

function cachedNarration(state, localize) {
  const servant = state.servantMap[state.playerServantId];
  const entries = state.log.flatMap(entry => {
    if (entry.key === "trpg:log.nightStatus") {
      return [["nightStatus", localize.localizeLogParams(entry, state.servantMap).message]];
    }
    if (entry.key === "trpg:log.manaSupply") {
      return [["manaLog", localize.localizeLogParams(entry, state.servantMap).narration]];
    }
    return [];
  });
  if (state.lastRefusalMessage) {
    entries.push(["refusal", localize.localizeTrpgMessage(state.lastRefusalMessage, servant)]);
  }
  if (state.lastAffectionNotification) {
    entries.push(["affection", localize.localizeTrpgMessage(state.lastAffectionNotification.message, servant)]);
  }
  if (state.lastManaSupplyOutcome) {
    const { narration, result } = state.lastManaSupplyOutcome;
    entries.push(["manaOutcome", localize.localizeManaSupplyNarration(narration, servant, result)]);
  }
  return entries;
}

function compareCachedNarration(i18n, localize, sourceStates, chineseStates, variants) {
  const replay = withRng(1, () => {
    void i18n.changeLanguage("ko");
    const before = sourceStates.map(state => cachedNarration(state, localize));
    void i18n.changeLanguage("zh-CN");
    const after = sourceStates.map(state => cachedNarration(state, localize));
    deepEqual(after, chineseStates.map(state => cachedNarration(state, localize)), "The language switch changed a drawn line");
    for (const [step, entries] of after.entries()) {
      for (const [index, [kind, translated]] of entries.entries()) {
        const original = before[step][index][1];
        ok(/\p{Script=Hangul}/u.test(original), `Expected Korean source text in ${kind}`);
        ok(/\p{Script=Han}/u.test(translated) && !/\p{Script=Hangul}/u.test(translated), translated);
        const seen = variants.get(kind) ?? new Set();
        seen.add(translated);
        variants.set(kind, seen);
      }
    }
  });
  equal(replay.calls, 0, "Rendering the existing timeline consumed random values");
}

async function withSnapshot(root, run) {
  globalThis.localStorage = { getItem: () => "ko" };
  globalThis.document = { documentElement: { lang: "" }, title: "" };
  const server = await createServer({
    root, configFile: false, appType: "custom", logLevel: "silent",
    cacheDir: resolve(root, "node_modules/.cache/check-war-locale"),
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  try {
    return await run(await loadModules(server), server);
  } finally {
    await server.close();
  }
}

const originalResults = baseline && await withSnapshot(baseline, modules => cases.map(scenario => runCase(modules, scenario, "reference")));
await withSnapshot(project, async (modules, server) => {
  const localize = Object.assign({}, ...await Promise.all([
    "displayText", "trpgNarrativeText", "manaSupply",
  ].map(module => server.ssrLoadModule(`/src/engine/${module}.ts`))));
  const variants = new Map();
  for (const [index, scenario] of cases.entries()) {
    const currentSource = runCase(modules, scenario, "reference", true);
    const original = originalResults?.[index] ?? currentSource;
    for (const display of ["zh", "switch"]) {
      const replay = runCase(modules, scenario, display, display === "zh");
      const label = `Seed ${scenario.seed} (${display})`;
      deepEqual(replay.auto, original.auto, `${label} automatic war diverged`);
      equal(replay.manual.result.length, original.manual.result.length, `${label} manual action count`);
      for (const [step, checkpoint] of replay.manual.result.entries()) {
        deepEqual(checkpoint, original.manual.result[step], `${label} diverged at TRPG step ${step}`);
      }
      equal(replay.manual.calls, original.manual.calls, `${label} manual RNG count`);
      if (display === "zh") {
        compareCachedNarration(modules.i18n.default, localize, currentSource.textStates, replay.textStates, variants);
      }
    }

    const roundCount = original.auto.result.totalDays;
    const autoBattles = original.auto.result.rounds.flatMap(round => round.battles);
    const final = original.manual.result.at(-1).state;
    const phases = new Set(original.manual.result.map(({ state }) => state.phase));
    const effects = new Set([
      ...autoBattles.flatMap(({ result }) => result.skillEffects.map(effect => effect.key)),
      ...original.manual.result.flatMap(({ state }) => state.lastCombatResult?.skillEffects.map(effect => effect.key) ?? []),
    ]);
    console.log(JSON.stringify({
      seed: scenario.seed, source: scenario.lang ?? "ko", player: scenario.player, roster: scenario.ids ?? roster,
      auto: { rounds: roundCount, battles: autoBattles.length, winner: original.auto.result.winner?.id ?? null, rng: original.auto.calls },
      manual: { day: final.day, actions: original.manual.result.length - 1, winner: final.winnerId, rng: original.manual.calls, phases: [...phases] },
      effects: [...effects],
    }));
  }
  const checked = Object.fromEntries([...variants].map(([kind, lines]) => [kind, lines.size]));
  ok(checked.nightStatus >= 2 && checked.manaLog && checked.manaOutcome && checked.refusal && checked.affection,
    `The replays must include night, mana, refusal and affection text: ${JSON.stringify(checked)}`);
  console.log(JSON.stringify({ cachedVariants: checked, displayRng: 0 }));
  console.log(`Matched automatic and manual wars for ${cases.length} seeds in Chinese and after changing languages against ${baseline ?? "the current engine in each roster's source language"}.`);
});
