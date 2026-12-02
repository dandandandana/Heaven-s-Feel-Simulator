import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { useServantData } from "../contexts/ServantDataContext";
import { customServantLimits as limits, customServantRanks, newCustomServant, useCustomServants } from "../data/customServants";
import { CUSTOM_BATTLE_EFFECT_LIMITS, MAX_CUSTOM_BATTLE_EFFECTS, normalizeCustomBattleEffects } from "../data/customSkillEffects";
import { CLASS_COLORS, STAT_KEYS } from "../data/types";
import type { CustomBattleEffect, Servant, ServantClass, SkillEntry } from "../data/types";
import { matchesChineseServantAlias } from "../data/zhServants";
import { classLabel } from "../i18n/display";
import { formatCustomBattleEffect, getEditorText, getSkillEffectText } from "../i18n/editorText";
import type { EditorText } from "../i18n/editorText";

interface Props {
  onBack: () => void;
}

const CLASSES = Object.keys(CLASS_COLORS) as ServantClass[];
const RANKS = new Set(customServantRanks);
const LEGACY_SKILL_RANK = /^(?:-|(?:[A-E][+-]{0,3}|EX)(?:\?|\((?:[A-E]|EX)\)|~(?:[A-E][+-]{0,3}|EX))?)$/u;
const INPUT = "w-full min-w-0 min-h-11 rounded-md border border-white/15 bg-dark-bg px-3! py-2! text-base text-gray-100 outline-none focus:border-magic-blue";
const BUTTON = "min-h-11 rounded-md border px-3! py-2! text-sm font-medium transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-magic-blue disabled:cursor-default disabled:opacity-40";
const PRIMARY = `${BUTTON} border-gold/70 text-gold hover:bg-gold/10`;
const SECONDARY = `${BUTTON} border-white/15 text-gray-200 hover:bg-white/10`;
const BLUE = `${BUTTON} border-magic-blue/60 text-magic-blue hover:bg-magic-blue/10`;
const DANGER = `${BUTTON} border-magic-red/60 text-red-400 hover:bg-magic-red/10`;
const PANEL = "flex min-w-0 flex-col gap-3 rounded-xl border border-white/10 bg-dark-surface p-4!";

type SkillList = "classSkills" | "personalSkills";
type DraftBattleEffect = Omit<CustomBattleEffect, "amount" | "chance"> & { amount: string; chance: string };
type DraftSkill = Omit<SkillEntry, "battleEffects"> & { rank: string; battleEffects: DraftBattleEffect[] };
type Draft = Omit<Servant, SkillList> & Record<SkillList, DraftSkill[]>;
type SaveError = "invalid" | "storage" | "missing" | "nameRequired" | "skillNameRequired" | "battleEffectsInvalid";
type Notice = "saved" | "deleted" | SaveError;

function effectFromDraft({ amount, chance, targetClass, ...effect }: DraftBattleEffect): CustomBattleEffect {
  return {
    ...effect,
    ...(effect.trigger === "versusClass" ? { targetClass } : {}),
    amount: Number(amount),
    chance: Number(chance),
  };
}

function unpackSkill(skill: SkillEntry): DraftSkill {
  const suffix = /^(.*?)\s+(\S+)\s*$/u.exec(skill.name);
  const normalizedRank = suffix?.[2].normalize("NFKC") ?? "";
  const knownRank = suffix && (RANKS.has(normalizedRank) || LEGACY_SKILL_RANK.test(normalizedRank));
  return {
    name: knownRank ? suffix[1] : skill.name,
    rank: knownRank ? suffix[2] : "",
    detail: skill.detail ?? "",
    battleEffects: (skill.battleEffects ?? []).map(effect => ({
      ...effect, amount: String(effect.amount), chance: String(effect.chance),
    })),
  };
}

function packSkill({ name, rank, detail, battleEffects }: DraftSkill): SkillEntry {
  const skill = { name: rank ? `${name.trim()} ${rank}` : name, detail };
  return battleEffects.length
    ? { ...skill, battleEffects: normalizeCustomBattleEffects(battleEffects.map(effectFromDraft)) }
    : skill;
}

