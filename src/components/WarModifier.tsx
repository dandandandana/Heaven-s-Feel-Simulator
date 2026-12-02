import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useServantResolver } from "../contexts/ServantDataContext";
import { getServantTotalScore, STAT_KEYS } from "../data/types";
import { customServantRanks } from "../data/customServants";
import type { Servant } from "../data/types";
import { classLabel } from "../i18n/display";
import { getModifierText } from "../i18n/modifierText";

interface Props {
  participants: readonly Servant[];
  playerId: number;
  modified: boolean;
  onModify: (id: number, stats: Servant["stats"], npRank: string) => void;
  onReset: () => void;
  onClose: () => void;
}

interface Draft {
  stats: Servant["stats"];
  npRank: string;
}

const ranks = [...customServantRanks].reverse();
const selectClass = "mt-1 w-full rounded-lg border border-white/15 bg-[#0b0d21] px-3 py-2.5 text-sm text-white focus-visible:outline-2 focus-visible:outline-gold";

function RankField({ label, value, onChange }: { label: string; value: string; onChange: (rank: string) => void }) {
  return (
    <label className="block min-w-0 text-xs leading-5 text-gray-300">
      {label}
      <select className={`${selectClass} font-mono`} value={value} onChange={event => onChange(event.target.value)}>
        {!ranks.includes(value) && <option value={value}>{value || "—"}</option>}
        {ranks.map(rank => <option key={rank} value={rank}>{rank}</option>)}
      </select>
    </label>
  );
}

export default function WarModifier({ participants, playerId, modified, onModify, onReset, onClose }: Props) {
  const { t, i18n } = useTranslation();
  const text = getModifierText(i18n.language);
  const resolve = useServantResolver();
  const [selectedId, setSelectedId] = useState(playerId);
  const [drafts, setDrafts] = useState<Map<number, Draft>>(() => new Map());
  const [status, setStatus] = useState<"applied" | "restored" | null>(null);
  const selector = useRef<HTMLSelectElement>(null);
  useEffect(() => { selector.current?.focus(); }, []);

  const selected = participants.find(servant => servant.id === selectedId) ?? participants[0];
  if (!selected) return null;

  const initial = { stats: selected.stats, npRank: selected.noblePhantasm.rank };
  const draft = drafts.get(selected.id) ?? initial;
  const isDirty = draft.npRank !== initial.npRank || STAT_KEYS.some(key => draft.stats[key] !== initial.stats[key]);

  function edit(update: (previous: Draft) => Draft) {
    setStatus(null);
    setDrafts(previous => new Map(previous).set(selected.id, update(previous.get(selected.id) ?? initial)));
  }

  function apply() {
    if (!isDirty) return;
    onModify(selected.id, draft.stats, draft.npRank);
    setDrafts(previous => {
      const next = new Map(previous);
      next.delete(selected.id);
      return next;
    });
    setStatus("applied");
  }

  function reset() {
    onReset();
    setDrafts(new Map());
    setStatus("restored");
  }

  return (
    <form
      aria-label={text.title}
      className="mt-3 w-full rounded-xl border border-gold/35 bg-[#111329] p-4 shadow-lg sm:p-5"
      onSubmit={event => { event.preventDefault(); apply(); }}
      onKeyDown={event => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <label className="block text-sm font-semibold text-gray-200">
        {text.selectServant}
        <select
          ref={selector}
          className={selectClass}
          value={selected.id}
          onChange={event => { setSelectedId(Number(event.target.value)); setStatus(null); }}
        >
          {participants.map(servant => (
            <option key={servant.id} value={servant.id}>
              {resolve(servant).name} · {classLabel(servant.class, i18n.language)}
              {servant.id === playerId ? ` · ${t("dashboard.myServant")}` : ""}
            </option>
          ))}
        </select>
      </label>

      <div className="my-4 grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-3">
        {STAT_KEYS.map(key => (
          <RankField
            key={key}
            label={key === "np" ? text.npParameter : t(`card.stats.${key}`)}
            value={draft.stats[key]}
            onChange={value => edit(previous => ({ ...previous, stats: { ...previous.stats, [key]: value } }))}
          />
        ))}
      </div>

      <div className="grid items-center gap-3 rounded-lg border border-white/10 bg-black/10 p-3 sm:grid-cols-3">
        <RankField
          label={text.npRank}
          value={draft.npRank}
          onChange={npRank => edit(previous => ({ ...previous, npRank }))}
        />
        <p className="text-xs leading-5 text-gray-400 sm:col-span-2">{text.npHint}</p>
      </div>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-gray-300">
          {text.currentPower} <output className="ml-1 font-mono font-bold text-gold">{getServantTotalScore(selected).toFixed(1)}</output>
        </p>
        <p className="text-xs text-gray-300" role="status">
          {status ? text[status] : modified ? text.modified : ""}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={!isDirty} className="rounded-lg bg-gold px-4 py-2 text-sm font-bold text-[#111329] enabled:cursor-pointer enabled:hover:brightness-110 disabled:opacity-40">
          {text.apply}
        </button>
        <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-white/20 px-4 py-2 text-sm text-gray-200 hover:bg-white/10">
          {text.cancel}
        </button>
        <button type="button" disabled={!modified} onClick={reset} className="rounded-lg border border-white/20 px-4 py-2 text-sm text-gray-200 enabled:cursor-pointer enabled:hover:bg-white/10 disabled:opacity-40 sm:ml-auto">
          {text.reset}
        </button>
      </div>
    </form>
  );
}
