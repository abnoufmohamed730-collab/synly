import { useEffect, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Mail,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "../integrations/supabase/client";
import { useLanguage } from "../context/language-context-instance";
import { LanguageSwitcher } from "../components/language-switcher";
import { Button } from "../components/ui/button";
import { CaptchaChallenge } from "../components/CaptchaChallenge";
import { otpCaptchaConfigured } from "@/lib/otp-captcha-config";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { usePasswordRecovery } from "../hooks/use-password-recovery";

const otpLength = 6;

export function ForgotPasswordPage() {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const recovery = usePasswordRecovery();
  const [otp, setOtp] = useState(Array(otpLength).fill(""));
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const [mode, setMode] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState("");
  const [emailSent, setEmailSent] = useState<string | null>(null);
  const [codeMode, setCodeMode] = useState(false);
  const [code, setCode] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailError, setEmailError] = useState<"invalid-email" | "rate-limited" | "code-invalid" | "generic" | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const isArabic = lang === "ar";

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const emailErrorText: Record<string, string> = {
    "invalid-email": t("forgot.invalidEmail"),
    "rate-limited": t("forgot.rateLimited"),
    "code-invalid": t("forgot.codeInvalid"),
    generic: t("forgot.generic"),
  };

  const sendResetLink = async (target: string) => {
    const normalized = target.trim();
    setEmailLoading(true);
    setEmailError(null);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalized, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (error) {
        if (error.status === 429) {
          setCooldown(60);
          setEmailError("rate-limited");
        } else {
          setEmailError("generic");
        }
        return false;
      }
      setEmailSent(normalized);
      setCooldown(60);
      setCodeMode(false);
      setCode("");
      return true;
    } catch {
      setEmailError("generic");
      return false;
    } finally {
      setEmailLoading(false);
    }
  };

  const handleEmailRequest = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError("invalid-email");
      return;
    }
    await sendResetLink(trimmed);
  };

  const handleCodeVerify = async (event: FormEvent) => {
    event.preventDefault();
    if (code.length !== otpLength || !email.trim()) return;
    setEmailLoading(true);
    setEmailError(null);
    try {
      const { data, error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code, type: "recovery" });
      if (error || !data.session) {
        setEmailError("code-invalid");
        return;
      }
      window.history.replaceState(null, "", "/reset-password");
      navigate("/reset-password", { replace: true });
    } catch {
      setEmailError("code-invalid");
    } finally {
      setEmailLoading(false);
    }
  };

  const errorText: Record<string, string> = {
    "phone-invalid": t("recovery.errorPhone"),
    "otp-invalid": t("recovery.errorOtp"),
    "otp-expired": t("recovery.errorExpired"),
    "password-mismatch": t("recovery.errorMismatch"),
    "password-too-short": t("recovery.errorPassword"),
    "request-failed": t("recovery.errorGeneric"),
    "rate-limited": t("recovery.errorRateLimited"),
    "service-unavailable": t("recovery.errorUnavailable"),
  };

  const handleRequest = async (event: FormEvent) => {
    event.preventDefault();
    const token = captchaToken || undefined;
    setCaptchaToken("");
    setCaptchaKey((key) => key + 1);
    const result = await recovery.requestCode(undefined, lang, token);
    if (result) {
      setOtp(Array(otpLength).fill(""));
      toast.success(t("recovery.codeSent"));
      otpRefs.current[0]?.focus();
    }
  };

  const updateOtp = (index: number, value: string) => {
    const digits = value.replace(/\D/g, "");
    if (!digits) {
      setOtp((current) => current.map((digit, i) => i === index ? "" : digit));
      return;
    }
    const chars = digits.slice(0, otpLength - index).split("");
    setOtp((current) => {
      const next = [...current];
      chars.forEach((digit, offset) => { next[index + offset] = digit; });
      return next;
    });
    otpRefs.current[Math.min(index + chars.length, otpLength - 1)]?.focus();
  };

  const handleOtpKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace" && !otp[index] && index > 0) otpRefs.current[index - 1]?.focus();
    if (event.key === "ArrowLeft" && index > 0) otpRefs.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < otpLength - 1) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpPaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, otpLength);
    if (!pasted) return;
    event.preventDefault();
    setOtp([...pasted, ...Array(otpLength - pasted.length).fill("")]);
    otpRefs.current[Math.min(pasted.length, otpLength - 1)]?.focus();
  };

  const handleVerify = async (event: FormEvent) => {
    event.preventDefault();
    const valid = await recovery.verifyCode(otp.join(""));
    if (valid) toast.success(t("recovery.otpVerified"));
  };

  const handleReset = async (event: FormEvent) => {
    event.preventDefault();
    const success = await recovery.resetPassword(password, confirmation);
    if (success) toast.success(t("recovery.resetSuccess"));
  };

  const strength = password.length === 0 ? 0 : Number(password.length >= 8) + Math.min(3,
    [/[A-Z]/.test(password), /[a-z]/.test(password), /[0-9]/.test(password), /[^A-Za-z0-9]/.test(password)].filter(Boolean).length
  );
  const maskedPhone = recovery.challenge?.phone.replace(/(\+\d{1,3})\d+(\d{2})$/, "$1••••••$2") ?? recovery.phone;
  const steps = [t("recovery.stepPhone"), t("recovery.stepOtp"), t("recovery.stepPassword")];
  const currentStep = recovery.step === "phone" ? 0 : recovery.step === "otp" ? 1 : 2;

  const resendCode = async () => {
    const token = captchaToken || undefined;
    setCaptchaToken("");
    setCaptchaKey((key) => key + 1);
    await recovery.requestCode(undefined, lang, token);
  };

  const changeChannel = async (channel: "whatsapp" | "sms") => {
    const token = captchaToken || undefined;
    setCaptchaToken("");
    setCaptchaKey((key) => key + 1);
    const challenge = await recovery.requestCode(channel, lang, token);
    if (challenge) {
      setOtp(Array(otpLength).fill(""));
      toast.success(t("recovery.codeSent"));
    }
  };

  const switchMode = (next: "email" | "phone") => {
    setMode(next);
    setEmailError(null);
    if (next === "email") setCodeMode(false);
  };

  const icon = mode === "email"
    ? <Mail className="h-6 w-6" />
    : recovery.step === "phone" ? <ShieldCheck className="h-6 w-6" />
    : recovery.step === "otp" ? <MessageCircle className="h-6 w-6" />
    : recovery.step === "password" ? <LockKeyhole className="h-6 w-6" />
    : <CheckCircle2 className="h-6 w-6" />;

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-[#090A0F] p-4 text-white md:p-8">
      <div className="ambient-glow float-slow -start-24 -top-24 h-96 w-96 bg-lime-400/20" />
      <div className="ambient-glow float-slower -bottom-24 -end-24 h-96 w-96 bg-lime-300/15" />
      <header className="relative z-10 mx-auto flex w-full max-w-6xl items-center justify-between py-2">
        <Link to="/login" className="flex items-center gap-2.5">
          <img src="/logo.png" alt="Synly" className="h-10 w-10 rounded-xl object-cover" />
          <span className="text-2xl font-black tracking-wider">SYNLY</span>
        </Link>
        <LanguageSwitcher />
      </header>

      <main className="relative z-10 my-auto w-full py-8">
        <section key={recovery.step} className="glass-card glass-glow mx-auto w-full max-w-lg animate-[page-enter-active_.35s_ease-out] overflow-hidden rounded-3xl border-white/10 shadow-2xl">
          <div className="p-6 pb-4 sm:p-8 sm:pb-5">
            <div className="mb-6 flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[#D8F338]/20 bg-[#D8F338]/15 text-[#D8F338]">
                {icon}
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-[#D8F338]">{t("recovery.eyebrow")}</p>
                <p className="mt-1 text-sm text-slate-400">{t("recovery.subtitle")}</p>
              </div>
            </div>

            <div className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-white/5 p-1">
              <button
                type="button"
                aria-pressed={mode === "email"}
                onClick={() => switchMode("email")}
                className={`flex h-10 items-center justify-center rounded-lg text-sm font-semibold transition-all ${mode === "email" ? "bg-white/10 text-white shadow-sm" : "text-slate-400 hover:text-white"}`}
              >
                <Mail className="me-2 h-4 w-4" />
                {t("forgot.emailMode")}
              </button>
              <button
                type="button"
                aria-pressed={mode === "phone"}
                onClick={() => switchMode("phone")}
                className={`flex h-10 items-center justify-center rounded-lg text-sm font-semibold transition-all ${mode === "phone" ? "bg-white/10 text-white shadow-sm" : "text-slate-400 hover:text-white"}`}
              >
                <Phone className="me-2 h-4 w-4" />
                {t("forgot.phoneMode")}
              </button>
            </div>

            {mode === "phone" && recovery.step !== "complete" && (
              <div className="mb-7 grid grid-cols-3 gap-2" aria-label={t("recovery.progress")}>
                {steps.map((step, index) => (
                  <div key={step} className="space-y-2">
                    <div className={`h-1 rounded-full ${index <= currentStep ? "bg-gradient-to-r from-[#D8F338] to-[#C8EE2B]" : "bg-white/10"}`} />
                    <p className={`text-[10px] font-medium sm:text-xs ${index === currentStep ? "text-white" : "text-slate-500"}`}>{step}</p>
                  </div>
                ))}
              </div>
            )}

            {mode === "email" ? (
              <>
                <h1 className="text-2xl font-bold">{t("forgot.title")}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("forgot.subtitle")}</p>

                {emailSent ? (
                  <div className="mt-6 space-y-5">
                    <div role="status" aria-live="polite" className="flex items-start gap-3 rounded-xl border border-emerald-400/20 bg-emerald-500/10 p-4">
                      <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
                      <p className="text-sm leading-relaxed text-emerald-200">{t("forgot.linkSent", { email: emailSent })}</p>
                    </div>

                    {!codeMode ? (
                      <>
                        <Button
                          type="button"
                          onClick={() => navigate("/reset-password", { replace: true })}
                          className="h-12 w-full rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] font-bold text-[#090A0B] shadow-lg shadow-[#D8F338]/40"
                        >
                          {t("forgot.openResetPage")}
                          <ArrowRight className={`ms-2 h-4 w-4 ${isArabic ? "rotate-180" : ""}`} />
                        </Button>
                        <button
                          type="button"
                          onClick={() => { setCodeMode(true); setEmailError(null); }}
                          className="w-full text-center text-sm font-semibold text-[#D8F338] transition-colors hover:text-[#E2FF5A]"
                        >
                          {t("forgot.useCode")}
                        </button>
                        <button
                          type="button"
                          onClick={() => void sendResetLink(emailSent)}
                          disabled={emailLoading || cooldown > 0}
                          className="w-full text-center text-xs font-medium text-slate-400 transition-colors hover:text-slate-200 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {emailLoading ? t("forgot.sending") : cooldown > 0 ? t("forgot.resendIn", { seconds: cooldown }) : t("forgot.resend")}
                        </button>
                      </>
                    ) : (
                      <form onSubmit={handleCodeVerify} className="space-y-4">
                        <div className="space-y-2">
                          <Label htmlFor="recovery-code" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                            {t("forgot.codeLabel")}
                          </Label>
                          <Input
                            id="recovery-code"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={otpLength}
                            dir="ltr"
                            autoFocus
                            value={code}
                            onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, otpLength))}
                            placeholder="123456"
                            className="glass-input h-12 text-center text-xl tracking-[0.4em] text-white"
                            required
                          />
                        </div>
                        {emailError && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-center text-sm text-red-300">{emailErrorText[emailError]}</p>}
                        <Button
                          type="submit"
                          disabled={emailLoading || code.length !== otpLength}
                          className="h-12 w-full rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] font-bold text-[#090A0B]"
                        >
                          {emailLoading ? <><Loader2 className="me-2 h-4 w-4 animate-spin" />{t("recovery.verifying")}</> : t("forgot.verifyCode")}
                        </Button>
                        <button
                          type="button"
                          onClick={() => { setCodeMode(false); setEmailError(null); }}
                          className="w-full text-center text-xs font-medium text-slate-400 transition-colors hover:text-slate-200"
                        >
                          {t("forgot.codeCancel")}
                        </button>
                      </form>
                    )}

                    <Link to="/login" className="block text-center text-sm text-slate-400 transition-colors hover:text-white">
                      {t("recovery.backToLogin")}
                    </Link>
                  </div>
                ) : (
                  <form onSubmit={handleEmailRequest} className="mt-6 space-y-5">
                    <div className="space-y-2">
                      <Label htmlFor="recovery-email" className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                        {t("forgot.emailLabel")}
                      </Label>
                      <div className="relative">
                        <Mail className="absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <Input
                          id="recovery-email"
                          type="email"
                          autoComplete="email"
                          inputMode="email"
                          dir="ltr"
                          autoFocus
                          value={email}
                          onChange={(event) => { setEmail(event.target.value); setEmailError(null); }}
                          placeholder={t("forgot.emailPlaceholder")}
                          className="glass-input h-12 ps-10 text-white"
                          required
                        />
                      </div>
                      <p className="text-xs leading-relaxed text-slate-500">{t("forgot.emailHint")}</p>
                    </div>

                    {emailError && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{emailErrorText[emailError]}</p>}

                    <Button
                      type="submit"
                      disabled={emailLoading || cooldown > 0}
                      className="h-12 w-full rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] font-bold text-[#090A0B] shadow-lg shadow-[#D8F338]/40"
                    >
                      {emailLoading ? <><Loader2 className="me-2 h-4 w-4 animate-spin" />{t("forgot.sending")}</> : cooldown > 0 ? t("forgot.resendIn", { seconds: cooldown }) : t("forgot.sendLink")}
                      {!emailLoading && cooldown === 0 && <ArrowRight className={`ms-2 h-4 w-4 ${isArabic ? "rotate-180" : ""}`} />}
                    </Button>
                  </form>
                )}
              </>
            ) : (
              <>
                {recovery.step === "phone" && (
              <>
                <h1 className="text-2xl font-bold">{t("recovery.title")}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("recovery.phoneDescription")}</p>
                <form onSubmit={handleRequest} className="mt-6 space-y-5">
                  <div className="space-y-2">
                    <Label htmlFor="recovery-phone" className="text-xs font-semibold uppercase tracking-wider text-slate-300">{t("recovery.phoneLabel")}</Label>
                    <div className="relative">
                      <Phone className="absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input id="recovery-phone" type="tel" autoComplete="tel" dir="ltr" value={recovery.phone} onChange={(event) => { recovery.setPhone(event.target.value); recovery.setError(null); }} placeholder="+20 100 123 4567" className="glass-input h-12 ps-10 text-white" />
                    </div>
                    <p className="text-xs text-slate-500">{t("recovery.countryHint")}</p>
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-semibold uppercase tracking-wider text-slate-300">{t("recovery.channelLabel")}</p>
                    <div className="grid grid-cols-2 gap-3">
                      <button type="button" onClick={() => recovery.setChannel("whatsapp")} aria-pressed={recovery.channel === "whatsapp"} className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-all ${recovery.channel === "whatsapp" ? "border-green-400/40 bg-green-500/10 text-green-300 shadow-lg shadow-green-950/30" : "border-white/10 bg-white/5 text-slate-400 hover:bg-white/10"}`}>
                        <MessageCircle className="h-4 w-4" /> WhatsApp
                      </button>
                      <button type="button" onClick={() => recovery.setChannel("sms")} aria-pressed={recovery.channel === "sms"} className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border text-sm font-semibold transition-all ${recovery.channel === "sms" ? "border-[#D8F338]/40 bg-[#D8F338]/10 text-[#D8F338] shadow-lg shadow-[#D8F338]/30" : "border-white/10 bg-white/5 text-slate-400 hover:bg-white/10"}`}>
                        <Smartphone className="h-4 w-4" /> SMS
                      </button>
                    </div>
                  </div>
                  <CaptchaChallenge key={captchaKey} onToken={setCaptchaToken} />
                  {recovery.error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{errorText[recovery.error]}</p>}
                  <Button type="submit" disabled={recovery.loading || recovery.cooldownSeconds > 0 || (otpCaptchaConfigured && !captchaToken)} className="h-12 w-full rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] font-bold text-[#090A0B] shadow-lg shadow-[#D8F338]/40">
                    {recovery.loading ? <><span className="me-2 h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />{t("recovery.sending")}</> : recovery.cooldownSeconds > 0 ? t("recovery.retryCountdown", { seconds: recovery.cooldownSeconds }) : <>{t("recovery.sendCode")}<ArrowRight className={`ms-2 h-4 w-4 ${isArabic ? "rotate-180" : ""}`} /></>}
                  </Button>
                </form>
              </>
            )}

            {recovery.step === "otp" && (
              <>
                <h1 className="text-2xl font-bold">{t("recovery.verifyTitle")}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("recovery.verifyDescription")} <span dir="ltr" className="inline-block font-semibold text-white">{maskedPhone}</span></p>
                <div className="mt-4 flex items-center justify-between rounded-xl border border-white/10 bg-white/5 px-3 py-2.5">
                  <span className="flex items-center gap-2 text-xs text-slate-300">{recovery.channel === "whatsapp" ? <MessageCircle className="h-4 w-4 text-green-400" /> : <Smartphone className="h-4 w-4 text-[#D8F338]" />}{recovery.channel === "whatsapp" ? "WhatsApp" : "SMS"}</span>
                  <span className="text-[11px] text-slate-400">{t("recovery.codeSentSecurely")}</span>
                </div>
                <form onSubmit={handleVerify} className="mt-6 space-y-5">
                  <div className="flex justify-center gap-2 sm:gap-3" dir="ltr">
                    {otp.map((digit, index) => (
                      <input key={index} ref={(element) => { otpRefs.current[index] = element; }} value={digit} onChange={(event) => updateOtp(index, event.target.value)} onKeyDown={(event) => handleOtpKeyDown(index, event)} onPaste={handleOtpPaste} inputMode="numeric" autoComplete={index === 0 ? "one-time-code" : "off"} aria-label={t("recovery.digitLabel", { number: index + 1 })} className="h-12 w-10 rounded-xl border border-white/10 bg-white/5 text-center text-xl font-bold text-white outline-none transition focus:border-[#D8F338]/60 focus:ring-2 focus:ring-[#D8F338]/20 sm:h-14 sm:w-12" />
                    ))}
                  </div>
                  <CaptchaChallenge key={captchaKey} onToken={setCaptchaToken} />
                  {recovery.error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-center text-sm text-red-300">{errorText[recovery.error]}</p>}
                  <Button type="submit" disabled={recovery.loading || otp.join("").length !== otpLength} className="h-12 w-full rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] font-bold text-[#090A0B]">
                    {recovery.loading ? t("recovery.verifying") : t("recovery.verifyCode")}<ArrowRight className={`ms-2 h-4 w-4 ${isArabic ? "rotate-180" : ""}`} />
                  </Button>
                </form>
                <div className="mt-5 flex flex-col items-center gap-3 text-sm">
                  {recovery.remainingSeconds > 0 ? <p className="text-slate-400">{t("recovery.resendIn")} <span className="font-mono font-semibold text-[#D8F338]">00:{String(recovery.remainingSeconds).padStart(2, "0")}</span></p> : <button type="button" onClick={() => void resendCode()} disabled={recovery.loading || (otpCaptchaConfigured && !captchaToken)} className="font-semibold text-[#D8F338] hover:text-[#E2FF5A]">{t("recovery.resendCode")}</button>}
                  <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500">
                    <span>{t("recovery.switchChannel")}</span>
                    <button type="button" disabled={recovery.loading || recovery.remainingSeconds > 0 || (otpCaptchaConfigured && !captchaToken)} onClick={() => void changeChannel(recovery.channel === "sms" ? "whatsapp" : "sms")} className="font-semibold text-[#D8F338] disabled:cursor-not-allowed disabled:opacity-40">{recovery.channel === "whatsapp" ? "SMS" : "WhatsApp"}</button>
                  </div>
                </div>
                <button type="button" onClick={recovery.backToPhone} className="mt-5 inline-flex items-center gap-2 text-xs text-slate-400 hover:text-white"><ArrowLeft className={`h-3.5 w-3.5 ${isArabic ? "rotate-180" : ""}`} />{t("recovery.changePhone")}</button>
              </>
            )}

            {recovery.step === "password" && (
              <>
                <h1 className="text-2xl font-bold">{t("recovery.newPasswordTitle")}</h1>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{t("recovery.newPasswordDescription")}</p>
                <form onSubmit={handleReset} className="mt-6 space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="new-password" className="text-xs font-semibold uppercase tracking-wider text-slate-300">{t("recovery.newPassword")}</Label>
                    <div className="relative">
                      <LockKeyhole className="absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input id="new-password" type={showPassword ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => { setPassword(event.target.value); recovery.setError(null); }} className="glass-input h-12 ps-10 pe-12 text-white" />
                      <button type="button" onClick={() => setShowPassword((show) => !show)} aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")} className="absolute end-3.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                    </div>
                    <div className="flex gap-1.5" aria-label={t("recovery.passwordStrength")}>
                      {[1, 2, 3, 4].map((level) => <span key={level} className={`h-1 flex-1 rounded-full transition-colors ${strength >= level ? strength < 2 ? "bg-red-400" : strength < 3 ? "bg-orange-400" : "bg-green-400" : "bg-white/10"}`} />)}
                    </div>
                    <p className="text-xs text-slate-500">{t(strength < 2 ? "recovery.strengthWeak" : strength < 3 ? "recovery.strengthFair" : strength < 4 ? "recovery.strengthGood" : "recovery.strengthStrong")}</p>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="confirm-password" className="text-xs font-semibold uppercase tracking-wider text-slate-300">{t("recovery.confirmPassword")}</Label>
                    <div className="relative">
                      <LockKeyhole className="absolute start-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <Input id="confirm-password" type={showConfirmation ? "text" : "password"} autoComplete="new-password" value={confirmation} onChange={(event) => { setConfirmation(event.target.value); recovery.setError(null); }} className="glass-input h-12 ps-10 pe-12 text-white" />
                      <button type="button" onClick={() => setShowConfirmation((show) => !show)} aria-label={showConfirmation ? t("login.hidePassword") : t("login.showPassword")} className="absolute end-3.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white">{showConfirmation ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</button>
                    </div>
                  </div>
                  {recovery.error && <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{errorText[recovery.error]}</p>}
                  <Button type="submit" disabled={recovery.loading} className="h-12 w-full rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] font-bold text-[#090A0B]">
                    {recovery.loading ? t("recovery.saving") : t("recovery.savePassword")}<Check className="ms-2 h-4 w-4" />
                  </Button>
                </form>
              </>
            )}

            {recovery.step === "complete" && (
              <div className="py-5 text-center">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl border border-green-400/20 bg-green-500/10 text-green-300"><CheckCircle2 className="h-8 w-8" /></div>
                <h1 className="mt-5 text-2xl font-bold">{t("recovery.completeTitle")}</h1>
                <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-400">{t("recovery.completeDescription")}</p>
                <Button onClick={() => navigate("/login", { replace: true })} className="mt-7 h-12 w-full rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] font-bold text-[#090A0B]">{t("recovery.goToLogin")}<ArrowRight className={`ms-2 h-4 w-4 ${isArabic ? "rotate-180" : ""}`} /></Button>
              </div>
            )}
              </>
            )}
          </div>
          {recovery.step !== "complete" && <div className="border-t border-white/10 bg-white/[0.02] px-6 py-4 text-center sm:px-8"><Link to="/login" className="inline-flex items-center gap-2 text-sm text-slate-400 transition-colors hover:text-white"><ArrowLeft className={`h-4 w-4 ${isArabic ? "rotate-180" : ""}`} />{t("recovery.backToLogin")}</Link></div>}
        </section>
      </main>
    </div>
  );
}

export default ForgotPasswordPage;
