import React from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemePreference } from "../hooks/useTheme";

const LABELS: Record<ThemePreference, string> = { system: "Système", light: "Clair", dark: "Sombre" };
const NEXT: Record<ThemePreference, ThemePreference> = { system: "light", light: "dark", dark: "system" };

/** Header button cycling the colour theme: system → light → dark → system. */
export const ThemeToggle: React.FC = () => {
  const { preference, isDark, cycle } = useTheme();
  const Icon = preference === "system" ? Monitor : preference === "dark" ? Moon : Sun;
  const current = preference === "system" ? `Système (${isDark ? "sombre" : "clair"})` : LABELS[preference];

  return (
    <button
      type="button"
      onClick={cycle}
      aria-label={`Thème : ${current}. Passer au thème ${LABELS[NEXT[preference]].toLowerCase()}`}
      title={`Thème : ${current}`}
      className="h-11 w-11 inline-flex items-center justify-center bg-white hover:bg-slate-50 text-ink border-2 border-ink shadow-[2px_2px_0px_var(--color-ink)] active:translate-x-0.5 active:translate-y-0.5 transition-all focus-visible:ring-2 focus-visible:ring-blue-500 cursor-pointer"
      id="btn-theme"
    >
      <Icon className="w-4 h-4" aria-hidden="true" />
    </button>
  );
};
