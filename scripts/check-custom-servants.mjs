import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

class MemoryStorage {
  values = new Map();
  failWrites = false;

  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] ?? null; }
  getItem(key) { return this.values.get(key) ?? null; }
  setItem(key, value) {
    if (this.failWrites) throw new Error("quota exceeded");
    this.values.set(key, value);
  }
}

const storage = new MemoryStorage();
const fakeWindow = new EventTarget();
const randomDraws = [0, 0, 1, 0, 1, 2];
fakeWindow.localStorage = storage;
fakeWindow.crypto = {
  getRandomValues(words) {
    words[0] = 0;
    words[1] = randomDraws.shift() ?? 100;
    return words;
  },
};
globalThis.window = fakeWindow;

function notifyStorage(key) {
  const event = new Event("storage");
  Object.defineProperty(event, "key", { value: key });
  fakeWindow.dispatchEvent(event);
}

const project = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({
  root: project,
  configFile: false,
  cacheDir: resolve(project, "node_modules/.cache/check-custom-servants"),
  server: { middlewareMode: true },
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
  plugins: [{
    name: "check-local-custom-servant-storage",
    enforce: "pre",
    transform(code, id) {
      if (id.endsWith("/src/data/customServants.ts")) {
        return `${code}\nexport const checkStore = { getSnapshot, subscribe, save, remove, normalizeServant };`;
      }
    },
  }],
});

