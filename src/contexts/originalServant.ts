import { createContext, useCallback, useContext } from "react";
import type { Servant } from "../data/types";

export const OriginalServantContext = createContext<Map<number, Servant> | null>(null);

/** Restore the snapshot used by gameplay before handing a localized selection to the engine. */
export function useOriginalServantResolver() {
  const byId = useContext(OriginalServantContext);
  return useCallback((servant: Servant) => byId?.get(servant.id) ?? servant, [byId]);
}
