const provider = import.meta.env.VITE_OTP_CAPTCHA_PROVIDER;

export const otpCaptchaConfigured = Boolean(
  import.meta.env.VITE_OTP_CAPTCHA_SITE_KEY &&
  provider !== undefined &&
  (provider === "turnstile" || provider === "hcaptcha" || provider === "recaptcha"),
);
