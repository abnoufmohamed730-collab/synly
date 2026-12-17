import { Link, useNavigate } from "react-router-dom";
import { Wrench, ArrowRight, ShieldCheck, Zap, Car, Sun, Moon } from "lucide-react";
import { useLanguage } from "../context/language-context-instance";
import { useTheme } from "next-themes";
import { LanguageSwitcher } from "../components/language-switcher";

export function WelcomePage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const { theme, setTheme } = useTheme();

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col justify-between p-6 md:p-12 relative overflow-hidden">
      {/* Background Glow Effects (iPhone ambient glow) */}
      <div className="ambient-glow float-slow top-1/4 -start-20 w-96 h-96 bg-lime-400/20" />
      <div className="ambient-glow float-slower bottom-10 -end-20 w-96 h-96 bg-lime-300/15" />

      {/* Top Header / Logo & Language Switcher & Theme Toggle */}
      <header className="flex items-center justify-between z-10 w-full max-w-6xl mx-auto">
        <div className="flex items-center gap-3">
          <img src="/logo.png" alt="Synly" className="w-11 h-11 rounded-2xl object-cover" />
          <span className="text-2xl font-black tracking-wider text-foreground">
            SYNLY
          </span>
        </div>

        <div className="flex items-center gap-2">
          <LanguageSwitcher />
          <button
            onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            className="rounded-xl p-2 hover:bg-accent text-muted-foreground transition-colors border border-border"
            aria-label="Toggle theme"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </header>

      {/* Hero Content */}
      <main className="max-w-3xl mx-auto text-center z-10 my-auto py-12">
        <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-card/60 border border-border text-lime-700 dark:text-lime-300 text-xs font-semibold mb-6 backdrop-blur-xl shadow-lg">
          <Zap className="w-3.5 h-3.5 text-lime-600 dark:text-lime-300" />
          <span>{t("welcome.tagline")}</span>
        </div>

        <h1 className="text-4xl sm:text-5xl md:text-6xl font-black tracking-tight mb-6 leading-tight text-foreground">
          {t("welcome.title1")}{" "}
          <span className="text-transparent bg-clip-text bg-gradient-to-r from-lime-400 via-lime-300 to-emerald-400 dark:from-lime-300 dark:via-lime-200 dark:to-emerald-200">
            {t("welcome.titleHighlight")}
          </span>
        </h1>

        <p className="text-muted-foreground text-base md:text-lg mb-10 leading-relaxed max-w-2xl mx-auto">
          {t("welcome.subtitle")}
        </p>

        <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
          <button
            onClick={() => navigate("/login")}
            className="w-full sm:w-auto px-8 py-4 rounded-2xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] hover:from-[#E2FF5A] hover:to-[#D6F24A] text-[#090A0B] font-bold flex items-center justify-center gap-3 shadow-xl shadow-lime-500/20 transition-all transform hover:-translate-y-0.5 border border-white/10 interactive-scale"
          >
            <span>{t("welcome.cta")}</span>
            <ArrowRight className="w-5 h-5 rtl:-scale-x-100" />
          </button>
        </div>
      </main>

      {/* Footer Features (Glassmorphism Cards) */}
      <footer className="grid grid-cols-1 md:grid-cols-3 gap-4 max-w-4xl mx-auto w-full z-10 pt-6">
        <div className="glass-card glass-glow rounded-2xl p-4 flex items-center gap-3 interactive-scale">
          <div className="w-10 h-10 rounded-xl bg-[#D8F338]/15 border border-[#D8F338]/30 flex items-center justify-center text-[#D8F338] flex-shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <span className="text-sm font-medium text-foreground">{t("welcome.feature1")}</span>
        </div>

        <div className="glass-card glass-glow rounded-2xl p-4 flex items-center gap-3 interactive-scale">
          <div className="w-10 h-10 rounded-xl bg-[#D8F338]/15 border border-[#D8F338]/30 flex items-center justify-center text-[#D8F338] flex-shrink-0">
            <Zap className="w-5 h-5" />
          </div>
          <span className="text-sm font-medium text-foreground">{t("welcome.feature2")}</span>
        </div>

        <div className="glass-card glass-glow rounded-2xl p-4 flex items-center gap-3 interactive-scale">
          <div className="w-10 h-10 rounded-xl bg-[#D8F338]/15 border border-[#D8F338]/30 flex items-center justify-center text-[#D8F338] flex-shrink-0">
            <Wrench className="w-5 h-5" />
          </div>
          <span className="text-sm font-medium text-foreground">{t("welcome.feature3")}</span>
        </div>
      </footer>
      <nav aria-label={t("legal.nav.ariaLabel")} className="relative z-10 mx-auto mt-7 flex w-full max-w-4xl flex-wrap justify-center gap-x-6 gap-y-3 text-sm text-slate-400 dark:text-slate-500">
        <Link to="/privacy" className="transition hover:text-foreground">{t("legal.nav.privacy")}</Link>
        <Link to="/terms" className="transition hover:text-foreground">{t("legal.nav.terms")}</Link>
        <Link to="/support" className="transition hover:text-foreground">{t("legal.nav.support")}</Link>
      </nav>
    </div>
  );
}