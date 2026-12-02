import { createContext, useContext, useState, useEffect, useMemo, useCallback } from "react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { Servant } from "../data/types";
import { OriginalServantContext } from "./originalServant";
import defaultServants, { filterServants } from "../data/servants";
import { getChineseServant } from "../data/zhServants";
import { isCustomServant } from "../data/customServants";

interface ServantDataContextType {
  servants: Servant[];
  /** JA-only servants not in current language pool (for catalyst summon) */
  jaOnlyServants: Servant[];
  loading: boolean;
  byId: Map<number, Servant>;
}

const ServantDataContext = createContext<ServantDataContextType>({
  servants: defaultServants,
  jaOnlyServants: [],
  loading: false,
  byId: new Map(defaultServants.map((s) => [s.id, s])),
});
const chineseServants = defaultServants.map(getChineseServant);

export function useServantData() {
  return useContext(ServantDataContext);
}

/** Resolves any Servant object to its current-language version by ID */
export function useServantResolver() {
  const { byId } = useServantData();
  return useCallback((servant: Servant): Servant => {
    if (isCustomServant(servant.id)) return servant;
    const localized = byId.get(servant.id);
    if (!localized) return servant;
    if (!servant.modifiedStats && !servant.modifiedNoblePhantasmRank) return localized;
    return {
      ...localized,
      stats: servant.stats,
      noblePhantasm: { ...localized.noblePhantasm, rank: servant.noblePhantasm.rank },
      modifiedStats: servant.modifiedStats,
      modifiedNoblePhantasmRank: servant.modifiedNoblePhantasmRank,
    };
  }, [byId]);
}

async function loadServants(lang: "en" | "ja"): Promise<Servant[]> {
  try {
    const data = lang === "en"
      ? await import("../data/servants-en.json")
      : await import("../data/servants-ja.json");
    return filterServants(data.default as Servant[]);
  } catch {
    return defaultServants;
  }
}

export function ServantDataProvider({ children, customServants }: { children: ReactNode; customServants: Servant[] }) {
  const { i18n } = useTranslation();
  const lang = i18n.language;
  const [englishServants, setEnglishServants] = useState<Servant[]>();
  const [japaneseServants, setJapaneseServants] = useState<Servant[]>();

  useEffect(() => {
    if (lang !== "en" || englishServants) return;
    let active = true;
    loadServants("en").then((data) => {
      if (active) setEnglishServants(data);
    });
    return () => { active = false; };
  }, [lang, englishServants]);

  useEffect(() => {
    let active = true;
    loadServants("ja").then((jaServants) => {
      if (active) setJapaneseServants(jaServants);
    });
    return () => { active = false; };
  }, []);

  const localizedPool = lang === "en" ? englishServants : lang === "ja" ? japaneseServants : defaultServants;
  const originalPool = localizedPool ?? defaultServants;
  const loading = !localizedPool;
  const originalJaOnlyServants = useMemo(() => {
    const currentIds = new Set(originalPool.map((s) => s.id));
    return japaneseServants?.filter((s) => !currentIds.has(s.id)) ?? [];
  }, [japaneseServants, originalPool]);
  const servants = useMemo(() => [...customServants, ...(lang === "zh-CN" ? chineseServants : originalPool)],
    [customServants, lang, originalPool]);
  const jaOnlyServants = useMemo(() => lang === "zh-CN"
    ? originalJaOnlyServants.map(getChineseServant)
    : originalJaOnlyServants, [lang, originalJaOnlyServants]);

  const originalById = useMemo(() => lang === "zh-CN"
    ? new Map([...originalPool, ...originalJaOnlyServants].map((s) => [s.id, s]))
    : null, [lang, originalPool, originalJaOnlyServants]);

  const byId = useMemo(() => {
    const map = new Map<number, Servant>();
    for (const s of servants) map.set(s.id, s);
    for (const s of jaOnlyServants) map.set(s.id, s);
    return map;
  }, [servants, jaOnlyServants]);

  return (
    <OriginalServantContext.Provider value={originalById}>
      <ServantDataContext.Provider value={{ servants, jaOnlyServants, loading, byId }}>
        {children}
      </ServantDataContext.Provider>
    </OriginalServantContext.Provider>
  );
}
