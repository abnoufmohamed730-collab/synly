export type Translate = (key: string, params?: Record<string, string | number>) => string;

export type GuideIntent =
  | "request"
  | "tracking"
  | "pin"
  | "navigation"
  | "services"
  | "service"
  | "fallback";

export type GuideServiceId =
  | "roadside"
  | "towing"
  | "battery"
  | "tire"
  | "fuel"
  | "lockout"
  | "mechanical"
  | "spareParts"
  | "diagnostics";

export interface GuidePaths {
  requests: string;
  catalog: string;
  map: string;
  support: string;
}

export interface GuideAction {
  id: string;
  labelKey: string;
  path: string;
}

export interface GuideQuickReply {
  id: string;
  labelKey: string;
  intent?: GuideIntent;
  serviceId?: GuideServiceId;
  path?: string;
}

export interface GuideReply {
  textKey: string;
  params?: Record<string, string | number>;
  actions?: GuideAction[];
  quickReplies?: readonly GuideQuickReply[];
}

export interface GuideMessage {
  id: string;
  role: "user" | "assistant";
  text?: string;
  textKey?: string;
  params?: Record<string, string | number>;
  actions?: GuideAction[];
  quickReplies?: readonly GuideQuickReply[];
}

export interface GuideChatState {
  open: boolean;
  messages: GuideMessage[];
}

export type GuideChatAction =
  | { type: "open" }
  | { type: "close" }
  | { type: "reset"; paths: GuidePaths }
  | { type: "send"; text: string; reply: GuideReply }
  | { type: "quick"; label: string; reply: GuideReply };

export const GUIDE_SERVICE_IDS: readonly GuideServiceId[] = [
  "roadside",
  "towing",
  "battery",
  "tire",
  "fuel",
  "lockout",
  "mechanical",
  "spareParts",
  "diagnostics",
];

const action = (id: string, labelKey: string, path: string): GuideAction => ({ id, labelKey, path });

const requestsAction = (paths: GuidePaths): GuideAction => action("requests", "guide.actionRequests", paths.requests);
const catalogAction = (paths: GuidePaths): GuideAction => action("catalog", "guide.actionCatalog", paths.catalog);
const mapAction = (paths: GuidePaths): GuideAction => action("map", "guide.actionMap", paths.map);
const supportAction = (paths: GuidePaths): GuideAction => action("support", "guide.actionSupport", paths.support);

export const FLOW_QUICK_REPLIES: readonly GuideQuickReply[] = [
  { id: "quick-request", labelKey: "guide.quick.request", intent: "request" },
  { id: "quick-track", labelKey: "guide.quick.track", intent: "tracking" },
  { id: "quick-pin", labelKey: "guide.quick.pin", intent: "pin" },
  { id: "quick-services", labelKey: "guide.quick.services", intent: "services" },
  { id: "quick-nav", labelKey: "guide.quick.nav", intent: "navigation" },
];

export const SERVICE_QUICK_REPLIES: readonly GuideQuickReply[] = GUIDE_SERVICE_IDS.map((id) => ({
  id: `service-${id}`,
  labelKey: `guide.service.${id}.name`,
  intent: "service",
  serviceId: id,
}));

export function createWelcomeMessage(paths: GuidePaths): GuideMessage {
  return {
    id: "welcome",
    role: "assistant",
    textKey: "guide.intro",
    quickReplies: [
      ...FLOW_QUICK_REPLIES,
      { id: "open-requests", labelKey: "guide.actionRequests", path: paths.requests },
    ],
  };
}

export function createInitialGuideState(paths: GuidePaths): GuideChatState {
  return { open: false, messages: [createWelcomeMessage(paths)] };
}

let messageSequence = 0;

const nextMessageId = (): string => {
  messageSequence += 1;
  return `guide-message-${messageSequence}`;
};

const userMessage = (text: string): GuideMessage => ({ id: nextMessageId(), role: "user", text });

const assistantMessage = (reply: GuideReply): GuideMessage => ({
  id: nextMessageId(),
  role: "assistant",
  textKey: reply.textKey,
  params: reply.params,
  actions: reply.actions,
  quickReplies: reply.quickReplies,
});

export function guideReducer(state: GuideChatState, action: GuideChatAction): GuideChatState {
  switch (action.type) {
    case "open":
      return { ...state, open: true };
    case "close":
      return { ...state, open: false };
    case "reset":
      return { ...state, open: state.open, messages: [createWelcomeMessage(action.paths)] };
    case "send": {
      const text = action.text.trim();
      if (!text) return state;
      return { ...state, messages: [...state.messages, userMessage(text), assistantMessage(action.reply)] };
    }
    case "quick": {
      const label = action.label.trim();
      if (!label) return state;
      return { ...state, messages: [...state.messages, userMessage(label), assistantMessage(action.reply)] };
    }
    default:
      return state;
  }
}

export function renderGuideMessageText(message: GuideMessage, translate: Translate): string {
  if (message.role === "user") return message.text ?? "";
  return translate(message.textKey ?? "", message.params);
}

