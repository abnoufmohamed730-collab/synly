import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LockKeyhole,
  ShieldAlert,
} from "lucide-react";
import { supabase } from "../integrations/supabase/client";
import { useLanguage } from "../context/language-context";
import { LanguageSwitcher } from "../components/language-switcher";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { validateNewPassword } from "../lib/password-reset";

type Status = "checking" | "ready" | "invalid" | "success" | "code";
type FieldError = "policy" | "mismatch" | "generic" | "sessionExpired" | "codeInvalid" | "codeExpired" | null;

const OTP_LENGTH = 6;

export function ResetPasswordPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status>("checking");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [loading, setLoading] = useState(false);
  const [fieldError, setFieldError] = useState<FieldError>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [codeLoading, setCodeLoading] = useState(false);

  const errorText: Record<string, string> = {
    policy: t("recovery.errorPassword"),
    mismatch: t("recovery.errorMismatch"),
    generic: t("recovery.errorGeneric"),
    sessionExpired: t("reset.sessionExpired"),
    codeInvalid: t("recovery.errorOtp"),
    codeExpired: t("recovery.errorExpired"),
  };

  useEffect(() => {
    let active = true;

    const query = new URLSearchParams(window.location.search);
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const params = {
      code: query.get("code") ?? hash.get("code"),
      type: query.get("type") ?? hash.get("type"),
      recovery:
        query.get("recovery") === "true" ||
        hash.get("recovery") === "true" ||
        query.get("type") === "recovery" ||
        hash.get("type") === "recovery",
      error: query.get("error") ?? hash.get("error"),
      errorDescription: query.get("error_description") ?? hash.get("error_description"),
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || !session) return;
      // PASSWORD_RECOVERY fires when the recovery link/session is established;
      // SIGNED_IN/TOKEN_REFRESHED keep the form ready if the session refreshes.
      if (event === "PASSWORD_RECOVERY" || event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        setStatus("ready");
      }
    });

    const bootstrap = async () => {
      if (params.error) {
        setStatus("invalid");
        setFieldError("sessionExpired");
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();

      if (session) {
        // A code in the URL is single-use; clean it so it cannot be replayed.
        if (params.code) window.history.replaceState(null, "", "/reset-password");
        setStatus("ready");
        return;
      }

      if (params.code) {
        const { data } = await supabase.auth.exchangeCodeForSession(params.code);
        if (active) {
          if (data.session) {
            window.history.replaceState(null, "", "/reset-password");
            setStatus("ready");
          } else {
            setStatus("invalid");
            setFieldError("sessionExpired");
          }
        }
        return;
      }

      if (active) {
        setStatus("invalid");
        setFieldError("sessionExpired");
      }
    };

    void bootstrap();

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const strength = password.length === 0 ? 0 : Number(password.length >= 8) + Math.min(3,
    [/[A-Z]/.test(password), /[a-z]/.test(password), /[0-9]/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateNewPassword(password, confirmation);
    if (!validation.valid) {
      setFieldError(validation.reason === "policy" ? "policy" : "mismatch");
      return;
    }

    setLoading(true);
    setFieldError(null);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);

    if (error) {
      const message = error.message.toLowerCase();
      if (message.includes("weak password") || message.includes("password should") || message.includes("password must")) {
        setFieldError("policy");
      } else if (message.includes("session") || message.includes("jwt") || message.includes("not authenticated") || message.includes("auth")) {
        setStatus("invalid");
        setFieldError("sessionExpired");
      } else {
        setFieldError("generic");
      }
      return;
    }

    setStatus("success");
  };

  const handleSignIn = async () => {
    // The password changed; drop every session (including other devices) before
    // returning to the sign-in form.
    try {
      await supabase.auth.signOut({ scope: "global" });
    } catch {
      // Redirect anyway — the local session cannot keep the old password valid.
    }
    navigate("/login", { replace: true });
  };

  const handleCodeSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!email.trim() || code.length !== OTP_LENGTH) return;

    setCodeLoading(true);
    setFieldError(null);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: "recovery" });
      if (error) {
        const message = error.message.toLowerCase();
        setFieldError(message.includes("expired") ? "codeExpired" : "codeInvalid");
        return;
      }
      if (!data.session) {
        setFieldError("codeInvalid");
        return;
      }
      window.history.replaceState(null, "", "/reset-password");
      setStatus("ready");
    } catch {
      setFieldError("codeInvalid");
    } finally {
      setCodeLoading(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#090A0F] p-4 text-white md:p-8">
      <div className="ambient-glow float-slow -start-24 -top-24 h-96 w-96 bg-blue-600/20" />
      <div className="ambient-glow float-slower -bottom-24 -end-24 h-96 w-96 bg-orange-500/15" />
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between py-2">
        <Link to="/login" className="flex items-center gap-2.5">
          <img src="/logo.png" alt="Synly" className="h-10 w-10 rounded-xl object-cover" />
          <span className="text-2xl font-black tracking-wider">SYNLY</span>
        </Link>
        <LanguageSwitcher />
      </header>

      <main className="relative z-10 my-auto w-full py-8">
        <section className="glass-card glass-glow mx-auto w-full max-w-lg animate-[page-enter-active_.35s_ease-out] overflow-hidden rounded-3xl border-white/10 shadow-2xl">
          <div className="p-6 pb-5 sm:p-8">
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-blue-400/20 bg-blue-500/15 text-blue-300">
                {status === "success" && <CheckCircle2 className="h-6 w-6" />}
                {status === "invalid" && <ShieldAlert className="h-6 w-6" />}
                {(status === "ready" || status === "code" || status === "checking") && <LockKeyhole className="h-6 w-6" />}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-orange-400">{t("recovery.eyebrow")}</p>
                <p className="mt-1 text-sm text-slate-400">{t("recovery.subtitle")}</p>
              </div>
            </div>

            {status === "checking" && (
              <div className="flex flex-col items-center gap-4 py-10 text-center">
                <Loader2 className="h-8 w-8 animate-spin text-blue-300" />
                <p className="text-sm text-slate-400">{t("reset.checking")}</p>
              </div>
            )}

            {status === "ready" && (
              <>
                <h1 className="text-2xl font-bold">{t("reset.title")}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("reset.subtitle")}</p>
                <p className="mt-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2.5 text-xs leading-relaxed text-slate-400">
                  {t("reset.googleHint")}
                </p>

                <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="new-password" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      {t("reset.newPassword")}
                    </Label>
                    <div className="relative">
                      <LockKeyhole className="absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="new-password"
                        type={showPassword ? "text" : "password"}
                        autoComplete="new-password"
                        value={password}
                        onChange={(event) => { setPassword(event.target.value); setFieldError(null); }}
                        className="glass-input h-12 ps-10 pe-12 text-white"
                        aria-invalid={fieldError === "policy" || fieldError === "mismatch"}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((visible) => !visible)}
                        aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                        className="absolute end-3.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <div className="flex gap-1.5" aria-label={t("recovery.passwordStrength")}>
                      {[1, 2, 3, 4].map((level) => (
                        <span
                          key={level}
                          className={`h-1 flex-1 rounded-full transition-colors ${
                            strength >= level ? (strength < 2 ? "bg-red-400" : strength < 3 ? "bg-orange-400" : "bg-green-400") : "bg-white/10"
                          }`}
                        />
                      ))}
                    </div>
                    <p className="text-xs text-slate-500">
                      {t(strength < 2 ? "recovery.strengthWeak" : strength < 3 ? "recovery.strengthFair" : strength < 4 ? "recovery.strengthGood" : "recovery.strengthStrong")}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="confirm-password" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      {t("reset.confirmPassword")}
                    </Label>
                    <div className="relative">
                      <LockKeyhole className="absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input
                        id="confirm-password"
                        type={showConfirmation ? "text" : "password"}
                        autoComplete="new-password"
                        value={confirmation}
                        onChange={(event) => { setConfirmation(event.target.value); setFieldError(null); }}
                        className="glass-input h-12 ps-10 pe-12 text-white"
                        aria-invalid={fieldError === "mismatch"}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmation((visible) => !visible)}
                        aria-label={showConfirmation ? t("login.hidePassword") : t("login.showPassword")}
                        className="absolute end-3.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                      >
                        {showConfirmation ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {fieldError && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{errorText[fieldError]}</p>}

                  <Button
                    type="submit"
                    disabled={loading}
                    className="h-12 w-full rounded-xl bg-gradient-to-r from-blue-600 to-orange-500 font-bold text-white shadow-lg shadow-blue-950/40"
                  >
                    {loading ? <><Loader2 className="me-2 h-4 w-4 animate-spin" />{t("reset.saving")}</> : <>{t("reset.savePassword")}<Check className="ms-2 h-4 w-4" /></>}
                  </Button>
                </form>
              </>
            )}

            {status === "invalid" && (
              <div className="py-2 text-center">
                <h1 className="text-2xl font-bold">{t("reset.invalidTitle")}</h1>
                <p className="mt-3 text-sm leading-relaxed text-slate-400">{t("reset.invalidDescription")}</p>
                <div className="mt-6 flex flex-col gap-3">
                  <Link
                    to="/forgot-password"
                    className="flex h-12 w-full items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-orange-500 font-bold text-white"
                  >
                    {t("reset.requestNewLink")}
                  </Link>
                  <button
                    type="button"
                    onClick={() => { setStatus("code"); setFieldError(null); }}
                    className="text-sm font-semibold text-blue-300 hover:text-orange-300"
                  >
                    {t("reset.useCodeInstead")}
                  </button>
                </div>
                <Link to="/login" className="mt-5 inline-block text-sm text-slate-400 hover:text-white">
                  {t("recovery.backToLogin")}
                </Link>
              </div>
            )}

            {status === "code" && (
              <>
                <h1 className="text-2xl font-bold">{t("reset.codeTitle")}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("reset.codeDescription", { email: email || t("reset.codeEmailPlaceholder") })}</p>
                <form onSubmit={handleCodeSubmit} className="mt-6 space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="reset-email" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      {t("login.email")}
                    </Label>
                    <Input
                      id="reset-email"
                      type="email"
                      autoComplete="email"
                      dir="ltr"
                      autoFocus
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder={t("reset.codeEmailPlaceholder")}
                      className="glass-input h-12 text-white"
                      required
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="reset-code" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      {t("reset.codeLabel")}
                    </Label>
                    <Input
                      id="reset-code"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={OTP_LENGTH}
                      dir="ltr"
                      autoFocus
                      value={code}
                      onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, OTP_LENGTH))}
                      placeholder="123456"
                      className="glass-input h-12 text-center text-xl tracking-[0.4em] text-white"
                      required
                    />
                  </div>
                  {fieldError && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-center text-sm text-red-300">{errorText[fieldError]}</p>}
                  <Button
                    type="submit"
                    disabled={codeLoading || code.length !== OTP_LENGTH || !email.trim()}
                    className="h-12 w-full rounded-xl bg-gradient-to-r from-blue-600 to-orange-500 font-bold text-white"
                  >
                    {codeLoading ? <><Loader2 className="me-2 h-4 w-4 animate-spin" />{t("recovery.verifying")}</> : t("recovery.verifyCode")}
                  </Button>
                </form>
                <button
                  type="button"
                  onClick={() => { setStatus("invalid"); setFieldError(null); }}
                  className="mt-5 inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  {t("reset.backToLink")}
                </button>
              </>
            )}

            {status === "success" && (
              <div className="py-5 text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl border border-green-400/20 bg-green-500/10 text-green-300">
                  <CheckCircle2 className="h-8 w-8" />
                </div>
                <h1 className="mt-5 text-2xl font-bold">{t("reset.successTitle")}</h1>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-400">{t("reset.successDescription")}</p>
                <div className="mt-7 flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={handleSignIn}
                    className="flex h-12 w-full items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-orange-500 font-bold text-white shadow-lg shadow-blue-950/40"
                  >
                    {t("reset.signInNow")}
                  </button>
                  <button
                    type="button"
                    onClick={handleSignIn}
                    className="h-11 w-full rounded-xl border border-white/10 text-sm font-semibold text-slate-300 hover:bg-white/5"
                  >
                    {t("recovery.backToLogin")}
                  </button>
                </div>
              </div>
            )}
          </div>
          {(status === "ready" || status === "code") && (
            <div className="border-t border-white/10 bg-white/[0.02] px-6 py-4 text-center sm:px-8">
              <Link to="/login" className="inline-flex items-center gap-2 text-sm text-slate-400 transition-colors hover:text-white">
                {t("recovery.backToLogin")}
              </Link>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default ResetPasswordPage;