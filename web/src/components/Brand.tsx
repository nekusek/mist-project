import { Moon, Sun } from "lucide-react";
import { tr, type Language } from "../i18n";

export function Brand() {
  return (
    <span className="mist-logo">
      <svg viewBox="0 0 42 36" width="38" height="34" aria-hidden="true">
        <path
          d="M3 23L13 6a2.6 2.6 0 0 1 4.5 0l2 3.5M11 27l13-22a2.7 2.7 0 0 1 4.6 0L39 23M21 27l6-10 6 10"
          fill="none"
          stroke="currentColor"
          strokeWidth="5.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      Mist
    </span>
  );
}

export interface PreferencesProps {
  dark: boolean;
  onTheme: () => void;
  language: Language;
  onLanguage: (language: Language) => void;
}

export function Preferences({ dark, onTheme, language, onLanguage }: PreferencesProps) {
  return (
    <div className="preferences">
      <div role="group" aria-label="Język / Language">
        {(["pl", "en"] as const).map((lang) => (
          <button
            type="button"
            key={lang}
            lang={lang}
            aria-pressed={lang === language}
            onClick={() => onLanguage(lang)}
            title={lang === "pl" ? "Polski" : "English"}
          >
            {lang.toUpperCase()}
          </button>
        ))}
      </div>
      <button className="tool" type="button" title={tr(dark ? "Light mode" : "Dark mode")} onClick={onTheme}>
        {dark ? <Sun /> : <Moon />}
      </button>
    </div>
  );
}
