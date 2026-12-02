import { useSyncExternalStore } from "react";
import { normalizeCustomBattleEffects } from "./customSkillEffects";
import { CLASS_COLORS } from "./types";
import type { Servant, ServantClass, SkillEntry } from "./types";

export const customServantRanks: string[] = [
  "?", "E-", "E", "E+", "E++", "D-", "D", "D+", "D++", "C-", "C", "C+", "C++",
  "B-", "B", "B+", "B++", "A-", "A", "A+", "A++", "EX",
];

export const customServantLimits = {
  name: 80,
  profile: 3000,
  imageUrl: 2048,
  skillCount: 12,
  skillName: 100,
  skillDetail: 600,
  npName: 100,
  npRuby: 100,
  npType: 80,
  npDetail: 1000,
} as const;

const rankSet = new Set(customServantRanks);
// The official snapshots also use these values. Keep their glyphs when a
// template is copied so opening and saving it does not rewrite its ranks.
const templateStatRanks = new Set(["A+++", "A?", "C+++", "E(B)", "None"]);
const templateNpRanks = new Set([
  "-", "B+++", "B~EX", "B～EX", "C+++", "C+~A+", "C+~B+", "C+～A+", "C+～B+", "C~A+", "C～A+",
  "D~B", "D~B+", "D～B+", "E~A", "E~EX", "E～A", "E～EX", "None", "V", "なし", "없음", "－", "？", "Ａ", "Ａ+++", "Ｃ", "Ｃ＋", "Ｄ～Ｂ",
]);
const storagePrefix = "heavens-feel.custom-servant.v1.";
const deletedRecord = "null";

export function isCustomServant(id: number): boolean {
  return Number.isSafeInteger(id) && id <= -2;
}

export function newCustomServant(): Servant {
  return {
    id: 0,
    name: "",
    class: "Saber",
    stats: { strength: "C", endurance: "C", agility: "C", mana: "C", luck: "C", np: "C" },
    classSkills: [],
    personalSkills: [],
    noblePhantasm: { name: "", ruby: "", rank: "?", type: "", detail: "" },
    imageUrl: "",
    profile: "",
  };
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
  return value as Record<string, unknown>;
}

function field(value: unknown, limit: number, { required = false, multiline = false } = {}): string {
  if (value === undefined && !required) return "";
  if (typeof value !== "string") throw new Error("invalid");
  const text = value.trim();
  const controlText = multiline ? text.replace(/[\n\r\t]/g, "") : text;
  const hasControl = Array.from(controlText).some((char) => {
    const code = char.charCodeAt(0);
    return code < 32 || code === 127;
  });
  if (text.length > limit || (required && !text) || hasControl) throw new Error("invalid");
  return text;
}

function rank(value: unknown, templateRanks = templateStatRanks): string {
  if (typeof value !== "string") throw new Error("invalid");
  const text = value.trim();
  if (templateRanks.has(text)) return text;
  const normalized = text.normalize("NFKC").toUpperCase();
  if (!rankSet.has(normalized)) throw new Error("invalid");
  return normalized;
}

function imageUrl(value: unknown): string {
  const text = field(value, customServantLimits.imageUrl);
  if (!text) return "";
  try {
    const url = new URL(text);
    if (!/^https?:\/\/[^/]/i.test(text) || /[\s\\]/.test(text) || url.username || url.password) {
      throw new Error("invalid");
    }
  } catch {
    throw new Error("invalid");
  }
  return text;
}

function skills(value: unknown): SkillEntry[] {
  if (!Array.isArray(value) || value.length > customServantLimits.skillCount) throw new Error("invalid");
  return Array.from(value, (entry) => {
    const skill = record(entry);
    const battleEffects = normalizeCustomBattleEffects(skill.battleEffects);
    return {
      name: field(skill.name, customServantLimits.skillName, { required: true }),
      detail: field(skill.detail, customServantLimits.skillDetail, { multiline: true }),
      ...(battleEffects !== undefined && { battleEffects }),
    };
  });
}

