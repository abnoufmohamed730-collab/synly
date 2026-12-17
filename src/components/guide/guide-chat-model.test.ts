import { createElement, type RefObject } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { translations, type Lang } from "../../lib/translations";
import { GuideChatPanel } from "./SynlyGuideChat";
import {
  buildGuideReply,
  createInitialGuideState,
  createWelcomeMessage,
  detectGuideIntent,
  guideReducer,
  normalizeGuideText,
  renderGuideMessageText,
  resolveGuideReply,
  GUIDE_SERVICE_IDS,
  type GuidePaths,
  type Translate,
} from "./guide-chat-model";

const userPaths: GuidePaths = {
  requests: "/user/requests",
  catalog: "/user/catalog",
  map: "/user",
  support: "/support",
};

const vendorPaths: GuidePaths = {
  requests: "/dashboard/requests",
  catalog: "/dashboard/catalog",
  map: "/dashboard",
  support: "/support",
};

function makeTranslate(lang: Lang): Translate {
  return (key, params) => {
    let value = translations[lang][key] ?? translations.en[key] ?? key;
    if (params) {
      for (const [name, replacement] of Object.entries(params)) {
        value = value.split(`{${name}}`).join(String(replacement));
      }
    }
    return value;
  };
}

const en = makeTranslate("en");
const ar = makeTranslate("ar");

describe("guide intent detection", () => {
  it("detects English guided flows", () => {
    expect(detectGuideIntent("How do I request a service?")).toEqual({ intent: "request", serviceId: null });
    expect(detectGuideIntent("How do I track my request?")).toEqual({ intent: "tracking", serviceId: null });
    expect(detectGuideIntent("How does PIN verification work?")).toEqual({ intent: "pin", serviceId: null });
    expect(detectGuideIntent("How do I use the map/navigation?")).toEqual({ intent: "navigation", serviceId: null });
    expect(detectGuideIntent("What services do you offer?")).toEqual({ intent: "services", serviceId: null });
    expect(detectGuideIntent("open my requests")).toEqual({ intent: "navigation", serviceId: null });
    expect(detectGuideIntent("where is my request?")).toEqual({ intent: "tracking", serviceId: null });
    expect(detectGuideIntent("hello there")).toEqual({ intent: "fallback", serviceId: null });
  });

  it("detects Arabic guided flows", () => {
    expect(detectGuideIntent("كيف أطلب خدمة؟")).toEqual({ intent: "request", serviceId: null });
    expect(detectGuideIntent("كيف أتابع طلبي؟")).toEqual({ intent: "tracking", serviceId: null });
    expect(detectGuideIntent("كيف يعمل رمز التحقق؟")).toEqual({ intent: "pin", serviceId: null });
    expect(detectGuideIntent("كيف أستخدم الخريطة؟")).toEqual({ intent: "navigation", serviceId: null });
    expect(detectGuideIntent("ما الخدمات التي تقدمها؟")).toEqual({ intent: "services", serviceId: null });
  });

  it("detects every service in English", () => {
    const queries: Record<string, string> = {
      roadside: "roadside assistance",
      towing: "I need a tow",
      battery: "battery help",
      tire: "tire change",
      fuel: "fuel delivery",
      lockout: "car lockout",
      mechanical: "mechanical repair",
      spareParts: "spare parts",
      diagnostics: "diagnostic scan",
    };

    for (const id of GUIDE_SERVICE_IDS) {
      expect(detectGuideIntent(queries[id]).serviceId).toBe(id);
    }
  });

  it("detects every service in Arabic", () => {
    const queries: Record<string, string> = {
      roadside: "عطل سيارتي",
      towing: "أحتاج سحب",
      battery: "بطارية السيارة",
      tire: "تغيير إطارة",
      fuel: "أحتاج وقود",
      lockout: "مفتاحي ضائع",
      mechanical: "أحتاج إصلاح",
      spareParts: "قطع غيار",
      diagnostics: "تشخيص",
    };

    for (const id of GUIDE_SERVICE_IDS) {
      expect(detectGuideIntent(queries[id]).serviceId).toBe(id);
    }
  });

  it("normalizes Arabic spelling variants", () => {
    expect(normalizeGuideText("  أطلب   خدمة  ")).toBe("اطلب خدمه");
    expect(normalizeGuideText("آخر")).toBe("اخر");
    expect(normalizeGuideText("إطارة")).toContain("اطاره");
  });
});