function reportedError(error: unknown): SaveError {
  if (error instanceof Error && typeof error.cause === "string" && error.cause.startsWith("battleEffects")) {
    return "battleEffectsInvalid";
  }
  if (error instanceof Error && (error.message === "invalid" || error.message === "missing")) return error.message;
  return "storage";
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label className="flex min-w-0 flex-col gap-1.5 text-sm text-gray-200">
        <span>{label}</span>
        {children}
      </label>
      {hint && <span className="text-xs text-gray-400">{hint}</span>}
    </div>
  );
}

function RankSelect({ value, onChange, emptyLabel }: { value: string; onChange: (rank: string) => void; emptyLabel?: string }) {
  return (
    <select className={INPUT} value={value} onChange={event => onChange(event.target.value)}>
      {emptyLabel && <option value="">{emptyLabel}</option>}
      {value && !RANKS.has(value) && <option value={value}>{value}</option>}
      {customServantRanks.map(rank => <option key={rank} value={rank}>{rank}</option>)}
    </select>
  );
}

function RuleFields({ effect, label, language, onChange, onRemove }: {
  effect: DraftBattleEffect;
  label: string;
  language: string;
  onChange: (next: Partial<DraftBattleEffect>) => void;
  onRemove: () => void;
}) {
  const text = getSkillEffectText(language);
  const bound = CUSTOM_BATTLE_EFFECT_LIMITS[effect.kind];
  const amountHint = text.amountHint.replace("{{min}}", String(bound.min)).replace("{{max}}", String(bound.max));
  const rule = effectFromDraft(effect);
  let preview: string | null = null;
  let invalidField = "";
  try {
    normalizeCustomBattleEffects([rule]);
    preview = formatCustomBattleEffect(rule, language);
  } catch (error) {
    if (error instanceof Error && typeof error.cause === "string") invalidField = error.cause.split(".").at(-1) ?? "";
  }

  return (
    <fieldset aria-label={label} className="flex min-w-0 flex-col gap-3 rounded-lg border border-magic-blue/25 bg-dark-bg p-3!">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-magic-blue">{label}</h4>
        <button type="button" className={DANGER} onClick={onRemove}>{text.remove}</button>
      </div>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <Field label={text.trigger}>
          <select className={INPUT} value={effect.trigger}
            onChange={event => onChange({ trigger: event.target.value as DraftBattleEffect["trigger"] })}>
            {Object.entries(text.triggers).map(([value, copy]) => <option key={value} value={value}>{copy}</option>)}
          </select>
        </Field>
        {effect.trigger === "versusClass" && (
          <Field label={text.targetClass}>
            <select className={INPUT} value={effect.targetClass ?? ""} aria-invalid={invalidField === "targetClass"} required
              onChange={event => onChange({ targetClass: (event.target.value || undefined) as ServantClass | undefined })}>
              <option value="">{text.selectClass}</option>
              {CLASSES.map(value => <option key={value} value={value}>{classLabel(value, language)}</option>)}
            </select>
          </Field>
        )}
        <Field label={text.target}>
          <select className={INPUT} value={effect.target}
            onChange={event => onChange({ target: event.target.value as DraftBattleEffect["target"] })}>
            {Object.entries(text.targets).map(([value, copy]) => <option key={value} value={value}>{copy}</option>)}
          </select>
        </Field>
        <Field label={text.kind} hint={text.kindHints[effect.kind]}>
          <select className={INPUT} value={effect.kind}
            onChange={event => onChange({ kind: event.target.value as DraftBattleEffect["kind"] })}>
            {Object.entries(text.kinds).map(([value, copy]) => <option key={value} value={value}>{copy}</option>)}
          </select>
        </Field>
        <Field label={text.amount} hint={amountHint}>
          <input type="number" step={1} min={bound.min} max={bound.max} className={INPUT}
            value={effect.amount} aria-invalid={invalidField === "amount"} required
            onChange={event => onChange({ amount: event.target.value })} />
        </Field>
        <Field label={text.chance}>
          <input type="number" step={1} min={CUSTOM_BATTLE_EFFECT_LIMITS.chance.min} max={CUSTOM_BATTLE_EFFECT_LIMITS.chance.max}
            className={INPUT} value={effect.chance} aria-invalid={invalidField === "chance"} required
            onChange={event => onChange({ chance: event.target.value })} />
        </Field>
      </div>
      <p aria-live="polite" className={`text-sm wrap-anywhere ${preview ? "text-blue-200" : "text-red-300"}`}>{preview ?? text.invalidRule}</p>
    </fieldset>
  );
}

