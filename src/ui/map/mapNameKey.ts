// OWNED BY T12 (FE-2 map viewport).
//
// fuyuki.ts (src/data/map/fuyuki.ts, T3, read-only from here) encodes i18n
// keys as "map:district.<id>" / "map:node.<id>" — a namespace:key shorthand
// that *looks* like i18next's own "ns:key" syntax, but there is no separate
// "map" i18next namespace (i18n/index.ts only registers
// common/incantation/simulation/trpg, and this task must not touch that
// file). The actual content lives inside the "trpg" namespace, under a
// "map" sub-tree: trpg.json → map.district.<id> / map.node.<id>.
//
// This helper bridges the two spellings: it rewrites the FIRST colon only,
// turning "map:district.ryuudou" into "map.district.ryuudou" so callers can
// do:
//
//   const { t } = useTranslation("trpg");
//   t(mapNameKey(districtDef.nameKey))   // -> t("map.district.ryuudou")
//
// Node ids themselves contain a colon (`${districtId}:${nodeName}`), e.g.
// nameKey "map:node.ryuudou:mountain-gate". Only the first colon (the
// "map:node" one) is rewritten, so this becomes
// "map.node.ryuudou:mountain-gate" — a valid (if unusual-looking) key path
// into trpg.json's map.node object, which itself uses the full colon-joined
// node id as a literal object key.
//
// INTEGRATION (later tasks): any other code that renders a district/node
// name from a fuyuki.ts nameKey (log lines, narrative text, tooltips, …)
// should reuse this helper instead of re-deriving the same string surgery.
export function mapNameKey(nameKey: string): string {
  const idx = nameKey.indexOf(":");
  if (idx === -1) return nameKey;
  return `${nameKey.slice(0, idx)}.${nameKey.slice(idx + 1)}`;
}
