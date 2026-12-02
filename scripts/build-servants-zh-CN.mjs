import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const sources = process.argv[2];
if (!sources) throw new Error("Usage: node scripts/build-servants-zh-CN.mjs <Atlas/Chaldea export directory>");

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const readLocal = (path) => readJson(new URL(`../${path}`, import.meta.url));
const readSource = (path) => readJson(join(sources, path));
const indexServants = (servants) => new Map(servants.filter((s) => s.collectionNo > 0).map((s) => [s.collectionNo, s]));
const atlas = Object.fromEntries(["CN", "KR", "JP"].map((region) => [region, indexServants(readSource(`${region}.json`))]));
const names = readSource("svt_names.json");
const skillNames = readSource("skill_names.json");
const npFields = { name: "td_names", ruby: "td_ruby", type: "td_types", detail: "td_detail" };
const npMappings = Object.fromEntries(Object.entries(npFields).map(([field, path]) => [field, readSource(`${path}.json`)]));
const overrides = readLocal("scripts/servants-zh-CN-overrides.json");
const koreanServants = readLocal("src/data/servants-ko.json");
const japaneseServants = readLocal("src/data/servants-ja.json");
const koreanDialogues = readLocal("src/data/dialogues-ko.json");
const japaneseDialogues = readLocal("src/data/dialogues-ja.json");
const snapshot = new Map([
  ...japaneseServants.map((servant) => [servant.id, { servant, region: "JP" }]),
  ...koreanServants.map((servant) => [servant.id, { servant, region: "KR" }]),
]);

const text = (value) => (value ?? "")
  .replace(/\[#([^:\]]+)(?::[^\]]*)?\]/g, "$1")
  .replace(/\[r\][ \t]*\n?/g, "\n")
  .replace(/\[(?:image |id |delay |fontSize )[^\]]*\]|\[-\]|\[[a-f\d]{6}\]/gi, "")
  .trim();
const withoutConditions = (value) => (value ?? "").replace(/<[^>]*>/g, "");
const normalize = (value) => (value ?? "").normalize("NFKC").replace(/\s+/g, "");
const untranslated = /\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}|\^\d+:/u;
const numbers = (value) => value.normalize("NFKC").match(/\d+/g)?.sort().join() ?? "";

function matchingNp(id, original, available) {
  const reviewedId = overrides.npIds[id];
  if (reviewedId) return available.find((np) => np.id === reviewedId);
  if (Object.values(original).every((value) => !value || value === "?")) return;
  const fields = ["name", "ruby", "rank", "type", "detail"];
  return available.findLast((np) => fields.every((field) => {
    const current = field === "detail" ? withoutConditions(np[field]) : np[field];
    return normalize(current) === normalize(original[field]);
  }));
}

function translateSkills(id, skills, field, original, japanese, chinese) {
  return skills.map(({ name }) => {
    const reviewed = overrides.skillIds[id]?.[name];
    const source = original[field].findLast((skill) => reviewed
      ? skill.id === reviewed
      : normalize(skill.name) === normalize(name));
    const japaneseName = japanese[field].find((skill) => skill.id === source?.id)?.name;
    const localized = chinese?.[field].find((skill) => skill.id === source?.id)?.name
      ?? skillNames[japaneseName]?.CN;
    if (!localized) throw new Error(`No Chinese skill for ${id} ${name}`);
    return localized;
  });
}

function translateServant(servant, region) {
  const id = servant.id;
  const original = atlas[region].get(id);
  const japanese = atlas.JP.get(id);
  const chinese = atlas.CN.get(id);
  const matchedNp = matchingNp(id, servant.noblePhantasm, original.noblePhantasms);
  if (!matchedNp && servant.noblePhantasm.name) throw new Error(`No original NP version for ${id}`);
  const chineseNp = chinese?.noblePhantasms.find((np) => np.id === matchedNp?.id);
  const japaneseNp = japanese.noblePhantasms.find((np) => np.id === matchedNp?.id);
  const noblePhantasm = Object.fromEntries(Object.keys(npFields).map((field) => {
    const originalValue = servant.noblePhantasm[field];
    if (!originalValue.trim()) return [field, originalValue];
    const translated = overrides.npText[id]?.[field] ?? chineseNp?.[field]
      ?? npMappings[field][japaneseNp?.[field]]?.CN;
    if (!translated) throw new Error(`No Chinese NP ${field} for ${id}`);
    return [field, text(field === "detail" ? withoutConditions(translated) : translated)];
  }));
  if (numbers(noblePhantasm.detail) !== numbers(servant.noblePhantasm.detail)) {
    throw new Error(`Review changed NP effect values for ${id}`);
  }
  const name = names[japanese.name]?.CN ?? chinese?.name;
  const profile = servant.profile
    ? text(overrides.profiles[id] ?? chinese?.profile?.comments?.[0]?.comment)
    : "";
  if (!name || (servant.profile && !profile)) throw new Error(`No Chinese profile for ${id}`);
  const localized = {
    name,
    cnSearchAlias: chinese?.name && chinese.name !== name ? chinese.name : undefined,
    classSkills: translateSkills(id, servant.classSkills, "classPassive", original, japanese, chinese),
    personalSkills: translateSkills(id, servant.personalSkills, "skills", original, japanese, chinese),
    noblePhantasm,
    profile,
  };
  if (untranslated.test(JSON.stringify(localized))) throw new Error(`Untranslated display text for ${id}`);
  return localized;
}