function SkillFields({ skills, text, title, addLabel, language, onChange }: {
  skills: DraftSkill[];
  text: EditorText;
  title: string;
  addLabel: string;
  language: string;
  onChange: (skills: DraftSkill[]) => void;
}) {
  const effectText = getSkillEffectText(language);
  const update = (index: number, next: Partial<DraftSkill>) =>
    onChange(skills.map((skill, i) => i === index ? { ...skill, ...next } : skill));

  return (
    <section className={PANEL}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-gold">{title}</h3>
        <button type="button" className={BLUE} disabled={skills.length >= limits.skillCount}
          onClick={() => onChange([...skills, { name: "", detail: "", rank: "", battleEffects: [] }])}>
          {addLabel}
        </button>
      </div>
      {skills.map((skill, index) => (
        <fieldset key={index} aria-label={`${title} ${index + 1}`} className="flex min-w-0 flex-col gap-2 rounded-lg border border-white/10 p-3!">
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(6rem,9rem)] gap-2">
            <Field label={text.skillName}>
              <input className={INPUT} value={skill.name} required maxLength={limits.skillName}
                onChange={event => update(index, { name: event.target.value })} />
            </Field>
            <Field label={text.rank}>
              <RankSelect value={skill.rank} emptyLabel={text.unranked} onChange={rank => update(index, { rank })} />
            </Field>
          </div>
          <Field label={text.skillDetail}>
            <textarea className={INPUT} rows={2} value={skill.detail} maxLength={limits.skillDetail}
              onChange={event => update(index, { detail: event.target.value })} />
          </Field>
          {skill.battleEffects.map((effect, i) => (
            <RuleFields key={i} effect={effect} label={`${effectText.title} ${i + 1}`} language={language}
              onChange={next => update(index, { battleEffects: skill.battleEffects.map((item, j) => j === i ? { ...item, ...next } : item) })}
              onRemove={() => update(index, { battleEffects: skill.battleEffects.filter((_, j) => j !== i) })} />
          ))}
          <div className="flex flex-wrap justify-between gap-2">
            <button type="button" className={BLUE} disabled={skill.battleEffects.length >= MAX_CUSTOM_BATTLE_EFFECTS}
              onClick={() => update(index, { battleEffects: [...skill.battleEffects, {
                trigger: "always", target: "self", kind: "score", amount: "1", chance: "100",
              }] })}>
              {effectText.add}
            </button>
            <button type="button" className={DANGER} onClick={() => onChange(skills.filter((_, i) => i !== index))}>
              {text.removeSkill}
            </button>
          </div>
        </fieldset>
      ))}
    </section>
  );
}