try {
  const [{ checkStore, customServantLimits, isCustomServant, newCustomServant }, combat, skillKeys, special, types, trpg, simulation] = await Promise.all([
    server.ssrLoadModule("/src/data/customServants.ts"),
    server.ssrLoadModule("/src/engine/combat.ts"),
    server.ssrLoadModule("/src/i18n/skillKeys.ts"),
    server.ssrLoadModule("/src/engine/specialAttack.ts"),
    server.ssrLoadModule("/src/data/types.ts"),
    server.ssrLoadModule("/src/engine/trpgLoop.ts"),
    server.ssrLoadModule("/src/simulation/warEngine.ts"),
  ]);
  const { getSnapshot, subscribe, save, remove, normalizeServant } = checkStore;
  const draft = newCustomServant();
  assert.equal(draft.id, 0);
  assert.equal(isCustomServant(-1), false);
  assert.equal(isCustomServant(-2), true);
  assert.equal(isCustomServant(-2.5), false);
  assert.equal(isCustomServant(-Infinity), false);
  assert.notEqual(draft.stats, newCustomServant().stats);
  assert.throws(() => save(draft), { message: "invalid" });

  const first = save({
    ...draft,
    name: "  自设从者  ",
    stats: { ...draft.stats, strength: "ａ＋" },
    imageUrl: " https://example.invalid/portrait.webp ",
    classSkills: ["对魔力：Ａ＋级", "骑乘 B", "气息遮断A", "阵地建造 B+", "道具作成 C", "狂化 EX"].map((name) => ({ name, detail: "" })),
    noblePhantasm: { name: "叶上书", ruby: "", rank: "A", type: "对人宝具", detail: "第一行\n第二行" },
  });
  assert.equal(first.id, -2);
  assert.equal(first.name, "自设从者");
  assert.equal(first.stats.strength, "A+");
  assert.equal(first.imageUrl, "https://example.invalid/portrait.webp");
  assert.equal(first.noblePhantasm.detail, "第一行\n第二行");
  assert.throws(() => save({ ...first, id: 2 }), { message: "invalid" });
  assert.throws(() => save({ ...first, id: -50 }), { message: "missing" });
  assert.throws(() => save({ ...first, name: "长".repeat(customServantLimits.name + 1) }), { message: "invalid" });
  assert.throws(() => save({ ...first, class: "Fake" }), { message: "invalid" });
  assert.throws(() => save({ ...first, stats: { ...first.stats, mana: "Invalid" } }), { message: "invalid" });
  assert.throws(() => save({ ...first, personalSkills: [{ name: " ", detail: "" }] }), { message: "invalid" });
  assert.throws(() => save({ ...first, profile: "无效\u0000字符" }), { message: "invalid" });
  for (const imageUrl of ["/portrait.png", "javascript:alert(0)", "data:image/svg+xml,a", "https://user@example.invalid/image.png", "https:///image.png"]) {
    assert.throws(() => save({ ...first, imageUrl }), { message: "invalid" });
  }

  const firstKey = storage.key(0);
  const previousContents = storage.getItem(firstKey);
  assert(!Object.hasOwn(JSON.parse(previousContents).classSkills[0], "battleEffects"));
  assert(!Object.hasOwn(getSnapshot()[0].classSkills[0], "battleEffects"));
  storage.failWrites = true;
  assert.throws(() => save({ ...first, name: "写入失败" }), { message: "storage" });
  assert.throws(() => remove(first.id), { message: "storage" });
  assert.equal(storage.getItem(firstKey), previousContents);
  assert.deepEqual(getSnapshot().map((s) => s.name), ["自设从者"]);
  storage.failWrites = false;
  assert.equal(save({ ...first, name: "自设从者·改" }).id, first.id);

  let notifications = 0;
  const unsubscribe = subscribe(() => { notifications += 1; });
  const second = save({ ...newCustomServant(), name: "第二位" });
  assert.equal(second.id, -3);
  assert.equal(notifications, 1);
  const remote = { ...newCustomServant(), id: -40, name: "其他标签页" };
  const remoteKey = firstKey.replace(/-2$/, "-40");
  storage.setItem(remoteKey, JSON.stringify(remote));
  notifyStorage("lang");
  assert.equal(notifications, 1);
  notifyStorage(remoteKey);
  assert.equal(notifications, 2);
  assert(getSnapshot().some((s) => s.id === remote.id));
  notifyStorage(remoteKey);
  assert.equal(notifications, 2);
  storage.setItem(remoteKey, "null");
  notifyStorage(remoteKey);
  assert.equal(notifications, 3);
  assert(!getSnapshot().some((s) => s.id === remote.id));

  remove(first.id);
  assert.equal(storage.getItem(firstKey), "null");
  assert.throws(() => save(first), { message: "missing" });
  assert.throws(() => remove(first.id), { message: "missing" });
  assert.throws(() => remove(-1), { message: "invalid" });
  const third = save({ ...newCustomServant(), name: "第三位" });
  assert.equal(third.id, -4);
  unsubscribe();
  const lastNotifications = notifications;
  storage.setItem(remoteKey, "corrupted");
  notifyStorage(remoteKey);
  assert.equal(notifications, lastNotifications);
  assert.deepEqual(getSnapshot().map((s) => s.id), [second.id, third.id]);
  const preserved = save({
    ...third,
    stats: { strength: "A?", endurance: "E(B)", agility: "None", mana: "A+++", luck: "C+++", np: "EX" },
    noblePhantasm: { ...third.noblePhantasm, rank: "Ｄ～Ｂ" },
  });
  assert.equal(preserved.stats.strength, "A?");
  assert.equal(preserved.noblePhantasm.rank, "Ｄ～Ｂ");
  assert.deepEqual(getSnapshot().find((s) => s.id === third.id), preserved);

  const { MAX_CUSTOM_BATTLE_EFFECTS, CUSTOM_BATTLE_EFFECT_LIMITS } = await server.ssrLoadModule("/src/data/customSkillEffects.ts");
  assert.equal(MAX_CUSTOM_BATTLE_EFFECTS, 3);
  assert.deepEqual(CUSTOM_BATTLE_EFFECT_LIMITS, {
    score: { min: -10, max: 10 }, winRate: { min: -30, max: 30 }, chance: { min: 1, max: 100 },
  });
  const scoreRule = { trigger: "always", target: "self", kind: "score", amount: 10, chance: 100 };
  const classRules = [
    scoreRule,
    { trigger: "hunt", target: "opponent", kind: "score", amount: -10, chance: 1 },
    { trigger: "versusClass", targetClass: "MoonCancer", target: "self", kind: "winRate", amount: 30, chance: 80 },
  ];
  const personalRules = [{ trigger: "guard", target: "opponent", kind: "winRate", amount: -30, chance: 50 }];
  const classSkill = { name: "其疾如风", detail: "中文描述", battleEffects: classRules };
  const personalSkill = { name: "止水", detail: "", battleEffects: personalRules };
  const effectCard = save({
    ...preserved,
    classSkills: [classSkill, { name: "无规则", detail: "", battleEffects: [] }],
    personalSkills: [personalSkill],
  });
  const effectKey = firstKey.replace(/-2$/, String(effectCard.id));
  const serializedEffects = storage.getItem(effectKey);
  assert.deepEqual(JSON.parse(serializedEffects), effectCard);
  assert.deepEqual(getSnapshot().find((s) => s.id === effectCard.id), effectCard);
  assert.deepEqual(effectCard.classSkills[0], classSkill);
  assert.deepEqual(effectCard.personalSkills[0], personalSkill);
  assert.deepEqual(effectCard.classSkills[1].battleEffects, []);
  assert.notEqual(effectCard.classSkills[0].battleEffects, classRules);
  assert.notEqual(effectCard.classSkills[0].battleEffects[0], scoreRule);
  scoreRule.amount = 9;
  assert.equal(effectCard.classSkills[0].battleEffects[0].amount, 10);
  assert.equal(getSnapshot().find((s) => s.id === effectCard.id).classSkills[0].battleEffects[0].amount, 10);

  const invalidEffectLists = [
    [null, "battleEffects"],
    [[...classRules, scoreRule], "battleEffects"],
    [Array(1), "battleEffects[0]"],
    [[{ ...scoreRule, trigger: "battleStart" }], "battleEffects[0].trigger"],
    [[{ ...scoreRule, target: "enemy" }], "battleEffects[0].target"],
    [[{ ...scoreRule, kind: "damage" }], "battleEffects[0].kind"],
    [[{ ...scoreRule, amount: 0 }], "battleEffects[0].amount"],
    [[{ ...scoreRule, amount: -11 }], "battleEffects[0].amount"],
    [[{ ...scoreRule, amount: 1.5 }], "battleEffects[0].amount"],
    [[{ ...scoreRule, kind: "winRate", amount: 31 }], "battleEffects[0].amount"],
    [[{ ...scoreRule, chance: 0 }], "battleEffects[0].chance"],
    [[{ ...scoreRule, chance: 101 }], "battleEffects[0].chance"],
    [[{ ...scoreRule, chance: "50" }], "battleEffects[0].chance"],
    [[{ ...scoreRule, trigger: "versusClass" }], "battleEffects[0].targetClass"],
    [[{ ...scoreRule, trigger: "versusClass", targetClass: "Fake" }], "battleEffects[0].targetClass"],
  ];
  for (const [battleEffects, cause] of invalidEffectLists) {
    assert.throws(() => save({ ...effectCard, personalSkills: [{ ...personalSkill, battleEffects }] }), { message: "invalid", cause });
    assert.equal(storage.getItem(effectKey), serializedEffects);
  }

  const { getChineseServant } = await server.ssrLoadModule("/src/data/zhServants.ts");
  let templates = 0;
  for (const language of ["ko", "en", "ja"]) {
    const source = JSON.parse(readFileSync(new URL(`../src/data/servants-${language}.json`, import.meta.url), "utf8"));
    for (const template of source.flatMap((original) => [original, getChineseServant(original)])) {
      const copy = normalizeServant(template, -2);
      assert.deepEqual(copy.stats, template.stats);
      assert.equal(copy.noblePhantasm.rank, template.noblePhantasm.rank);
      assert.equal(copy.classSkills.length, template.classSkills.length);
      assert.equal(copy.personalSkills.length, template.personalSkills.length);
      templates += 1;
    }
  }

  for (const language of ["zh-CN", "ko", "ja", "en"]) {
    const prefixes = skillKeys.getSkillPrefixes(language);
    for (const [key, rank, score] of [
      ["magicResistance", "A+", 7.5], ["riding", "B", 6], ["presenceConcealment", "A", 7],
      ["territoryCreation", "B+", 6.5], ["itemConstruction", "C", 5], ["madEnhancement", "EX", 8],
    ]) {
      assert.deepEqual(combat.findClassSkillRank(first, prefixes[key]), { rank, score });
    }
  }
  const english = skillKeys.getSkillPrefixes("en");
  const copied = { ...first, classSkills: [{ name: "Riding Skill B", detail: "" }] };
  assert.deepEqual(combat.findClassSkillRank(copied, english.riding), { rank: "B", score: 6 });
  const variant = { ...first, classSkills: [{ name: "狂化 EX（相当于C）", detail: "" }] };
  assert.deepEqual(combat.findClassSkillRank(variant, english.madEnhancement), { rank: "EX", score: 8 });
  assert.deepEqual(combat.findClassSkillRank({ ...copied, id: 2 }, english.riding), { rank: "Skill B", score: 5 });
  assert.equal(combat.findClassSkillRank({ ...first, id: 2 }, english.magicResistance), null);
  assert.equal(combat.findClassSkillRank({ ...first, classSkills: [{ name: "骑乘武装 A", detail: "" }] }, english.riding), null);
  const customCaster = { ...second, class: "Caster", classSkills: [] };
  assert(combat.resolveCombat(first, customCaster, "guard", "guard", 1, english).skillEffects.some((entry) => entry.key === "antiMagicNoDef"));
  const roster = JSON.parse(readFileSync(new URL("../src/data/servants-ko.json", import.meta.url), "utf8"));
  const gilgamesh = roster.find((servant) => servant.id === 12);
  const artoria = roster.find((servant) => servant.id === 2);
  assert.equal(special.checkSpecialAttack(gilgamesh, artoria).triggered, true);
  assert.equal(special.checkSpecialAttack({ ...gilgamesh, id: first.id }, artoria).triggered, false);

  const enkidu = roster.find((servant) => servant.id === 143);
  const hassan = roster.find((servant) => servant.id === 154);
  const allE = Object.fromEntries(types.STAT_KEYS.map((key) => [key, "E"]));
  const weakened = (servant) => ({ ...servant, stats: allE, modifiedStats: true });
  assert.deepEqual([enkidu, hassan].map(types.getServantTotalScore), [43, 38]);
  assert.deepEqual([enkidu, hassan].map((servant) => types.getServantTotalScore(weakened(servant))), [18, 18]);
  assert.equal(special.checkSpecialAttack(weakened(gilgamesh), artoria).triggered, true);

  const rankOnly = (servant, rank) => ({
    ...servant,
    modifiedNoblePhantasmRank: true,
    noblePhantasm: { ...servant.noblePhantasm, rank },
  });
  const parameterOnly = { ...hassan, stats: { ...hassan.stats, np: "E" }, modifiedStats: true };
  const lowRank = rankOnly(hassan, "E");
  const highRank = rankOnly(hassan, "EX");
  assert.equal(types.getServantTotalScore(highRank), 38);
  const localized = getChineseServant(rankOnly(parameterOnly, "A+"));
  assert.equal(localized.stats.np, "E");
  assert.equal(localized.noblePhantasm.rank, "A+");

  const korean = skillKeys.getSkillPrefixes("ko");
  skillKeys.setWarSkillLanguage("ko");
  const resolve = (a, b, options) => combat.resolveCombat(a, b, "guard", "guard", 9, korean, options);
  const assertClose = (actual, expected) => {
    assert.ok(Math.abs(actual - expected) < 1e-12, `Expected ${expected}, received ${actual}`);
  };
  function releaseBonus(a, b, releaseB = false) {
    const base = resolve(a, b).winProbabilityA;
    const sealed = resolve(a, b, releaseB ? { npFullPowerB: true } : { npFullPowerA: true });
    assert(sealed.skillEffects.some((effect) => effect.key === "trpg:npFullPower"));
    return releaseB ? base - sealed.winProbabilityA : sealed.winProbabilityA - base;
  }
  function manualRelease(servant) {
    const state = trpg.createInitialState([servant, enkidu], servant.id);
    const encounter = {
      ...state,
      phase: "encounterDecision",
      currentEncounter: { enemyId: enkidu.id, canEscape: true },
    };
    const result = trpg.trpgReducer(encounter, { type: "useCommandSeal", sealType: "npFullPower" }, korean);
    assert.equal(result.masters.find((master) => master.isPlayer).commandSeals, 2);
    assert(result.lastCombatResult.skillEffects.some((effect) => effect.key === "trpg:npFullPower"));
    return result.lastCombatResult.winProbabilityA;
  }

  const restoreRandom = Math.random;
  try {
    let calls = 0;
    Math.random = () => { calls += 1; return 0.65; };
    const ordinary = simulation.simulateRound([enkidu, hassan], 9);
    assert.deepEqual(ordinary.intents.map(({ servant, intent }) => [servant.id, intent]), [[143, "hunt"], [154, "hunt"]]);
    assert.deepEqual(ordinary.survivors.map((servant) => servant.id), [143]);
    assertClose(ordinary.battles[0].result.winProbabilityA, 0.7597469266479578);
    assert.equal(calls, 3);
    const edited = simulation.simulateRound([weakened(enkidu), hassan], 9);
    assertClose(edited.battles[0].result.winProbabilityA, 0.009900990099009901);
    assert.deepEqual(edited.survivors.map((servant) => servant.id), [154]);

    assert.equal(resolve(lowRank, enkidu).winProbabilityA, resolve(highRank, enkidu).winProbabilityA);
    assertClose(releaseBonus(hassan, enkidu), 0.175);
    assertClose(releaseBonus(parameterOnly, enkidu), 0.075);
    assertClose(releaseBonus(lowRank, enkidu), 0.075);
    assertClose(releaseBonus(highRank, enkidu), 0.2);
    assertClose(releaseBonus(enkidu, highRank, true), 0.2);
    assertClose(manualRelease(highRank) - manualRelease(lowRank), 0.125);

    assert.equal(first.stats.np, "C");
    assertClose(releaseBonus(first, enkidu), 0.175);
    assertClose(releaseBonus(enkidu, first, true), 0.175);
    for (const rank of ["?", "？"]) {
      const unknownRank = { ...first, noblePhantasm: { ...first.noblePhantasm, rank } };
      assertClose(releaseBonus(unknownRank, enkidu), 0.125);
      assertClose(manualRelease(first) - manualRelease(unknownRank), 0.05);
    }
  } finally {
    Math.random = restoreRandom;
    skillKeys.setWarSkillLanguage();
  }

  console.log(`Custom servant storage, validation, cross-tab refresh, skill compatibility and lineup combat passed (${templates} template checks).`);
} finally {
  await server.close();
}
