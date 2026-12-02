import { useState, useCallback, useMemo } from "react";
import i18n from "i18next";
import { setWarSkillLanguage } from "../i18n/skillKeys";
import type { Servant, ServantClass } from "../data/types";
import { BASIC_CLASSES } from "../data/types";
import servants from "../data/servants";
import { isCustomServant } from "../data/customServants";
import { EXTRA_INVASION_CHANCE, EXTRA_INVASION_PLAYER_WEIGHT } from "../simulation/config";

const EXTRA_CLASSES: ServantClass[] = ["Ruler", "Avenger", "MoonCancer", "AlterEgo", "Foreigner"];

export interface GrailWarResult {
  participants: Servant[];
  playerServant: Servant;
  hasExtraInvasion: boolean;
  extraServant: Servant | null;
  summonType: "random" | "catalyst";
  catalyst: Servant | null;
}

function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function tryExtraInvasion(servantPool: Servant[], participants: Servant[], playerIdx: number): { invaded: boolean; extraServant: Servant | null; newParticipants: Servant[] } {
  if (Math.random() > EXTRA_INVASION_CHANCE) return { invaded: false, extraServant: null, newParticipants: participants };

  const extraPool = EXTRA_CLASSES.flatMap((cls) => servantPool.filter((s) => s.class === cls));
  for (const s of servantPool) {
    if (isCustomServant(s.id) && (s.class === "Pretender" || s.class === "Shielder")) extraPool.push(s);
  }
  if (extraPool.length === 0) return { invaded: false, extraServant: null, newParticipants: participants };

  const extraServant = pickRandom(extraPool);

  const weights = participants.map((_, i) => (i === playerIdx ? EXTRA_INVASION_PLAYER_WEIGHT : 1));
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let roll = Math.random() * totalWeight;
  let replaceIdx = 0;
  for (let i = 0; i < weights.length; i++) {
    roll -= weights[i];
    if (roll <= 0) { replaceIdx = i; break; }
  }

  const newParticipants = [...participants];
  newParticipants[replaceIdx] = extraServant;

  return { invaded: true, extraServant, newParticipants };
}

function summonGrailWar(servantPool: Servant[], catalyst?: Servant): GrailWarResult {
  const getByClass = (cls: ServantClass) => servantPool.filter((s) => s.class === cls);

  if (catalyst) {
    const participants: Servant[] = [catalyst];
    const remainingClasses = BASIC_CLASSES.filter((cls) => cls !== catalyst.class);
    if (!BASIC_CLASSES.includes(catalyst.class)) {
      const removeIdx = Math.floor(Math.random() * remainingClasses.length);
      remainingClasses.splice(removeIdx, 1);
    }
    for (const cls of remainingClasses) {
      const pool = getByClass(cls).filter((s) => s.id !== catalyst.id);
      if (pool.length > 0) {
        participants.push(pickRandom(pool));
      }
    }
    const invasionPool = isCustomServant(catalyst.id) ? servantPool.filter(s => s.id !== catalyst.id) : servantPool;
    const { invaded, extraServant, newParticipants } = tryExtraInvasion(invasionPool, participants, 0);
    const playerServant = invaded && newParticipants[0].id !== catalyst.id
      ? newParticipants[0]
      : catalyst;

    return { participants: newParticipants, playerServant, hasExtraInvasion: invaded, extraServant, summonType: "catalyst", catalyst };
  }

  const participants: Servant[] = [];
  for (const cls of BASIC_CLASSES) {
    const pool = getByClass(cls);
    if (pool.length > 0) {
      participants.push(pickRandom(pool));
    }
  }
  const playerIdx = Math.floor(Math.random() * participants.length);

  const { invaded, extraServant, newParticipants } = tryExtraInvasion(servantPool, participants, playerIdx);
  const playerServant = newParticipants[playerIdx];

  return { participants: newParticipants, playerServant, hasExtraInvasion: invaded, extraServant, summonType: "random", catalyst: null };
}

export type GamePhase = "start" | "gacha" | "dashboard" | "simulation" | "rankings" | "trpg" | "editor";