const SERVICE_KEYWORDS: Record<GuideServiceId, readonly string[]> = {
  roadside: ["roadside", "flatbed", "breakdown", "disabled vehicle", "عطل", "عطل سيارة", "طريق", "هاتش"],
  towing: ["tow", "towing", "transport", "سحب"],
  battery: ["battery", "jump start", "jump-start", "بطارية"],
  tire: ["tire", "tyre", "tire change", "flat tire", "إطارة", "تنقيط", "إطارات"],
  fuel: ["fuel", "gasoline", "petrol", "diesel", "وقود", "بنزين", "ديزل"],
  lockout: ["lockout", "locked out", "مفاتيح", "مفتاح", "قفل", "فقدان المفتاح"],
  mechanical: ["mechanical", "repair", "mechanic", "warning light", "إصلاح", "ميكانيك", "مؤشر"],
  spareParts: ["spare parts", "spare part", "parts", "قطع غيار", "قطعة"],
  diagnostics: ["diagnostic", "diagnostics", "obd", "scan", "تشخيص", "فحص"],
};

const INTENT_KEYWORDS: Record<Exclude<GuideIntent, "service" | "fallback">, readonly string[]> = {
  pin: ["pin", "verification code", "verify", "verification", "رمز", "تحقق", "تأكيد", "كود", "اكتمال", "تسليم"],
  tracking: [
    "track",
    "tracking",
    "live status",
    "live location",
    "where is",
    "eta",
    "تتبع",
    "تابع",
    "موقع",
    "وصول",
    "حالة",
    "طلبي",
  ],
  navigation: [
    "map",
    "navigation",
    "navigate",
    "location",
    "locate",
    "open my requests",
    "افتح طلباتي",
    "خريطة",
    "ملاح",
    "تنقل",
    "موقعي",
    "تحديد الموقع",
    "وضعي",
  ],
  request: [
    "request",
    "requests",
    "place",
    "book",
    "order",
    "طلب",
    "طلبات",
    "أطلب",
    "اطلب",
    "طلب خدمة",
    "ارسل",
    "أرسل",
    "كيف",
  ],
  services: ["services", "service list", "what do you offer", "أنواع", "خدمات", "ماذا تقدم", "الخدمات"],
};

const hasAny = (text: string, keywords: readonly string[]): boolean =>
  keywords.some((keyword) => text.includes(normalizeGuideText(keyword)));

/**
 * Normalize English/Arabic text for deterministic matching. Arabic diacritics,
 * tatweel, alef variants, alef maqsura, and ta marbuta are folded so common
 * spelling variants still match.
 */
export function normalizeGuideText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0670]/g, "")
    .replace(/\u0640/g, "")
    .replace(/[\u0623\u0625\u0622\u0671]/g, "ا")
    .replace(/\u0649/g, "ي")
    .replace(/\u0629/g, "ه")
    .replace(/\s+/g, " ")
    .trim();
}

export interface GuideIntentMatch {
  intent: GuideIntent;
  serviceId: GuideServiceId | null;
}

export function detectGuideIntent(input: string): GuideIntentMatch {
  const text = normalizeGuideText(input);
  if (!text) return { intent: "fallback", serviceId: null };

  if (hasAny(text, INTENT_KEYWORDS.pin)) return { intent: "pin", serviceId: null };
  if (hasAny(text, INTENT_KEYWORDS.tracking)) return { intent: "tracking", serviceId: null };
  if (hasAny(text, INTENT_KEYWORDS.navigation)) return { intent: "navigation", serviceId: null };

  const serviceId = GUIDE_SERVICE_IDS.find((id) => hasAny(text, SERVICE_KEYWORDS[id])) ?? null;
  if (serviceId) return { intent: "service", serviceId };

  if (hasAny(text, INTENT_KEYWORDS.request)) return { intent: "request", serviceId: null };
  if (hasAny(text, INTENT_KEYWORDS.services)) return { intent: "services", serviceId: null };

  return { intent: "fallback", serviceId: null };
}

/**
 * Local deterministic FAQ/intent resolver. To plug in an Edge AI provider later,
 * replace this with an async provider call and keep the local result as the
 * fallback when the provider is unavailable; the chat state machine accepts any
 * typed GuideReply, so offline behavior remains intact.
 */
export function resolveGuideReply(
  query: string,
  translate: Translate,
  paths: GuidePaths,
): GuideReply {
  const { intent, serviceId } = detectGuideIntent(query);
  return buildGuideReply(intent, serviceId, translate, paths);
}

export function buildGuideReply(
  intent: GuideIntent,
  serviceId: GuideServiceId | null,
  translate: Translate,
  paths: GuidePaths,
): GuideReply {
  const requests = requestsAction(paths);
  const catalog = catalogAction(paths);
  const map = mapAction(paths);
  const support = supportAction(paths);

  switch (intent) {
    case "request":
      return { textKey: "guide.requestHow", actions: [requests, catalog] };
    case "tracking":
      return { textKey: "guide.trackHow", actions: [requests] };
    case "pin":
      return { textKey: "guide.pinHow", actions: [requests] };
    case "navigation":
      return { textKey: "guide.navHow", actions: [map, catalog] };
    case "services":
      return { textKey: "guide.services", actions: [catalog], quickReplies: SERVICE_QUICK_REPLIES };
    case "service": {
      if (!serviceId) return buildGuideReply("services", null, translate, paths);
      return {
        textKey: "guide.serviceHelp",
        params: {
          service: translate(`guide.service.${serviceId}.name`),
          help: translate(`guide.service.${serviceId}.help`),
        },
        actions: [requests, catalog],
        quickReplies: SERVICE_QUICK_REPLIES,
      };
    }
    case "fallback":
      return { textKey: "guide.fallback", actions: [support], quickReplies: FLOW_QUICK_REPLIES };
    default:
      return { textKey: "guide.fallback", quickReplies: FLOW_QUICK_REPLIES };
  }
}