const voiceType = (group, name) => {
  if (group.type === "firstGet") return "summon";
  if (group.type === "treasureDevice") return "npChant";
  if (group.type !== "battle") return null;
  if (/개시|開始|start|开始/i.test(name)) return "battleStart";
  if (/전투불능|戦闘不能|defeated|불능|无法战斗|战斗不能/i.test(name)) return "defeat";
  if (/승리|勝利|victory|胜利/i.test(name)) return "victory";
  return null;
};

function voiceEntries(servant) {
  return (servant?.profile?.voices ?? []).flatMap((group) => group.voiceLines.map((line) => ({
    type: voiceType(group, line.name),
    source: group.svtId,
    prefix: group.voicePrefix ?? 0,
    ids: line.id,
    original: line.subtitle || line.text?.[0] || "",
    text: line.subtitle || line.text?.join("") || "",
    segments: line.text ?? [],
  }))).filter((line) => line.type);
}

function localizedVoice(source, localized) {
  if (!source) return "";
  const matching = localized.filter((line) => line.source === source.source);
  const exact = matching.find((line) => line.prefix === source.prefix && line.ids.join() === source.ids.join())
    ?? matching.find((line) => line.ids.join() === source.ids.join());
  if (exact) return exact.text;
  // Some regions split a recording into several entries. Only reuse the segments
  // belonging to this variant so another line is never pulled into the pool.
  const overlapping = matching.filter((line) => line.ids.some((id) => source.ids.includes(id)));
  return overlapping.flatMap((line) => line.ids.map((id, index) => source.ids.includes(id) ? line.segments[index] : "")).join("");
}

function translateDialogues(id, missing) {
  const saved = koreanDialogues[id] ?? japaneseDialogues[id];
  if (!saved) return null;
  const originalVoice = voiceEntries(atlas[koreanDialogues[id] ? "KR" : "JP"].get(id));
  const chineseVoice = voiceEntries(atlas.CN.get(id));
  return Object.fromEntries(Object.entries(saved).map(([type, lines]) => {
    const originals = originalVoice.filter((line) => line.type === type && line.original);
    const defaults = originals.filter((line) => line.prefix === 0);
    const localized = chineseVoice.filter((line) => line.type === type);
    const used = new Set();
    return [type, lines.map((line, index) => {
      const checked = overrides.dialogues[id]?.[type]?.[index];
      const matching = originals.find((item) => !used.has(item) && normalize(item.original) === normalize(line))
        ?? (defaults.length === lines.length ? defaults[index] : undefined);
      if (matching) used.add(matching);
      const translation = text(checked ?? localizedVoice(matching, localized)).replace(/\s*\n\s*/g, " ");
      if (Boolean(translation) !== Boolean(text(line)) || untranslated.test(translation)) {
        missing.push({ id, type, index, line, translation, sourceVoice: matching?.ids });
      }
      return translation;
    })];
  }));
}

const servants = {};
const dialogues = {};
const missing = [];
for (const [id, { servant, region }] of snapshot) {
  servants[id] = translateServant(servant, region);
  const translated = translateDialogues(id, missing);
  if (translated) dialogues[id] = translated;
}

if (missing.length) {
  if (process.argv.includes("--report")) console.log(JSON.stringify(missing, null, 2));
  throw new Error(`Missing or untranslated dialogue lines: ${missing.length}`);
}

const docsPath = new URL("../docs/servant-data-zh-CN.md", import.meta.url);
const docs = readFileSync(docsPath, "utf8");
const aliasTable = /<!-- cn-name-aliases:start -->[\s\S]*?<!-- cn-name-aliases:end -->/;
if (!aliasTable.test(docs)) throw new Error("Missing alias table markers in servant-data-zh-CN.md");
const aliasRows = Object.entries(servants)
  .filter(([, servant]) => servant.cnSearchAlias)
  .map(([id, servant]) => `| ${id} | ${servant.cnSearchAlias} | ${servant.name} |`);
const generatedTable = [
  "<!-- cn-name-aliases:start -->",
  "",
  "| 编号 | 国服快照显示名 | 应用沿用的角色名 |",
  "| --- | --- | --- |",
  ...aliasRows,
  "",
  "<!-- cn-name-aliases:end -->",
].join(docs.includes("\r\n") ? "\r\n" : "\n");

for (const [output, value] of Object.entries({ servants, dialogues })) {
  const path = new URL(`../src/data/${output}-zh-CN.json`, import.meta.url);
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

const updatedDocs = docs.replace(aliasTable, () => generatedTable);
if (updatedDocs !== docs) writeFileSync(docsPath, updatedDocs);
