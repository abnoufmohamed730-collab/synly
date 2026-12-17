import { beforeEach, describe, expect, it, vi } from "vitest";

const { init, captureException } = vi.hoisted(() => ({
  init: vi.fn(),
  captureException: vi.fn(),
}));

vi.mock("@sentry/react", () => ({ init, captureException }));

type SentryModule = typeof import("../sentry");

const VALID_DSN = "https://public@example.ingest.sentry.io/1234567";

interface ScrubbedRequest {
  url: string;
  headers: Record<string, string>;
  cookies: string;
  data: Record<string, string>;
}

interface ScrubbedExtraUser {
  password: string;
  email: string;
  nested: { token: string };
}

interface ScrubbedEvent {
  message: string;
  request: ScrubbedRequest;
  extra: { count: number; user: ScrubbedExtraUser };
  breadcrumbs: { data: { note: string } }[];
  user: { id: string; email: string; username: string; ip_address: string };
}

async function loadSentry(dsn: string): Promise<SentryModule> {
  vi.resetModules();
  vi.stubEnv("VITE_SENTRY_DSN", dsn);
  return import("../sentry");
}

function getInitOptions(): Record<string, unknown> {
  expect(init).toHaveBeenCalledTimes(1);
  return init.mock.calls[0][0] as Record<string, unknown>;
}

describe("initSentry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    captureException.mockReturnValue("event-123");
  });

  it("is a no-op when VITE_SENTRY_DSN is unset or empty", async () => {
    const { initSentry, captureAppException } = await loadSentry("");

    expect(initSentry()).toBe(false);
    expect(init).not.toHaveBeenCalled();
    expect(captureAppException(new Error("boom"))).toBeUndefined();
    expect(captureException).not.toHaveBeenCalled();
  });

  it.each([
    ["not a url"],
    ["https://example.com/123"],
    ["http://public@example.ingest.sentry.io/123"],
    ["https://public@example.ingest.sentry.io/not-a-number"],
    ["https://public@example.ingest.sentry.io/"],
  ])("does not initialize with an invalid DSN (%s)", async (dsn) => {
    const { initSentry } = await loadSentry(dsn);

    expect(initSentry()).toBe(false);
    expect(init).not.toHaveBeenCalled();
  });

  it("initializes with a restrictive PII baseline when a valid DSN is present", async () => {
    vi.stubEnv("VITE_SENTRY_RELEASE", "release-123");
    const { initSentry } = await loadSentry(`  ${VALID_DSN}  `);

    expect(initSentry()).toBe(true);

    const options = getInitOptions();
    expect(options.dsn).toBe(VALID_DSN);
    expect(options.environment).toBe(import.meta.env.MODE);
    expect(options.release).toBe("release-123");
    expect(options.sendDefaultPii).toBe(false);
    expect(typeof options.beforeSend).toBe("function");
    expect(typeof options.beforeBreadcrumb).toBe("function");
  });

  it("scrubs PII from events, breadcrumbs, and extra context before sending", async () => {
    const { initSentry } = await loadSentry(VALID_DSN);
    initSentry();

    const beforeSend = getInitOptions().beforeSend as (event: unknown) => unknown;
    const scrubbed = beforeSend({
      message: "Checkout failed for a@b.com",
      request: {
        url: "https://app.example.com/checkout?email=a@b.com&token=secret-token-value",
        headers: {
          authorization: "Bearer super-secret",
          cookie: "session=abc123",
          "x-api-key": "key-123",
        },
        cookies: { session: "session-value" },
        data: { password: "hunter2", email: "a@b.com", phone: "+155****4567", note: "ok" },
      },
      extra: {
        count: 2,
        user: { password: "hunter2", email: "a@b.com", nested: { token: "nested-token" } },
      },
      breadcrumbs: [
        {
          message: "mail to a@b.com",
          data: { email: "a@b.com", phone: "+155****4567", note: "ok" },
        },
      ],
      user: { id: "u1", email: "a@b.com", username: "john_doe", ip_address: "203.0.113.9" },
      exception: { values: [{ type: "Error", value: "Boom a@b.com" }] },
    }) as ScrubbedEvent;

    const serialized = JSON.stringify(scrubbed);
    for (const secret of [
      "super-secret",
      "abc123",
      "key-123",
      "session-value",
      "hunter2",
      "secret-token-value",
      "nested-token",
      "+155****4567",
      "203.0.113.9",
      "a@b.com",
    ]) {
      expect(serialized).not.toContain(secret);
    }

    // Sensitive keys are redacted in place...
    expect(scrubbed.request.headers.authorization).toBe("[redacted]");
    expect(scrubbed.request.headers.cookie).toBe("[redacted]");
    expect(scrubbed.request.headers["x-api-key"]).toBe("[redacted]");
    expect(scrubbed.request.cookies).toBe("[redacted]");
    expect(scrubbed.request.data.password).toBe("[redacted]");
    expect(scrubbed.request.data.email).toBe("[redacted]");
    expect(scrubbed.extra.user.password).toBe("[redacted]");
    expect(scrubbed.extra.user.nested.token).toBe("[redacted]");
    expect(scrubbed.user.email).toBe("[redacted]");
    expect(scrubbed.user.username).toBe("john_doe");
    expect(scrubbed.user.ip_address).toBe("[redacted]");

    // ...while benign data and structure survive.
    expect(scrubbed.request.data.note).toBe("ok");
    expect(scrubbed.extra.count).toBe(2);
    expect(scrubbed.user.id).toBe("u1");
    expect(scrubbed.breadcrumbs[0].data.note).toBe("ok");
    expect(scrubbed.message).not.toContain("a@b.com");
  });

  it("scrubs breadcrumb messages and data without dropping the breadcrumb", async () => {
    const { initSentry } = await loadSentry(VALID_DSN);
    initSentry();

    const beforeBreadcrumb = getInitOptions().beforeBreadcrumb as (
      breadcrumb: unknown,
      hint?: unknown,
    ) => unknown;
    const scrubbed = beforeBreadcrumb(
      { message: "contact a@b.com", data: { phone: "+155****4567", note: "ok" } },
      {},
    ) as { message: string; data: Record<string, unknown> };

    expect(scrubbed.message).not.toContain("a@b.com");
    expect(scrubbed.data.phone).toBe("[redacted]");
    expect(scrubbed.data.note).toBe("ok");
  });

  it("drops the event if scrubbing fails, rather than sending unscrubbed data", async () => {
    const { initSentry } = await loadSentry(VALID_DSN);
    initSentry();

    const beforeSend = getInitOptions().beforeSend as (event: unknown) => unknown;
    const throwingEvent = {
      get extra() {
        throw new Error("unreadable event");
      },
    };

    expect(beforeSend(throwingEvent)).toBeNull();
  });
});

describe("captureAppException", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    captureException.mockReturnValue("event-123");
  });

  it("is a silent no-op when Sentry is not initialized", async () => {
    const { captureAppException } = await loadSentry("");

    expect(captureAppException(new Error("boom"), { route: "/checkout" })).toBeUndefined();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("captures with context when enabled", async () => {
    const { initSentry, captureAppException } = await loadSentry(VALID_DSN);
    initSentry();

    expect(captureAppException(new Error("boom"), { route: "/checkout" })).toBe("event-123");
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), { extra: { route: "/checkout" } });
  });

  it("never throws when the Sentry client fails", async () => {
    captureException.mockImplementation(() => {
      throw new Error("sentry unavailable");
    });
    const { initSentry, captureAppException } = await loadSentry(VALID_DSN);
    initSentry();

    expect(captureAppException(new Error("boom"))).toBeUndefined();
  });
});