export default function ServantEditor({ onBack }: Props) {
  const { t, i18n } = useTranslation("common");
  const text = getEditorText(i18n.language);
  const effectText = getSkillEffectText(i18n.language);
  const { servants, save, remove } = useCustomServants();
  const official = useServantData();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [templateQuery, setTemplateQuery] = useState("");

  const openDraft = (source: Servant, id = source.id) => {
    setDraft({
      ...source,
      id,
      classSkills: source.classSkills.map(unpackSkill),
      personalSkills: source.personalSkills.map(unpackSkill),
    });
    setConfirmId(null);
    setNotice(null);
    window.scrollTo({ top: 0 });
  };

  const closeDraft = () => {
    setDraft(null);
    setNotice(null);
    window.scrollTo({ top: 0 });
  };

  const submitDraft = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft) return;
    if (!draft.name.trim()) {
      setNotice("nameRequired");
      return;
    }
    if ([...draft.classSkills, ...draft.personalSkills].some(skill => !skill.name.trim())) {
      setNotice("skillNameRequired");
      return;
    }
    try {
      save({
        ...draft,
        classSkills: draft.classSkills.map(packSkill),
        personalSkills: draft.personalSkills.map(packSkill),
      });
      setShowTemplates(false);
      closeDraft();
      setNotice("saved");
    } catch (error) {
      setNotice(reportedError(error));
    }
  };

  const removeServant = (id: number) => {
    try {
      remove(id);
      setConfirmId(null);
      setNotice("deleted");
    } catch (error) {
      setNotice(reportedError(error));
    }
  };

  const needle = templateQuery.trim().toLowerCase();
  const templates = showTemplates && !draft
    ? [...official.servants, ...official.jaOnlyServants].filter(servant =>
      servant.id > 0 && (servant.name.toLowerCase().includes(needle) ||
      (i18n.language === "zh-CN" && matchesChineseServantAlias(servant.id, needle))))
    : [];
  const success = notice === "saved" || notice === "deleted";
  const message = notice && (
    <p role={success ? "status" : "alert"} className={success ? "text-sm text-green-400" : "text-sm text-red-300"}>
      {notice === "battleEffectsInvalid" ? effectText.invalid : text[notice]}
    </p>
  );

  return (
    <motion.main
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      className="w-full max-w-4xl mx-auto! px-4! pt-8! pb-20! flex flex-col gap-4"
    >
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" className={SECONDARY} onClick={draft ? closeDraft : onBack}>
          {draft ? text.backToList : text.back}
        </button>
        <h1 className="text-2xl font-bold text-gold sm:text-3xl" style={{ fontFamily: "var(--font-serif)" }}>
          {draft ? draft.id === 0 ? text.createTitle : text.editTitle : text.title}
        </h1>
      </header>

      {!draft ? (
        <>
          <p className="text-sm text-gray-400">{text.localNote}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={PRIMARY} onClick={() => openDraft(newCustomServant())}>{text.create}</button>
            <button type="button" className={BLUE} aria-expanded={showTemplates}
              onClick={() => setShowTemplates(value => !value)}>{text.officialTemplates}</button>
          </div>
          {(confirmId === null || success) && message}
          {showTemplates && (
            <section className={PANEL} aria-label={text.officialTemplates}>
              <Field label={text.searchOfficial}>
                <input type="search" className={INPUT} value={templateQuery}
                  onChange={event => setTemplateQuery(event.target.value)} />
              </Field>
              {official.loading ? (
                <p role="status" className="text-sm text-gray-400">{text.officialLoading}</p>
              ) : templates.length === 0 ? (
                <p role="status" className="text-sm text-gray-400">{text.noOfficialMatches}</p>
              ) : (
                <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
                  {templates.map(servant => (
                    <li key={servant.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 p-2!">
                      <div className="min-w-0 flex-1 basis-32">
                        <p id={`official-servant-${servant.id}`} className="text-sm text-gray-100 wrap-anywhere">{servant.name}</p>
                        <p className="text-xs text-gray-400">{classLabel(servant.class)}</p>
                      </div>
                      <button type="button" className={SECONDARY} aria-describedby={`official-servant-${servant.id}`}
                        onClick={() => openDraft(servant, 0)}>{text.copyAsDraft}</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {servants.length === 0 ? (
            <p className={`${PANEL} text-sm text-gray-400`}>{text.empty}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {servants.map(servant => (
                <li key={servant.id} className={PANEL}>
                  <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-1 basis-32">
                      <h2 id={`custom-servant-${servant.id}`} className="font-semibold text-gray-100 wrap-anywhere">{servant.name}</h2>
                      <p className="text-sm text-gray-400">{classLabel(servant.class)}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" className={SECONDARY} aria-describedby={`custom-servant-${servant.id}`}
                        onClick={() => openDraft(servant)}>{text.edit}</button>
                      <button type="button" className={BLUE} aria-describedby={`custom-servant-${servant.id}`}
                        onClick={() => openDraft(servant, 0)}>{text.duplicate}</button>
                      <button type="button" className={DANGER} aria-expanded={confirmId === servant.id}
                        aria-describedby={`custom-servant-${servant.id}`}
                        onClick={() => { setConfirmId(servant.id); setNotice(null); }}>{text.delete}</button>
                    </div>
                  </div>
                  {confirmId === servant.id && (
                    <div className="flex flex-col gap-2 rounded-lg border border-magic-red/40 bg-magic-red/10 p-3!">
                      <p role="status" className="text-sm text-red-200 wrap-anywhere">
                        {text.deletePrompt.replace("{{name}}", () => servant.name)}
                      </p>
                      {!success && message}
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className={DANGER} onClick={() => removeServant(servant.id)}>{text.confirmDelete}</button>
                        <button type="button" className={SECONDARY} onClick={() => setConfirmId(null)}>{text.cancelDelete}</button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <form className="flex min-w-0 flex-col gap-4" noValidate onSubmit={submitDraft}>
          <section className={PANEL}>
            <h2 className="text-base font-semibold text-gold">{text.identity}</h2>
            <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(9rem,1fr)]">
              <Field label={text.name}>
                <input className={INPUT} value={draft.name} required maxLength={limits.name}
                  onChange={event => setDraft({ ...draft, name: event.target.value })} />
              </Field>
              <Field label={text.class}>
                <select className={INPUT} value={draft.class}
                  onChange={event => setDraft({ ...draft, class: event.target.value as ServantClass })}>
                  {CLASSES.map(value => <option key={value} value={value}>{classLabel(value)}</option>)}
                </select>
              </Field>
            </div>
            <Field label={text.profile}>
              <textarea className={INPUT} rows={5} value={draft.profile} maxLength={limits.profile}
                onChange={event => setDraft({ ...draft, profile: event.target.value })} />
            </Field>
            <Field label={text.image} hint={text.imageHint}>
              <input className={INPUT} inputMode="url" value={draft.imageUrl} maxLength={limits.imageUrl}
                onChange={event => setDraft({ ...draft, imageUrl: event.target.value })} />
            </Field>
          </section>

          <section className={PANEL}>
            <h2 className="text-base font-semibold text-gold">{text.parameters}</h2>
            <div className="grid grid-cols-2 gap-3 min-[440px]:grid-cols-3 sm:grid-cols-6">
              {STAT_KEYS.map(key => (
                <Field key={key} label={t(`card.stats.${key}`)}>
                  <RankSelect value={draft.stats[key]}
                    onChange={rank => setDraft({ ...draft, stats: { ...draft.stats, [key]: rank } })} />
                </Field>
              ))}
            </div>
          </section>

          <section className={PANEL}>
            <h2 className="text-base font-semibold text-gold">{text.noblePhantasm}</h2>
            <div className="grid min-w-0 gap-3 sm:grid-cols-2">
              <Field label={text.npName}>
                <input className={INPUT} value={draft.noblePhantasm.name} maxLength={limits.npName}
                  onChange={event => setDraft({ ...draft, noblePhantasm: { ...draft.noblePhantasm, name: event.target.value } })} />
              </Field>
              <Field label={text.npRuby}>
                <input className={INPUT} value={draft.noblePhantasm.ruby} maxLength={limits.npRuby}
                  onChange={event => setDraft({ ...draft, noblePhantasm: { ...draft.noblePhantasm, ruby: event.target.value } })} />
              </Field>
              <Field label={text.npType}>
                <input className={INPUT} value={draft.noblePhantasm.type} maxLength={limits.npType}
                  onChange={event => setDraft({ ...draft, noblePhantasm: { ...draft.noblePhantasm, type: event.target.value } })} />
              </Field>
              <Field label={text.rank}>
                <RankSelect value={draft.noblePhantasm.rank}
                  onChange={rank => setDraft({ ...draft, noblePhantasm: { ...draft.noblePhantasm, rank } })} />
              </Field>
            </div>
            <Field label={text.npDetail}>
              <textarea className={INPUT} rows={3} value={draft.noblePhantasm.detail} maxLength={limits.npDetail}
                onChange={event => setDraft({ ...draft, noblePhantasm: { ...draft.noblePhantasm, detail: event.target.value } })} />
            </Field>
          </section>

          <p className="text-sm text-gray-400">{effectText.modeHint.replace("{{max}}", String(MAX_CUSTOM_BATTLE_EFFECTS))}</p>
          <SkillFields title={text.classSkills} addLabel={text.addClassSkill} text={text} language={i18n.language}
            skills={draft.classSkills} onChange={classSkills => setDraft({ ...draft, classSkills })} />
          <SkillFields title={text.personalSkills} addLabel={text.addPersonalSkill} text={text} language={i18n.language}
            skills={draft.personalSkills} onChange={personalSkills => setDraft({ ...draft, personalSkills })} />
          {message}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className={PRIMARY}>{text.save}</button>
            <button type="button" className={SECONDARY} onClick={closeDraft}>{text.cancel}</button>
          </div>
        </form>
      )}
    </motion.main>
  );
}
