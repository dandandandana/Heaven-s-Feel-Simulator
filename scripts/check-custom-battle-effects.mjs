import assert from "node:assert/strict";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const project = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({
  root: project,
  configFile: false,
  cacheDir: resolve(project, "node_modules/.cache/check-custom-battle-effects"),
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
});

function withRolls(rolls, run) {
  const original = Math.random;
  let calls = 0;
  Math.random = () => {
    assert.ok(calls < rolls.length, "An unexpected random value was requested");
    return rolls[calls++];
  };
  try {
    const result = run();
    assert.equal(calls, rolls.length, "A random value was not used");
    return result;
  } finally {
    Math.random = original;
  }
}

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-12, `Expected probability ${expected}, received ${actual}`);
}

const rule = (kind, amount, settings = {}) => ({ trigger: "always", target: "self", chance: 100, kind, amount, ...settings });
const skill = (name, ...battleEffects) => ({ name, detail: "", battleEffects });
const customLogs = (result) => result.skillEffects.filter(({ key }) => /^trpg:custom(?:Score|WinRate)Effect$/.test(key));
const combatOutcome = ({ winner, loser, ...details }) => ({ ...details, winner: winner?.id, loser: loser?.id });

try {
  const [data, types, combat, activeSkills, config, skills, trpg, simulation] = await Promise.all([
    "/src/data/customServants.ts", "/src/data/types.ts", "/src/engine/combat.ts", "/src/engine/activeSkills.ts",
    "/src/engine/config.ts", "/src/i18n/skillKeys.ts", "/src/engine/trpgLoop.ts", "/src/simulation/warEngine.ts",
  ].map(path => server.ssrLoadModule(path)));
  const prefixes = skills.getSkillPrefixes("en");
  skills.setWarSkillLanguage("en");
  const unit = (id, name, servantClass = "Saber") => ({ ...data.newCustomServant(), id, name, class: servantClass });
  const a = unit(-2, "A");
  const b = unit(-3, "B", "Archer");
  const fight = (attacker, defender, intentA = "guard", intentB = "guard", day = 9, options) =>
    combat.resolveCombat(attacker, defender, intentA, intentB, day, prefixes, options);

  const aStacked = {
    ...a,
    classSkills: [skill("Magic Resistance EX",
      rule("score", 4),
      rule("winRate", -10, { trigger: "versusClass", targetClass: "Archer", target: "opponent" }),
    )],
    personalSkills: [skill("Mana Burst EX", rule("score", -2, { trigger: "hunt", target: "opponent" }))],
  };
  const bStacked = {
    ...b,
    classSkills: [skill("Independent Action EX", rule("score", 3, { trigger: "guard" }))],
    personalSkills: [skill("Protection B",
      rule("score", 1, { target: "opponent" }),
      rule("winRate", 5, { trigger: "guard" }),
      rule("winRate", -2, { target: "opponent" }),
    )],
  };
  const stacked = withRolls([0.80], () => fight(aStacked, bStacked, "hunt", "guard", 9, {
    scorePenaltyA: 1, scorePenaltyB: 2, sealBoostA: true,
  }));
  close(stacked.winProbabilityA, (types.calcWinRate(34, 29) - config.GUARD_DEFENSE_BONUS) * config.SEAL_BOOST_MULTIPLIER + 0.03);
  assert.equal(stacked.winner.id, a.id);
  const expectedLogs = [
    ["Score", a, "Magic Resistance EX", a, "+4"],
    ["WinRate", a, "Magic Resistance EX", b, "-10"],
    ["Score", a, "Mana Burst EX", b, "-2"],
    ["Score", b, "Independent Action EX", b, "+3"],
    ["Score", b, "Protection B", a, "+1"],
    ["WinRate", b, "Protection B", b, "+5"],
    ["WinRate", b, "Protection B", a, "-2"],
  ];
  assert.deepEqual(customLogs(stacked), expectedLogs.map(([kind, source, name, target, amount]) => ({
    key: `trpg:custom${kind}Effect`,
    params: { name: source.name, skill: name, target: target.name, amount },
    servantRefs: { name: source.id, target: target.id },
  })));

  assert.equal(combat.findClassSkillRank(aStacked, prefixes.magicResistance), null);
  assert.equal(combat.findClassSkillRank(bStacked, prefixes.independentAction), null);
  assert.deepEqual(activeSkills.processServantSkills(aStacked), []);
  assert.deepEqual(activeSkills.processServantSkills(bStacked), []);
  const inferred = { ...aStacked, classSkills: [...aStacked.classSkills, skill("Magic Resistance C")], personalSkills: [skill("Mana Burst C")] };
  assert.deepEqual(combat.findClassSkillRank(inferred, prefixes.magicResistance), { rank: "C", score: 5 });
  assert.equal(activeSkills.processServantSkills(inferred)[0].name, "Mana Burst C");
  const official = { ...aStacked, id: 2 };
  assert.deepEqual(combat.findClassSkillRank(official, prefixes.magicResistance), { rank: "EX", score: 8 });
  assert.equal(activeSkills.processServantSkills(official)[0].name, "Mana Burst EX");
  assert.deepEqual(
    combatOutcome(withRolls([0.99, 0.65], () => fight(official, b))),
    combatOutcome(withRolls([0.99, 0.65], () => fight({ ...a, id: official.id }, b))),
    "Official cards ignore custom-rule metadata",
  );

  const incidental = {
    ...a,
    classSkills: [skill("Probabilities",
      rule("score", 5, { trigger: "guard", chance: 50 }),
      rule("score", 3, { trigger: "guard", chance: 50 }),
      rule("score", 9, { trigger: "hunt", chance: 1 }),
    )],
    personalSkills: [skill("Wrong class", rule("score", 9, { trigger: "versusClass", targetClass: "Caster", chance: 1 }))],
  };
  const conditional = withRolls([0.49, 0.50, 0.6], () => fight(incidental, b));
  close(conditional.winProbabilityA, types.calcWinRate(35, 30));
  assert.equal(customLogs(conditional).length, 1);
  assert.deepEqual(
    combatOutcome(withRolls([0.99, 0.65], () => fight(incidental, b, "hide"))),
    combatOutcome(withRolls([0.99, 0.65], () => fight(a, b, "hide"))),
  );

  const bChance = {
    ...b,
    classSkills: [skill("B's trigger", rule("winRate", -20, { chance: 10, target: "opponent" }))],
  };
  const triggered = withRolls([0.09, 0.55], () => fight(a, bChance));
  close(triggered.winProbabilityA, 0.30);
  assert.equal(customLogs(triggered)[0].servantRefs.name, b.id);
  const missed = withRolls([0.10, 0.99, 0.65], () => fight(a, bChance));
  close(missed.winProbabilityA, 0.50);
  assert.deepEqual(customLogs(missed), []);

  const winSwing = { ...a, personalSkills: [skill("Swing", rule("winRate", 30), rule("winRate", -20))] };
  const clamped = withRolls([0.0, 0.6], () => fight(winSwing, b, "guard", "guard", 9, { areaBonus: 0.45, applyVariance: true }));
  close(clamped.winProbabilityA, 0.99 - config.COMBAT_VARIANCE);
  const lowSwing = { ...a, personalSkills: [skill("Penalty", rule("winRate", -30), rule("winRate", -30))] };
  close(withRolls([0.65], () => fight(lowSwing, b)).winProbabilityA, 0.01);
  for (const [score, expected] of [[10, 0.99], [-10, 0.01]]) {
    const scoreOnly = {
      ...a,
      classSkills: Array.from({ length: 12 }, (_, index) =>
        skill(`Extreme score ${index}`, rule("score", score), rule("score", score), rule("score", score))),
    };
    const result = withRolls([0.65], () => fight(scoreOnly, b));
    close(result.winProbabilityA, expected);
    assert.equal(customLogs(result).length, 36);
  }
  const strong = {
    ...a,
    stats: Object.fromEntries(types.STAT_KEYS.map(key => [key, "EX"])),
    classSkills: [skill("Inactive score", rule("score", 10, { trigger: "hunt", chance: 20 }))],
  };
  const weak = { ...b, stats: Object.fromEntries(types.STAT_KEYS.map(key => [key, "E"])) };
  const customDidNotTrigger = withRolls([0.65], () => fight(strong, weak));
  close(customDidNotTrigger.winProbabilityA, types.calcWinRate(48, 18));
  assert(customDidNotTrigger.winProbabilityA > 0.99);
  assert.deepEqual(customLogs(customDidNotTrigger), []);

  const balanced = { ...a, classSkills: [skill("Balance", rule("score", 5), rule("winRate", -26))] };
  const drawn = withRolls([0.0], () => fight(balanced, b, "guard", "guard", 1));
  assert.equal(drawn.isDraw, true);
  assert.equal(customLogs(drawn).length, 2);

  const aWar = { ...a, personalSkills: [skill("Hunt", rule("score", 6, { trigger: "hunt" }))] };
  const bWar = { ...b, classSkills: [skill("Vs Saber", rule("winRate", -9, { trigger: "versusClass", targetClass: "Saber", target: "opponent" }))] };
  const expected = types.calcWinRate(36, 30) - 0.09;
  const automatic = withRolls([0.01, 0.01, 0.99, 0.65], () => simulation.simulateFullWar([aWar, bWar]));
  assert.equal(automatic.totalDays, 1);
  const autoBattle = automatic.rounds[0].battles[0].result;
  close(autoBattle.winProbabilityA, expected);
  assert.equal(customLogs(autoBattle).length, 2);
  assert.equal(automatic.winner.id, a.id);
  const guarded = withRolls([0.01, 0.5, 0.99, 0.6], () => simulation.simulateRound([aWar, bWar], 1));
  assert.deepEqual(guarded.intents.map(({ intent }) => intent), ["hunt", "guard"]);
  close(guarded.battles[0].result.winProbabilityA, expected - config.GUARD_DEFENSE_BONUS);
  const quiet = withRolls([0.9, 0.9], () => simulation.simulateRound([aWar, bWar], 1));
  assert.equal(quiet.isQuiet, true);

  const state = trpg.createInitialState([aWar, bWar], aWar.id);
  const encounter = {
    ...state,
    phase: "encounterDecision",
    playerIntent: "hunt",
    currentEncounter: { enemyId: bWar.id, canEscape: true },
    masters: state.masters.map(master => ({ ...master, position: "downtown", commandSeals: master.isPlayer ? 3 : 0 })),
  };
  const manual = withRolls([0.01, 0.5, 0.65, 0.25], () => trpg.trpgReducer(encounter, { type: "encounterDecision", fight: true }, prefixes));
  close(manual.lastCombatResult.winProbabilityA, expected);
  assert.deepEqual(customLogs(manual.lastCombatResult), customLogs(autoBattle));
  const seal = withRolls([0.01, 0.5, 0.65, 0.25], () => trpg.trpgReducer(encounter, { type: "useCommandSeal", sealType: "boost" }, prefixes));
  assert.equal(seal.masters.find(master => master.isPlayer).commandSeals, 2);
  assert.deepEqual(customLogs(seal.lastCombatResult), customLogs(autoBattle));
  for (const played of [manual, seal]) {
    const history = played.log.filter(entry => entry.phase === "combat" && entry.key.startsWith("trpg:custom"));
    assert.deepEqual(history, customLogs(played.lastCombatResult).map(effect => ({
      ...effect, day: encounter.day, phase: "combat",
    })));
  }

  console.log("Custom battle effects passed: both sides, rule timing, RNG, legacy fallback, automatic and manual encounters.");
} finally {
  await server.close();
}
