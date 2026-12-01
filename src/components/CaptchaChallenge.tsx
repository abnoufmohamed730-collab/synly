import { useEffect, useRef } from "react";

type CaptchaProvider = "turnstile" | "hcaptcha" | "recaptcha";
type CaptchaApi = {
  render: (target: HTMLElement, options: Record<string, unknown>) => string | number;
  reset?: (widgetId?: string | number) => void;
};
type CaptchaWindow = Window & {
  turnstile?: CaptchaApi;
  hcaptcha?: CaptchaApi;
  grecaptcha?: CaptchaApi;
};

const provider = import.meta.env.VITE_OTP_CAPTCHA_PROVIDER;
const siteKey = import.meta.env.VITE_OTP_CAPTCHA_SITE_KEY;
export const otpCaptchaConfigured = Boolean(siteKey && (provider === "turnstile" || provider === "hcaptcha" || provider === "recaptcha"));
const scriptSources: Record<CaptchaProvider, string> = {
  turnstile: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
  hcaptcha: "https://js.hcaptcha.com/1/api.js?render=explicit",
  recaptcha: "https://www.google.com/recaptcha/api.js?render=explicit",
};

function getCaptchaApi(source: CaptchaProvider): CaptchaApi | undefined {
  const globals = window as CaptchaWindow;
  return source === "turnstile" ? globals.turnstile : source === "hcaptcha" ? globals.hcaptcha : globals.grecaptcha;
}

export function CaptchaChallenge({ onToken }: { onToken: (token: string) => void }) {
  const container = useRef<HTMLDivElement>(null);
  const validProvider = provider === "turnstile" || provider === "hcaptcha" || provider === "recaptcha";

  useEffect(() => {
    if (!validProvider || !siteKey || !container.current) return;
    const source = provider as CaptchaProvider;
    const scriptId = `otp-captcha-${source}`;
    let widgetId: string | number | undefined;
    let active = true;
    const script = document.getElementById(scriptId) as HTMLScriptElement | null ?? document.createElement("script");

    const render = () => {
      const api = getCaptchaApi(source);
      if (!active || !api || !container.current) return;
      widgetId = api.render(container.current, {
        sitekey: siteKey,
        callback: (token: string) => onToken(token),
        "expired-callback": () => onToken(""),
        "error-callback": () => onToken(""),
      });
    };

    if (!script.id) {
      script.id = scriptId;
      script.src = scriptSources[source];
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", render, { once: true });
    if (getCaptchaApi(source)) render();

    return () => {
      active = false;
      script.removeEventListener("load", render);
      getCaptchaApi(source)?.reset?.(widgetId);
    };
  }, [validProvider, onToken]);

  if (!validProvider || !siteKey) return null;
  return <div ref={container} className="flex min-h-16 justify-center" aria-label="Security verification" />;
}
