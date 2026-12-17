import { useLanguage } from "../context/language-context-instance";
import { cn } from "../lib/utils";
import { Languages } from "lucide-react";

export function LanguageSwitcher({ className }: { className?: string }) {
  const { lang, setLang, t } = useLanguage();

  return (
    <div
      className={cn(
        "flex items-center rounded-full border border-[#0B0D10]/10 bg-white/80 backdrop-blur-xl p-0.5 shadow-lg dark:border-white/10 dark:bg-white/5",
        className
      )}
    >
      <button
        onClick={() => setLang("en")}
        className={cn(
          "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-200 interactive-scale",
          lang === "en"
            ? "bg-[#D8F338] text-[#090A0B] shadow-lg shadow-lime-500/20"
            : "text-[#3F4752] dark:text-slate-400 hover:text-[#0B0D10] dark:hover:text-white"
        )}
        aria-label={t("common.switchToEnglish")}
      >
        EN
      </button>
      <button
        onClick={() => setLang("ar")}
        className={cn(
          "flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-200 interactive-scale",
          lang === "ar"
            ? "bg-[#D8F338] text-[#090A0B] shadow-lg shadow-lime-500/20"
            : "text-[#3F4752] dark:text-slate-400 hover:text-[#0B0D10] dark:hover:text-white"
        )}
        aria-label={t("common.switchToArabic")}
      >
        عربي
      </button>
    </div>
  );
}

export function LanguageSwitcherIcon({ className }: { className?: string }) {
  const { lang, setLang, t } = useLanguage();

  return (
    <button
      onClick={() => setLang(lang === "en" ? "ar" : "en")}
      className={cn(
        "flex items-center gap-2 rounded-lg border border-[#0B0D10]/10 bg-white/80 backdrop-blur-xl px-3 py-2 text-xs font-semibold text-[#3F4752] transition-colors hover:bg-black/5 hover:text-[#0B0D10] dark:border-white/10 dark:bg-white/5 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white",
        className
      )}
      aria-label={t("common.switchLanguage")}
    >
      <Languages className="h-4 w-4 text-lime-600 dark:text-lime-300" />
      {lang === "en" ? "EN" : "عربي"}
    </button>
  );
}
