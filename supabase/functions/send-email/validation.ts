/**
 * Pure validation/normalisation for the send-email Edge Function.
 *
 * No Deno or network APIs are imported here so the rules can be unit-tested
 * with Vitest. The Edge Function owns auth, secrets, and the Resend call.
 */

export type EmailLocale = "en" | "ar";

export interface EmailTemplateVariables {
  [key: string]: string | number;
}

export interface NormalizedEmail {
  to: string;
  subject: string;
  text?: string;
  html?: string;
  template?: { id: string; variables?: EmailTemplateVariables };
  locale?: EmailLocale;
}

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export type EmailValidationResult = Result<NormalizedEmail>;

const MAX_TO_LENGTH = 254;
const MAX_SUBJECT_LENGTH = 200;
const MAX_TEXT_LENGTH = 100_000;
const MAX_HTML_LENGTH = 250_000;
const MAX_TEMPLATE_ID_LENGTH = 200;
const MAX_VARIABLES = 50;
const MAX_VARIABLE_VALUE_LENGTH = 2_000;

// Single recipient only: no commas/semicolons, so a value like
// "a@b.com,c@d.com" cannot slip through as a multi-recipient payload.
const EMAIL_PATTERN = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/;
const TEMPLATE_ID_PATTERN = /^[A-Za-z0-9_-]{1,200}$/;
const VARIABLE_KEY_PATTERN = /^[A-Za-z0-9_]{1,50}$/;
const UNSAFE_VARIABLE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function hasControlChars(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

function fail(error: string): Result<never> {
  return { ok: false, error };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalString(value: unknown, field: string): Result<string | undefined> {
  if (value === undefined) return { ok: true, value: undefined };
  if (typeof value !== "string") return fail(`${field} must be a string.`);
  return { ok: true, value };
}

function normalizeTemplate(value: unknown): Result<NormalizedEmail["template"]> {
  if (value === undefined) return { ok: true, value: undefined };

  if (typeof value === "string") {
    const id = value.trim();
    if (!TEMPLATE_ID_PATTERN.test(id)) {
      return fail(`template.id must be 1-${MAX_TEMPLATE_ID_LENGTH} characters using letters, numbers, hyphens, or underscores.`);
    }
    return { ok: true, value: { id } };
  }

  if (!isPlainObject(value)) return fail("template must be a template id string or an object with an id.");

  const id = typeof value.id === "string" ? value.id.trim() : "";
  if (!TEMPLATE_ID_PATTERN.test(id)) {
    return fail(`template.id must be 1-${MAX_TEMPLATE_ID_LENGTH} characters using letters, numbers, hyphens, or underscores.`);
  }

  let variables: EmailTemplateVariables | undefined;
  if (value.variables !== undefined) {
    if (!isPlainObject(value.variables)) return fail("template.variables must be an object.");
    const entries = Object.entries(value.variables);
    if (entries.length > MAX_VARIABLES) return fail(`template.variables may contain at most ${MAX_VARIABLES} entries.`);

    const normalized: EmailTemplateVariables = {};
    for (const [key, raw] of entries) {
      if (UNSAFE_VARIABLE_KEYS.has(key)) return fail("template.variables contains an invalid key.");
      if (!VARIABLE_KEY_PATTERN.test(key)) return fail("template.variables keys must be 1-50 letters, numbers, or underscores.");
      if (typeof raw === "number") {
        if (!Number.isFinite(raw)) return fail("template.variables numeric values must be finite.");
        normalized[key] = raw;
      } else if (typeof raw === "string") {
        if (raw.length > MAX_VARIABLE_VALUE_LENGTH) {
          return fail(`template.variables values may be at most ${MAX_VARIABLE_VALUE_LENGTH} characters.`);
        }
        normalized[key] = raw;
      } else {
        return fail("template.variables values must be strings or numbers.");
      }
    }
    variables = normalized;
  }

  return { ok: true, value: { id, variables } };
}

export function isValidEmailAddress(value: string): boolean {
  const candidate = value.trim();
  return candidate.length <= MAX_TO_LENGTH && EMAIL_PATTERN.test(candidate);
}

/**
 * Validates an inbound send-email payload and returns a safe, normalized shape
 * ready for the Resend request. Unknown fields are ignored (never forwarded).
 */
export function validateEmailPayload(input: unknown): EmailValidationResult {
  if (!isPlainObject(input)) return fail("Request body must be a JSON object.");

  if (typeof input.to !== "string" || !isValidEmailAddress(input.to)) {
    return fail("A valid recipient email address is required.");
  }
  const to = input.to.trim();

  if (typeof input.subject !== "string") return fail("A non-empty subject of at most 200 characters is required.");
  const subject = input.subject.trim();
  if (
    !subject ||
    subject.length > MAX_SUBJECT_LENGTH ||
    hasControlChars(subject)
  ) {
    return fail("A non-empty subject of at most 200 characters is required.");
  }

  const templateResult = normalizeTemplate(input.template);
  if (!templateResult.ok) return templateResult;

  const textResult = optionalString(input.text, "text");
  if (!textResult.ok) return textResult;
  const htmlResult = optionalString(input.html, "html");
  if (!htmlResult.ok) return htmlResult;

  const text = textResult.value;
  const html = htmlResult.value;

  if (text !== undefined && text.length > MAX_TEXT_LENGTH) {
    return fail(`text may be at most ${MAX_TEXT_LENGTH} characters.`);
  }
  if (html !== undefined && html.length > MAX_HTML_LENGTH) {
    return fail(`html may be at most ${MAX_HTML_LENGTH} characters.`);
  }

  if (templateResult.value) {
    const hasContent = (text !== undefined && text.trim().length > 0) || (html !== undefined && html.trim().length > 0);
    if (hasContent) return fail("Provide either a template or text/html content, not both.");
  } else if ((text === undefined || text.trim().length === 0) && (html === undefined || html.trim().length === 0)) {
    return fail("Provide either a template or non-empty text/html content.");
  }

  let locale: EmailLocale | undefined;
  if (input.locale !== undefined) {
    if (input.locale !== "en" && input.locale !== "ar") return fail("locale must be 'en' or 'ar'.");
    locale = input.locale;
  }

  return {
    ok: true,
    value: {
      to,
      subject,
      // With a template, Resend rejects any text/html alongside it, so drop
      // empty placeholders instead of forwarding keys the API disallows.
      text: templateResult.value ? undefined : text,
      html: templateResult.value ? undefined : html,
      template: templateResult.value,
      locale,
    },
  };
}