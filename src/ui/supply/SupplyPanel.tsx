import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Servant } from "../../data/types";
import type { FactionState } from "../../core/factionTypes";
import type { SupplyMethod } from "../../core/manaTypes";
import {
  SUPPLY_AP,
  SUPPLY_INPUT_MAX,
  SUPPLY_INPUT_MIN,
  TRANSFER_EXPOSE_THRESHOLD,
  TRANSFER_STRAIN_THRESHOLD,
} from "../../data/config/mana";

interface SupplyPanelProps {
  faction: FactionState;
  servant: Servant;
  apLeft: number;
  onSupply: (method: SupplyMethod, input: number) => void;
  onSkip: () => void;
}

const METHODS: readonly SupplyMethod[] = ["ritual", "direct", "attune"];

/**
 * 표시용 전달 배율 근사치 (MANA-04 분산 테이블).
 * 의식 = 무분산(고정 ×1.0) / 직접 = 최대분산(만족도로 0.4~1.5×) / 동조 = 저분산(고정 ×0.6, 친밀도 강조).
 * NOTE: 실제 전달량·판정(대성공/대실패)은 core/reducer(T4 manaReducer)가 유일한 권위다 —
 * 여기 숫자는 슬라이더를 움직일 때 보여주는 미리보기 추정치일 뿐이다.
 */
const TRANSFER_MULT: Record<SupplyMethod, { lo: number; hi: number }> = {
  ritual: { lo: 1.0, hi: 1.0 },
  direct: { lo: 0.4, hi: 1.5 },
  attune: { lo: 0.6, hi: 0.6 },
};

// PC 우측 패널 / 모바일 드로어(마력공급 프롬프트). 순수 프레젠테이션 —
// 실제 공급 판정·서번트 실효 스탯 반영은 상위(통합 태스크)가 core/manaReducer로 위임한다.
export default function SupplyPanel({ faction, servant, apLeft, onSupply, onSkip }: SupplyPanelProps) {
  const { t } = useTranslation("trpg");
  const [method, setMethod] = useState<SupplyMethod | null>(null);

  const sliderMax = Math.max(1, Math.min(SUPPLY_INPUT_MAX, faction.mana));
  const sliderMin = Math.min(SUPPLY_INPUT_MIN, sliderMax);
  const [input, setInput] = useState(sliderMin);
  const clampedInput = Math.min(Math.max(input, sliderMin), sliderMax);

  const handleSelect = (m: SupplyMethod) => {
    if (apLeft < SUPPLY_AP[m]) return;
    setMethod((prev) => (prev === m ? null : m));
  };

  const mult = method ? TRANSFER_MULT[method] : null;
  const expectedLo = mult ? Math.round(clampedInput * mult.lo) : 0;
  const expectedHi = mult ? Math.round(clampedInput * mult.hi) : 0;

  const showRiskHint =
    method !== null &&
    method !== "ritual" &&
    (clampedInput >= TRANSFER_EXPOSE_THRESHOLD || clampedInput >= TRANSFER_STRAIN_THRESHOLD);

  return (
    <div className="supply-panel">
      <div className="supply-panel-header">
        <p className="supply-panel-title">{t("panels.supply.title")}</p>
        <p className="supply-panel-target">{servant.name}</p>
      </div>

      <div className="supply-method-list">
        {METHODS.map((m) => {
          const ap = SUPPLY_AP[m];
          const disabled = apLeft < ap;
          const selected = method === m;

          return (
            <div
              key={m}
              className={
                selected
                  ? "supply-method-card supply-method-card-selected"
                  : disabled
                    ? "supply-method-card supply-method-card-disabled"
                    : "supply-method-card"
              }
            >
              <button
                type="button"
                disabled={disabled}
                onClick={() => handleSelect(m)}
                className="supply-method-card-trigger"
              >
                <div className="supply-method-card-header">
                  <span className="supply-method-card-name">{t(`panels.supply.method.${m}.name`)}</span>
                  <span className="supply-method-card-ap">{t("panels.supply.apCost", { count: ap })}</span>
                </div>
                <p className="supply-method-card-tagline">{t(`panels.supply.method.${m}.tagline`)}</p>
                <span className="supply-method-card-badge">
                  {m === "direct" && (
                    <span aria-hidden="true" className="supply-method-card-dice">
                      🎲{" "}
                    </span>
                  )}
                  {t(`panels.supply.method.${m}.badge`)}
                </span>
              </button>

              {selected && (
                <div className="supply-method-expanded">
                  <div className="supply-input-label">
                    <span>{t("panels.supply.input")}</span>
                    <span className="supply-input-value">{clampedInput}</span>
                  </div>
                  <input
                    type="range"
                    min={sliderMin}
                    max={sliderMax}
                    value={clampedInput}
                    onChange={(e) => setInput(Number(e.target.value))}
                    className="supply-input-slider"
                  />

                  <div className="supply-readout">
                    <div className="supply-readout-row">
                      <span>{t("panels.supply.manaSpent")}</span>
                      <span>{clampedInput}</span>
                    </div>
                    <div className="supply-readout-row">
                      <span>{t("panels.supply.expectedTransfer")}</span>
                      <span>
                        {expectedLo === expectedHi ? `${expectedLo}` : `${expectedLo}~${expectedHi}`}
                      </span>
                    </div>
                    {m === "attune" && (
                      <div className="supply-readout-row supply-readout-affection">
                        <span>{t("panels.supply.affectionNote")}</span>
                        <span>▲▲</span>
                      </div>
                    )}
                  </div>

                  {showRiskHint && <p className="supply-risk-hint">{t("panels.supply.riskHint")}</p>}
                  {disabled && <p className="supply-ap-warning">{t("panels.supply.insufficientAp")}</p>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="supply-panel-actions">
        <button
          type="button"
          className="supply-confirm-btn"
          disabled={!method}
          onClick={() => method && onSupply(method, clampedInput)}
        >
          {t("panels.supply.confirm")}
        </button>
        <button type="button" className="supply-skip-btn" onClick={onSkip}>
          {t("panels.supply.skip")}
        </button>
      </div>
    </div>
  );
}
