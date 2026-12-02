import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";

function json(path) {
  return JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
}

function leaves(object, path = "", result = {}) {
  for (const [key, value] of Object.entries(object)) {
    const name = path ? path + "." + key : key;
    if (typeof value === "string") result[name] = value;
    else leaves(value, name, result);
  }
  return result;
}

// Duplicated variables matter (e.g. the knight's name is displayed twice).
function tokens(text) {
  return (text.match(/\{\{[^}]+\}\}|<\/?[\w-]+>/g) ?? []).sort();
}

function checkTags(text, path) {
  const open = [];
  for (const [, slash, name] of text.matchAll(/<(\/?)([\w-]+)>/g)) {
    if (slash) assert.equal(open.pop(), name, path);
    else open.push(name);
  }
  assert.deepEqual(open, [], path);
}

const locales = "src/i18n/locales/";
let keyCount = 0;
for (const namespace of ["common", "simulation", "trpg", "incantation"]) {
  const en = leaves(json(locales + "en/" + namespace + ".json"));
  const ko = leaves(json(locales + "ko/" + namespace + ".json"));
  const ja = leaves(json(locales + "ja/" + namespace + ".json"));
  const zh = leaves(json(locales + "zh-CN/" + namespace + ".json"));
  for (const reference of [ko, en, ja]) {
    assert.deepEqual(Object.keys(zh).sort(), Object.keys(reference).sort(), namespace);
  }
  for (const [key, text] of Object.entries(zh)) {
    const path = namespace + "." + key;
    assert.ok(text.trim(), path);
    // The Korean original names the attacker here; EN omits it from the same log.
    const reference = path === "trpg.log.specialAttack" ? ko[key] : en[key];
    assert.deepEqual(tokens(text), tokens(reference), path);
    checkTags(text, path);
    assert.doesNotMatch(text, /[가-힣ぁ-ゖァ-ヺ]/u, path);
    const visible = text.replace(/\{\{[^}]+\}\}|<\/?[\w-]+>/g, "");
    assert.ok(!/[a-z]{3}/i.test(visible) || /\p{Script=Han}/u.test(visible), path);
  }
  keyCount += Object.keys(zh).length;
}

const data = "src/data/";
const english = json(data + "servants-en.json");
const original = new Map(json(data + "servants-ja.json").map(s => [s.id, s]));
for (const s of json(data + "servants-ko.json")) original.set(s.id, s);
const translated = json(data + "servants-zh-CN.json");
for (const s of english) assert.ok(original.has(s.id), "EN-only ID " + s.id);
assert.deepEqual(Object.keys(translated).map(Number).sort((a,b) => a-b),
  [...original.keys()].sort((a,b) => a-b), "Chinese roster IDs");

let skills = 0;
for (const [id, s] of original) {
  const zh = translated[id];
  assert.ok(zh.name, "name " + id);
  if (s.profile.trim()) assert.ok(zh.profile.trim(), "profile " + id);
  for (const field of ["classSkills", "personalSkills"]) {
    assert.equal(zh[field].length, s[field].length, id + " " + field);
    for (const name of zh[field]) assert.ok(name.trim(), id + " empty " + field);
    skills += zh[field].length;
  }
  for (const field of ["name", "type", "detail"]) {
    if (s.noblePhantasm[field].trim()) assert.ok(zh.noblePhantasm[field].trim(), id + " NP " + field);
  }
  assert.ok(!("rank" in zh.noblePhantasm) && !("stats" in zh) && !("class" in zh),
    "Chinese text must not override gameplay data for " + id);
}

const baseVoices = { ...json(data + "dialogues-ja.json"), ...json(data + "dialogues-ko.json") };
const voices = json(data + "dialogues-zh-CN.json");
assert.deepEqual(Object.keys(voices).sort(), Object.keys(baseVoices).sort(), "voice IDs");
let lines = 0;
for (const [id, entry] of Object.entries(baseVoices)) {
  assert.deepEqual(Object.keys(voices[id]).sort(), Object.keys(entry).sort(), "voice types " + id);
  for (const [type, source] of Object.entries(entry)) {
    const pool = voices[id][type];
    assert.equal(pool.length, source.length, id + " " + type);
    pool.forEach((line, index) => {
      const key = id + "/" + type + "/" + index;
      assert.equal(Boolean(line.trim()), Boolean(source[index].replace(/\[image [^\]]+\]/g, "").trim()), key);
      assert.doesNotMatch(line, /[가-힣ぁ-ゖァ-ヺ]|\[(?:id|image|margin)\s/i, key);
      assert.ok(!/[a-z]/i.test(line.normalize("NFKC")) || /\p{Script=Han}/u.test(line), key);
    });
    lines += pool.length;
  }
}
console.log(`${keyCount} locale keys, ${original.size} servants, ${skills} skill entries, ${lines} voice slots verified.`);

// The original narrative pools are TypeScript literals, including private tables.
// Read their data without exporting internals or running the engine.
function literalValue(node) {
  if (ts.isAsExpression(node)) return literalValue(node.expression);
  if (ts.isStringLiteral(node)) return node.text;
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(literalValue);
  if (ts.isObjectLiteralExpression(node)) {
    return Object.fromEntries(node.properties.map(p => [p.name.text, literalValue(p.initializer)]));
  }
  throw new Error("Unexpected narrative data expression: " + node.getText());
}

function tables(path, select) {
  const source = readFileSync(new URL("../src/" + path, import.meta.url), "utf8");
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const result = {};
  for (const statement of file.statements.filter(ts.isVariableStatement)) {
    for (const entry of statement.declarationList.declarations) {
      if (select.test(entry.name.text)) result[entry.name.text] = literalValue(entry.initializer);
    }
  }
  assert.ok(Object.keys(result).length, path);
  return result;
}

function checkPool(source, localized, path) {
  if (typeof source === "number") {
    assert.equal(localized, source, path);
    return 0;
  }
  if (typeof source === "string") {
    assert.ok(typeof localized === "string" && localized.trim(), path);
    assert.doesNotMatch(localized.replace(/\{[^}]+\}/g, ""), /[가-힣ぁ-ゖァ-ヺ]/u, path);
    const slots = line => (line.match(/\{[^}]+\}/g) ?? []).sort();
    assert.deepEqual(slots(localized), slots(source), path);
    return 1;
  }
  assert.equal(Array.isArray(localized), Array.isArray(source), path);
  assert.deepEqual(Object.keys(localized).sort(), Object.keys(source).sort(), path);
  return Object.entries(source).reduce((total, [key, value]) =>
    total + checkPool(value, localized[key], path + "." + key), 0);
}

const narrativeNames = /^[A-Z_]+$/;
const supply = /^(DEFAULT_NARRATIONS|NARRATION_OVERRIDES)$/;
const stories = checkPool(tables("data/narrativeTemplates.ts", narrativeNames),
  tables("data/narrativeTemplates.zh-CN.ts", narrativeNames), "battle");
const mana = checkPool(tables("engine/manaSupply.ts", supply), tables("engine/manaSupply.zh-CN.ts", supply), "mana");
const affinity = tables("data/affinityDialogues.ts", /^AFFINITY_PAIRS$/).AFFINITY_PAIRS;
const sharedLines = checkPool(affinity, json(data + "affinity-zh-CN.json"), "affinity");
console.log(`${stories} battle and exploration variants, ${mana} mana supply variants, ${affinity.length} affinity records and ${sharedLines} lines verified.`);