export function useGrailWar(customPool: Servant[]) {
  // Random summons use the original pool. Localized card names are a display concern.
  const [phase, setPhase] = useState<GamePhase>("start");
  const pool = useMemo(() => customPool.length ? [...servants, ...customPool] : servants, [customPool]);
  const [originalWar, setOriginalWar] = useState<GrailWarResult | null>(null);
  const [edits, setEdits] = useState<Record<number, Servant>>({});
  const modified = Object.keys(edits).length > 0;
  const war = useMemo(() => {
    if (!originalWar || !modified) return originalWar;
    const apply = (s: Servant) => edits[s.id] ?? s;
    return {
      ...originalWar,
      participants: originalWar.participants.map(apply),
      playerServant: apply(originalWar.playerServant),
      extraServant: originalWar.extraServant && apply(originalWar.extraServant),
      catalyst: originalWar.catalyst && apply(originalWar.catalyst),
    };
  }, [originalWar, modified, edits]);
  const setWar = useCallback((next: GrailWarResult | null) => {
    setEdits({});
    setOriginalWar(next);
  }, []);
  const modifyServant = (id: number, stats: Servant["stats"], npRank: string) => {
    const base = originalWar?.participants.find(s => s.id === id);
    if (!base) return;
    const statsChanged = (Object.keys(stats) as (keyof Servant["stats"])[]).some(k => stats[k] !== base.stats[k]);
    setEdits(previous => {
      const next = { ...previous };
      if (statsChanged || npRank !== base.noblePhantasm.rank) {
        next[id] = {
          ...base,
          stats: { ...stats },
          modifiedStats: statsChanged,
          modifiedNoblePhantasmRank: npRank !== base.noblePhantasm.rank,
          noblePhantasm: { ...base.noblePhantasm, rank: npRank },
        };
      } else {
        delete next[id];
      }
      return next;
    });
  };
  const resetModifications = () => setEdits({});
  const openEditor = () => setPhase("editor");
  const [pendingTRPG, setPendingTRPG] = useState(false);

  const startWar = useCallback((catalyst?: Servant) => {
    setWarSkillLanguage(i18n.language);
    const result = summonGrailWar(pool, catalyst);
    setWar(result);
    setPendingTRPG(false);
    setPhase("gacha");
  }, [pool, setWar]);

  const designatedSummon = useCallback((playerServant: Servant, enemies: Servant[]) => {
    setWarSkillLanguage(i18n.language);
    const participants = [playerServant, ...enemies];
    setWar({
      participants,
      playerServant,
      hasExtraInvasion: false,
      extraServant: null,
      summonType: "catalyst",
      catalyst: playerServant,
    });
    setPendingTRPG(false);
    setPhase("gacha");
  }, [setWar]);

  const startWarForTRPG = useCallback(() => {
    setWarSkillLanguage(i18n.language);
    const result = summonGrailWar(pool);
    setWar(result);
    setPendingTRPG(true);
    setPhase("gacha");
  }, [pool, setWar]);

  const skipToBoard = useCallback(() => {
    if (pendingTRPG) {
      setPendingTRPG(false);
      setPhase("trpg");
    } else {
      setPhase("dashboard");
    }
  }, [pendingTRPG]);

  const gachaComplete = useCallback(() => {
    if (pendingTRPG) {
      setPendingTRPG(false);
      setPhase("trpg");
    } else {
      setPhase("dashboard");
    }
  }, [pendingTRPG]);

  const reroll = useCallback(() => {
    setWarSkillLanguage(i18n.language);
    const result = summonGrailWar(pool);
    setWar(result);
    setPhase("gacha");
  }, [pool, setWar]);

  const startSimulation = useCallback(() => {
    setPhase("simulation");
  }, []);

  const startTRPG = useCallback(() => {
    setPhase("trpg");
  }, []);

  const backToDashboard = useCallback(() => {
    setPhase("dashboard");
  }, []);

  const goHome = useCallback(() => {
    setWarSkillLanguage();
    setWar(null);
    setPhase("start");
  }, [setWar]);

  const goToRankings = useCallback(() => {
    setPhase("rankings");
  }, []);

  const backFromRankings = useCallback(() => {
    setWarSkillLanguage();
    setPhase("start");
  }, []);

  return { phase, war, modified, modifyServant, resetModifications, openEditor, startWar, designatedSummon, startWarForTRPG, gachaComplete, skipToBoard, reroll, goHome, startSimulation, startTRPG, backToDashboard, goToRankings, backFromRankings };
}