describe("guide replies", () => {
  it("builds request/tracking/PIN/navigation replies with actions", () => {
    expect(buildGuideReply("request", null, en, userPaths)).toMatchObject({
      textKey: "guide.requestHow",
      actions: [
        { id: "requests", labelKey: "guide.actionRequests", path: "/user/requests" },
        { id: "catalog", labelKey: "guide.actionCatalog", path: "/user/catalog" },
      ],
    });
    expect(buildGuideReply("tracking", null, en, userPaths).actions?.[0].path).toBe("/user/requests");
    expect(buildGuideReply("pin", null, en, userPaths).actions?.[0].path).toBe("/user/requests");
    expect(buildGuideReply("navigation", null, en, userPaths).actions?.map((item) => item.path)).toEqual([
      "/user",
      "/user/catalog",
    ]);
  });

  it("builds vendor paths for vendor replies", () => {
    const reply = buildGuideReply("request", null, en, vendorPaths);
    expect(reply.actions?.map((item) => item.path)).toEqual(["/dashboard/requests", "/dashboard/catalog"]);
  });

  it("builds localized service replies with params and service chips", () => {
    const reply = buildGuideReply("service", "battery", ar, userPaths);
    expect(reply.textKey).toBe("guide.serviceHelp");
    expect(reply.params?.service).toBe("مساعدة البطارية");
    expect(reply.params?.help).toContain("بطارية");
    expect(reply.actions?.map((item) => item.path)).toEqual(["/user/requests", "/user/catalog"]);
    expect(reply.quickReplies).toHaveLength(9);
  });

  it("falls back to services when a service intent has no service id", () => {
    expect(buildGuideReply("service", null, en, userPaths).textKey).toBe("guide.services");
  });

  it("returns a support action and flow chips for fallback", () => {
    const reply = buildGuideReply("fallback", null, en, userPaths);
    expect(reply.textKey).toBe("guide.fallback");
    expect(reply.actions?.[0].path).toBe("/support");
    expect(reply.quickReplies).toHaveLength(5);
  });

  it("resolves natural queries in both languages", () => {
    expect(resolveGuideReply("track my request", en, userPaths).textKey).toBe("guide.trackHow");
    expect(resolveGuideReply("PIN", en, userPaths).textKey).toBe("guide.pinHow");
    expect(resolveGuideReply("كيف أتابع طلبي؟", ar, userPaths).textKey).toBe("guide.trackHow");

    const tow = resolveGuideReply("أريد سحب", ar, userPaths);
    expect(tow.textKey).toBe("guide.serviceHelp");
    expect(tow.params?.service).toBe("السحب");
  });

  it("creates a welcome message with flow chips and an open-requests action", () => {
    const welcome = createWelcomeMessage(userPaths);
    expect(welcome.textKey).toBe("guide.intro");
    expect(welcome.quickReplies).toHaveLength(6);
    expect(welcome.quickReplies?.some((quick) => quick.path === "/user/requests")).toBe(true);
  });
});

describe("guide chat state", () => {
  it("opens, closes, and resets without losing the welcome structure", () => {
    const initial = createInitialGuideState(userPaths);
    expect(initial.open).toBe(false);
    expect(initial.messages).toHaveLength(1);

    const opened = guideReducer(initial, { type: "open" });
    expect(opened.open).toBe(true);

    const closed = guideReducer(opened, { type: "close" });
    expect(closed.open).toBe(false);

    const reply = resolveGuideReply("track my request", en, userPaths);
    const sent = guideReducer(opened, { type: "send", text: "track my request", reply });
    expect(sent.messages).toHaveLength(3);
    expect(sent.messages[1].role).toBe("user");
    expect(sent.messages[1].text).toBe("track my request");
    expect(sent.messages[2]).toMatchObject({ role: "assistant", textKey: "guide.trackHow" });

    const reset = guideReducer(sent, { type: "reset", paths: userPaths });
    expect(reset.open).toBe(true);
    expect(reset.messages).toHaveLength(1);
    expect(reset.messages[0].id).toBe("welcome");
  });

  it("ignores empty sends and appends quick replies with localized labels", () => {
    const opened = guideReducer(createInitialGuideState(userPaths), { type: "open" });
    const empty = guideReducer(opened, { type: "send", text: "   ", reply: resolveGuideReply("hi", en, userPaths) });
    expect(empty).toBe(opened);

    const reply = resolveGuideReply("track my request", en, userPaths);
    const quick = guideReducer(opened, {
      type: "quick",
      label: "How do I track my request?",
      reply,
    });
    expect(quick.messages).toHaveLength(3);
    expect(quick.messages[1].text).toBe("How do I track my request?");
    expect(quick.messages[2].textKey).toBe("guide.trackHow");
  });
});

describe("guide message rendering", () => {
  it("renders assistant messages in EN and AR from typed keys/params", () => {
    const welcome = createWelcomeMessage(userPaths);
    expect(renderGuideMessageText(welcome, en)).toContain("What do you need help with");
    expect(renderGuideMessageText(welcome, ar)).toContain("ما الذي تحتاج مساعدته");

    const enReply = buildGuideReply("service", "battery", en, userPaths);
    const arReply = buildGuideReply("service", "battery", ar, userPaths);
    const enMessage = {
      id: "service-message-en",
      role: "assistant" as const,
      textKey: enReply.textKey,
      params: enReply.params,
    };
    const arMessage = {
      id: "service-message-ar",
      role: "assistant" as const,
      textKey: arReply.textKey,
      params: arReply.params,
    };
    expect(renderGuideMessageText(enMessage, en)).toContain("Battery Help");
    expect(renderGuideMessageText(arMessage, ar)).toContain("مساعدة البطارية");
  });

  it("renders the panel in EN and AR with the correct direction", () => {
    const refs = {
      inputRef: { current: null } as RefObject<HTMLInputElement | null>,
      panelRef: { current: null } as RefObject<HTMLDivElement | null>,
    };

    const renderPanel = (lang: Lang, translate: Translate) =>
      renderToStaticMarkup(
        createElement(GuideChatPanel, {
          lang,
          t: translate,
          state: createInitialGuideState(userPaths),
          draft: "",
          inputRef: refs.inputRef,
          panelRef: refs.panelRef,
          onDraftChange: () => undefined,
          onSubmit: () => undefined,
          onQuick: () => undefined,
          onAction: () => undefined,
          onReset: () => undefined,
          onClose: () => undefined,
        }),
      );

    const enHtml = renderPanel("en", en);
    expect(enHtml).toContain("Synly Guide");
    expect(enHtml).toContain("What do you need help with");
    expect(enHtml).toContain("How do I request a service?");
    expect(enHtml).toContain('role="dialog"');

    const arHtml = renderPanel("ar", ar);
    expect(arHtml).toContain("دليل Synly");
    expect(arHtml).toContain("ما الذي تحتاج مساعدته");
    expect(arHtml).toContain("كيف أطلب خدمة");
    expect(arHtml).toContain('dir="rtl"');
  });
});