import type { Servant, SkillEntry } from "./types";
import data from "./servants-zh-CN.json";

type ChineseText = {
  name: string;
  cnSearchAlias?: string;
  classSkills: string[];
  personalSkills: string[];
  noblePhantasm: Omit<Servant["noblePhantasm"], "rank">;
  profile: string;
};

const chineseText: Record<string, ChineseText> = data;

/** Historical rankings can include servants excluded from today's summon pool. */
export function getChineseServantName(id: number): string | undefined {
  return chineseText[id]?.name;
}

/** Matches a mainland display name omitted from the localized card label. */
export function matchesChineseServantAlias(id: number, query: string): boolean {
  const search = query.trim().toLowerCase();
  return Boolean(search && chineseText[id]?.cnSearchAlias?.toLowerCase().includes(search));
}

function localizeSkills(skills: SkillEntry[], names: string[]): SkillEntry[] {
  return skills.map((skill, index) => ({ ...skill, name: names[index] ?? skill.name }));
}

export function getChineseServant(servant: Servant): Servant {
  const text = chineseText[servant.id];
  if (!text) return servant;

  return {
    ...servant,
    name: text.name,
    classSkills: localizeSkills(servant.classSkills, text.classSkills),
    personalSkills: localizeSkills(servant.personalSkills, text.personalSkills),
    noblePhantasm: { ...servant.noblePhantasm, ...text.noblePhantasm, rank: servant.noblePhantasm.rank },
    profile: text.profile,
  };
}
