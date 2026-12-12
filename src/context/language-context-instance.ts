import { createContext, useContext } from "react";
import type { Lang } from "../lib/translations";

interface LanguageContextType {
  lang: Lang;
  setLang: (lang: Lang) => void;
  applyLang: (lang: Lang) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export type { LanguageContextType };

export const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error("useLanguage must be used within LanguageProvider");
  return context;
}