function normalizeServant(value: unknown, id: number): Servant {
  const servant = record(value);
  const servantClass = servant.class;
  if (typeof servantClass !== "string" || !Object.hasOwn(CLASS_COLORS, servantClass)) throw new Error("invalid");
  const stats = record(servant.stats);
  const np = record(servant.noblePhantasm);
  return {
    id,
    name: field(servant.name, customServantLimits.name, { required: true }),
    class: servantClass as ServantClass,
    stats: {
      strength: rank(stats.strength), endurance: rank(stats.endurance), agility: rank(stats.agility),
      mana: rank(stats.mana), luck: rank(stats.luck), np: rank(stats.np),
    },
    classSkills: skills(servant.classSkills),
    personalSkills: skills(servant.personalSkills),
    noblePhantasm: {
      name: field(np.name, customServantLimits.npName),
      ruby: field(np.ruby, customServantLimits.npRuby),
      rank: rank(np.rank, templateNpRanks),
      type: field(np.type, customServantLimits.npType),
      detail: field(np.detail, customServantLimits.npDetail, { multiline: true }),
    },
    imageUrl: imageUrl(servant.imageUrl),
    profile: field(servant.profile, customServantLimits.profile, { multiline: true }),
  };
}

function readRecord(value: string, id: number): Servant {
  try {
    const parsed: unknown = JSON.parse(value);
    if (record(parsed).id !== id) throw new Error("invalid");
    return normalizeServant(parsed, id);
  } catch {
    throw new Error("storage");
  }
}

function withStorage<T>(operation: (storage: Storage) => T): T {
  try {
    return operation(window.localStorage);
  } catch (error) {
    if (error instanceof Error && error.message === "missing") throw error;
    throw new Error("storage");
  }
}

function allocateId(storage: Storage): number {
  // Per-card keys keep unrelated writes in different tabs independent. A tiny
  // deletion marker reserves the ID after the card contents have been removed.
  for (let attempt = 0; attempt < 16; attempt += 1) {
    const [high, low] = window.crypto.getRandomValues(new Uint32Array(2));
    const id = -((high & 0xfffff) * 0x100000000 + low + 2);
    if (storage.getItem(storagePrefix + id) === null) return id;
  }
  throw new Error("storage");
}

function requireStoredRecord(storage: Storage, id: number): void {
  const current = storage.getItem(storagePrefix + id);
  if (current === null || current === deletedRecord) throw new Error("missing");
  readRecord(current, id);
}

function save(servant: Servant): Servant {
  const id = record(servant).id;
  if (typeof id !== "number" || (id !== 0 && !isCustomServant(id))) throw new Error("invalid");
  const normalized = normalizeServant(servant, id);
  const saved = withStorage((storage) => {
    const savedId = id === 0 ? allocateId(storage) : id;
    if (id !== 0) requireStoredRecord(storage, id);
    const entry = { ...normalized, id: savedId };
    storage.setItem(storagePrefix + savedId, JSON.stringify(entry));
    return entry;
  });
  refresh();
  return saved;
}

function remove(id: number): void {
  if (!isCustomServant(id)) throw new Error("invalid");
  withStorage((storage) => {
    requireStoredRecord(storage, id);
    storage.setItem(storagePrefix + id, deletedRecord);
  });
  refresh();
}

const emptyServants: Servant[] = [];
const subscribers = new Set<() => void>();
let storedValues = new Map<number, string>();
let snapshot = emptyServants;

function refresh(): void {
  let values: Map<number, string>;
  try {
    values = withStorage((storage) => {
      const values = new Map<number, string>();
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (!key?.startsWith(storagePrefix)) continue;
        const id = Number(key.slice(storagePrefix.length));
        if (!isCustomServant(id) || key !== storagePrefix + id) continue;
        const value = storage.getItem(key);
        if (value !== null && value !== deletedRecord) values.set(id, value);
      }
      return values;
    });
  } catch {
    return;
  }
  if (values.size === storedValues.size && [...values].every(([id, value]) => storedValues.get(id) === value)) return;

  storedValues = values;
  snapshot = [...values].sort(([first], [second]) => second - first).flatMap(([id, value]) => {
    try {
      return [readRecord(value, id)];
    } catch {
      return [];
    }
  });
  for (const listener of subscribers) listener();
}

function storageChanged(event: StorageEvent): void {
  if (event.key === null || event.key.startsWith(storagePrefix)) refresh();
}

function subscribe(listener: () => void): () => void {
  if (subscribers.size === 0) window.addEventListener("storage", storageChanged);
  subscribers.add(listener);
  refresh();
  return () => {
    subscribers.delete(listener);
    if (subscribers.size === 0) window.removeEventListener("storage", storageChanged);
  };
}

function getSnapshot(): Servant[] {
  if (subscribers.size === 0) refresh();
  return snapshot;
}

export function useCustomServants(): { servants: Servant[]; save: typeof save; remove: typeof remove } {
  const servants = useSyncExternalStore(subscribe, getSnapshot, () => emptyServants);
  return { servants, save, remove };
}
