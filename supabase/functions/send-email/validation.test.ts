import { describe, expect, it } from "vitest";
import { validateEmailPayload } from "./validation.ts";

const BASE = {
  to: "customer@example.com",
  subject: "Your order is confirmed",
  text: "Thanks for your order.",
};

function expectInvalid(payload: unknown, expectedFragment?: string): void {
  const result = validateEmailPayload(payload);
  expect(result.ok).toBe(false);
  if (result.ok) return;
  if (expectedFragment) expect(result.error).toContain(expectedFragment);
}

describe("validateEmailPayload", () => {
  it("accepts a text-only payload and trims recipient/subject", () => {
    const result = validateEmailPayload({
      to: "  customer@example.com  ",
      subject: "  Hello there  ",
      text: " Body ",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.to).toBe("customer@example.com");
    expect(result.value.subject).toBe("Hello there");
    expect(result.value.text).toBe(" Body ");
  });

  it("accepts html-only and both text/html", () => {
    const htmlOnly = validateEmailPayload({ to: "a@b.com", subject: "Hi", html: "<p>Hi</p>" });
    expect(htmlOnly.ok).toBe(true);
    if (!htmlOnly.ok) throw new Error(htmlOnly.error);
    expect(htmlOnly.value.html).toBe("<p>Hi</p>");
    expect(htmlOnly.value.text).toBeUndefined();

    const both = validateEmailPayload({ to: "a@b.com", subject: "Hi", text: "Hi", html: "<p>Hi</p>" });
    expect(both.ok).toBe(true);
    if (!both.ok) throw new Error(both.error);
    expect(both.value.text).toBe("Hi");
    expect(both.value.html).toBe("<p>Hi</p>");
  });

  it("accepts a template id string and drops empty text/html placeholders", () => {
    const result = validateEmailPayload({
      to: "a@b.com",
      subject: "Welcome",
      template: "welcome_email",
      text: "",
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.template).toEqual({ id: "welcome_email" });
    expect(result.value.text).toBeUndefined();
    expect(result.value.html).toBeUndefined();
  });

  it("accepts a template object with string/number variables", () => {
    const result = validateEmailPayload({
      to: "a@b.com",
      subject: "Welcome",
      template: {
        id: "welcome_email",
        variables: { NAME: "Ada", COUNT: 2 },
      },
    });

    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect(result.value.template).toEqual({
      id: "welcome_email",
      variables: { NAME: "Ada", COUNT: 2 },
    });
  });

  it("rejects a template combined with non-empty content", () => {
    expectInvalid({ ...BASE, template: "welcome_email", text: "Body" }, "not both");
    expectInvalid({ ...BASE, template: "welcome_email", html: "<p>Body</p>" }, "not both");
  });

  it("rejects a payload with neither template nor content", () => {
    expectInvalid({ to: "a@b.com", subject: "Hi" }, "template or non-empty");
    expectInvalid({ to: "a@b.com", subject: "Hi", text: "   " }, "template or non-empty");
  });

  it("rejects invalid recipients", () => {
    expectInvalid({ ...BASE, to: "" }, "recipient");
    expectInvalid({ ...BASE, to: "   " }, "recipient");
    expectInvalid({ ...BASE, to: "not-an-email" }, "recipient");
    expectInvalid({ ...BASE, to: "a@b" }, "recipient");
    expectInvalid({ ...BASE, to: "a@b.com,c@d.com" }, "recipient");
    expectInvalid({ ...BASE, to: "a@b.com;d@e.com" }, "recipient");
    expectInvalid({ ...BASE, to: `${"a".repeat(250)}@example.com` }, "recipient");
    expectInvalid({ ...BASE, to: 42 }, "recipient");
  });

  it("accepts valid plus-address and subdomain addresses", () => {
    const result = validateEmailPayload({
      to: " user+tag@mail.example.co.uk ",
      subject: "Hi",
      text: "Body",
    });
    expect(result.ok).toBe(true);
  });

  it("rejects invalid subjects", () => {
    expectInvalid({ ...BASE, subject: "" }, "subject");
    expectInvalid({ ...BASE, subject: "   " }, "subject");
    expectInvalid({ ...BASE, subject: 42 }, "subject");
    expectInvalid({ ...BASE, subject: "a".repeat(201) }, "subject");
    expectInvalid({ ...BASE, subject: "Line\nBreak" }, "subject");
    expectInvalid({ ...BASE, subject: "Null\u0000Byte" }, "subject");
  });

  it("rejects invalid locales and accepts en/ar", () => {
    expectInvalid({ ...BASE, locale: "fr" }, "locale");
    expectInvalid({ ...BASE, locale: "EN" }, "locale");

    for (const locale of ["en", "ar"] as const) {
      const result = validateEmailPayload({ ...BASE, locale });
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error(result.error);
      expect(result.value.locale).toBe(locale);
    }
  });

  it("rejects malformed templates", () => {
    expectInvalid({ ...BASE, template: 42 }, "template");
    expectInvalid({ ...BASE, template: "" }, "template.id");
    expectInvalid({ ...BASE, template: "x".repeat(201) }, "template.id");
    expectInvalid({ ...BASE, template: { id: "" } }, "template.id");
    expectInvalid({ ...BASE, template: { id: "ok", variables: "nope" } }, "variables");
    expectInvalid({ ...BASE, template: { id: "ok", variables: [] } }, "variables");
  });

  it("rejects unsafe or oversized template variables", () => {
    expectInvalid(
      { ...BASE, template: { id: "ok", variables: JSON.parse('{"__proto__":"x"}') } },
      "invalid key",
    );
    expectInvalid({ ...BASE, template: { id: "ok", variables: { "bad key": "v" } } }, "keys must be");
    expectInvalid({ ...BASE, template: { id: "ok", variables: { OK: true } } }, "strings or numbers");
    expectInvalid({ ...BASE, template: { id: "ok", variables: { OK: Number.NaN } } }, "finite");
    expectInvalid({ ...BASE, template: { id: "ok", variables: { OK: Number.POSITIVE_INFINITY } } }, "finite");
    expectInvalid(
      { ...BASE, template: { id: "ok", variables: { LONG: "x".repeat(2_001) } } },
      "2000",
    );

    const tooMany = Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`K${i}`, i]));
    expectInvalid({ ...BASE, template: { id: "ok", variables: tooMany } }, "50");
  });

  it("enforces text/html length limits", () => {
    expectInvalid({ ...BASE, text: "x".repeat(100_001) }, "text may be");
    expectInvalid({ ...BASE, html: "x".repeat(250_001) }, "html may be");
  });

  it("ignores unknown fields instead of forwarding them", () => {
    const result = validateEmailPayload({ ...BASE, cc: "attacker@example.com", bcc: "boom@example.com", replyTo: "x@y.com" });
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error);
    expect("cc" in result.value).toBe(false);
    expect("bcc" in result.value).toBe(false);
    expect("replyTo" in result.value).toBe(false);
  });

  it("rejects non-object bodies without echoing input in errors", () => {
    for (const payload of [null, undefined, [], "a string", 42, true]) {
      const result = validateEmailPayload(payload);
      expect(result.ok).toBe(false);
      if (result.ok) throw new Error("expected rejection");
      expect(result.error).toContain("JSON object");
    }

    const badEmail = "not-an-email";
    const result = validateEmailPayload({ ...BASE, to: badEmail });
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected rejection");
    expect(result.error).not.toContain(badEmail);
  });
});