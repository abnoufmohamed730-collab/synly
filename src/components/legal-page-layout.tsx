import { Link } from "react-router-dom";
import type { ReactNode } from "react";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { useLanguage } from "../context/language-context-instance";
import { LanguageSwitcher } from "./language-switcher";

export function LegalPageLayout({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const { t } = useLanguage();

  return (
    <div className="min-h-screen bg-[#090A0F] px-4 py-5 text-white sm:px-6 sm:py-8">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between gap-4">
        <Link to="/" className="flex items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-lime-400">
          <img src="/logo.png" alt="Synly" className="h-10 w-10 rounded-xl object-cover" />
          <span className="text-xl font-black tracking-wider">SYNLY</span>
        </Link>
        <div className="flex items-center gap-3">
          <LanguageSwitcher />
          <Link to="/" className="hidden items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-sm text-slate-300 transition hover:bg-white/5 hover:text-white sm:inline-flex">
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />{t("legal.nav.home")}
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl py-8 sm:py-12">
        <nav aria-label={t("legal.nav.ariaLabel")} className="mb-8 flex flex-wrap gap-2">
          {(["privacy", "terms", "support"] as const).map((page) => (
            <Link key={page} to={`/${page}`} className="rounded-full border border-white/10 bg-white/[0.04] px-4 py-2 text-sm font-semibold text-slate-300 transition hover:border-lime-400/40 hover:bg-lime-500/10 hover:text-white">
              {t(`legal.nav.${page}`)}
            </Link>
          ))}
        </nav>

        <section className="mb-8 overflow-hidden rounded-3xl border border-white/10 bg-slate-900/80 p-6 shadow-2xl shadow-black/20 sm:p-10">
          <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-lime-400/20 bg-lime-500/15 text-lime-300">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-3 max-w-3xl leading-7 text-slate-300">{lead}</p>
        </section>

        <div className="space-y-4">{children}</div>
      </main>

      <footer className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-3 border-t border-white/10 py-6 text-xs text-slate-400">
        <span>© {new Date().getFullYear()} Synly</span>
        <div className="flex flex-wrap gap-4">
          <Link to="/privacy" className="hover:text-white">{t("legal.nav.privacy")}</Link>
          <Link to="/terms" className="hover:text-white">{t("legal.nav.terms")}</Link>
          <Link to="/support" className="hover:text-white">{t("legal.nav.support")}</Link>
        </div>
      </footer>
    </div>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-white/10 bg-slate-900/60 p-5 sm:p-6">
      <h2 className="text-lg font-bold text-white">{title}</h2>
      <div className="mt-2 leading-7 text-slate-300">{children}</div>
    </section>
  );
}
