import { useTranslation } from "react-i18next";
import type { NpResponse } from "../../core/combatTypes";

export interface NpResponseOption {
  choice: NpResponse;
  enabled: boolean;
  reasonKey?: string;
}

export interface NpResponseMenuProps {
  options: NpResponseOption[];
  onChoose: (c: NpResponse) => void;
}

// §7.6 보구 개방 대응 1턴 — 항상 이 고정 순서로 보여준다 (locked 항목도 그대로 노출해
// INFO-10 긴장감을 만든다: "진명 미특정" 이유가 버젓이 보이는 채로 잠겨 있다).
const CHOICE_ORDER: NpResponse[] = ["evade", "guard", "sealEscape", "disengage", "counterNp"];

export default function NpResponseMenu({ options, onChoose }: NpResponseMenuProps) {
  const { t } = useTranslation("trpg");

  return (
    <div className="np-response-menu">
      <p className="np-response-menu-title">{t("combat.npResponse.title")}</p>
      <div className="np-response-menu-grid">
        {CHOICE_ORDER.map((choice) => {
          const entry = options.find((o) => o.choice === choice);
          const enabled = entry?.enabled ?? false;
          return (
            <div key={choice} className="np-response-item">
              <button
                type="button"
                className={enabled ? "np-response-btn" : "np-response-btn np-response-btn-disabled"}
                disabled={!enabled}
                onClick={() => enabled && onChoose(choice)}
              >
                {t(`combat.npResponse.choice.${choice}`)}
              </button>
              {!enabled && entry?.reasonKey && <p className="np-response-reason">{t(entry.reasonKey)}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
