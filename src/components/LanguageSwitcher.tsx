import { useTranslation } from "react-i18next";

const LANGUAGES = [
  { code: "zh-CN", label: "简体中文" },
  { code: "ko", label: "한국어" },
  { code: "en", label: "EN" },
  { code: "ja", label: "日本語" },
] as const;

export default function LanguageSwitcher({ aboveTabs = false }: { aboveTabs?: boolean }) {
  const { i18n } = useTranslation();

  const changeLanguage = (lng: string) => {
    i18n.changeLanguage(lng);
    localStorage.setItem("lang", lng);
  };

  return (
    <div data-above-tabs={aboveTabs} className="language-switcher fixed bottom-4 left-4 z-50 flex items-center gap-1 text-xs opacity-40 hover:opacity-80 transition-opacity">
      {LANGUAGES.map(({ code, label }, i) => (
        <span key={code}>
          {i > 0 && <span className="text-gray-600 mx-0.5">|</span>}
          <button
            lang={code}
            aria-pressed={i18n.language === code}
            onClick={() => changeLanguage(code)}
            className={`cursor-pointer transition-colors ${
              i18n.language === code
                ? "text-gold font-bold"
                : "text-gray-500 hover:text-gray-300"
            }`}
          >
            {label}
          </button>
        </span>
      ))}
    </div>
  );
}
