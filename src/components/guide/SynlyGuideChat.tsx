import { useEffect, useMemo, useReducer, useRef, useState, type FormEvent, type RefObject } from "react";
import { MessagesSquare, RotateCw, Send, Sparkles, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../context/auth-context-instance";
import { useLanguage } from "../../context/language-context-instance";
import type { Lang } from "../../lib/translations";
import {
  buildGuideReply,
  createInitialGuideState,
  guideReducer,
  renderGuideMessageText,
  resolveGuideReply,
  type GuideAction,
  type GuideChatState,
  type GuidePaths,
  type GuideQuickReply,
  type Translate,
} from "./guide-chat-model";

const PANEL_ID = "synly-guide-panel";

export interface GuideChatPanelProps {
  lang: Lang;
  t: Translate;
  state: GuideChatState;
  draft: string;
  inputRef: RefObject<HTMLInputElement | null>;
  panelRef: RefObject<HTMLDivElement | null>;
  onDraftChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onQuick: (quick: GuideQuickReply) => void;
  onAction: (action: GuideAction) => void;
  onReset: () => void;
  onClose: () => void;
}

export function GuideChatPanel({
  lang,
  t,
  state,
  draft,
  inputRef,
  panelRef,
  onDraftChange,
  onSubmit,
  onQuick,
  onAction,
  onReset,
  onClose,
}: GuideChatPanelProps) {
  const isRTL = lang === "ar";

  return (
    <div
      id={PANEL_ID}
      ref={panelRef}
      role="dialog"
      aria-label={t("guide.title")}
      dir={isRTL ? "rtl" : "ltr"}
      className="fixed bottom-20 start-3 end-3 z-50 flex max-h-[min(70vh,640px)] w-[calc(100vw-1.5rem)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0B0D13]/95 text-[#F5F1E8] shadow-2xl backdrop-blur sm:inset-x-auto sm:bottom-24 sm:end-4 sm:w-[380px] motion-reduce:transition-none"
    >
      <div className="flex items-center gap-2 border-b border-white/10 bg-gradient-to-r from-[#F59E0B]/15 to-transparent px-3 py-2.5">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F59E0B]/15 text-[#F59E0B]">
          <Sparkles className="h-4 w-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 text-start">
          <p className="truncate text-sm font-semibold">{t("guide.title")}</p>
          <p className="truncate text-[11px] text-white/60">{t("guide.subtitle")}</p>
        </div>
        <button
          type="button"
          onClick={onReset}
          aria-label={t("guide.reset")}
          className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-[#F5F1E8] focus-visible:ring-2 focus-visible:ring-[#F59E0B] motion-reduce:transition-none"
        >
          <RotateCw className="h-4 w-4" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("guide.close")}
          className="flex h-8 w-8 items-center justify-center rounded-full text-white/60 transition-colors hover:bg-white/10 hover:text-[#F5F1E8] focus-visible:ring-2 focus-visible:ring-[#F59E0B] motion-reduce:transition-none"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div
        role="log"
        aria-live="polite"
        aria-label={t("guide.title")}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3"
      >
        {state.messages.map((message) => {
          const isUser = message.role === "user";
          const rowClass = isUser
            ? isRTL
              ? "justify-start"
              : "justify-end"
            : isRTL
              ? "justify-end"
              : "justify-start";

          return (
            <div key={message.id} className={`flex ${rowClass}`}>
              <div
                className={`max-w-[85%] text-start whitespace-pre-wrap break-words rounded-2xl px-3 py-2 text-sm leading-relaxed ${
                  isUser
                    ? "bg-[#F59E0B] text-[#0B0D13]"
                    : "border border-white/10 bg-white/[0.06] text-[#F5F1E8]"
                }`}
              >
                <span>{renderGuideMessageText(message, t)}</span>
                {!isUser && message.actions && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {message.actions.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onAction(item)}
                        className="rounded-full border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-2.5 py-1 text-[11px] font-medium text-amber-300 transition-colors hover:bg-[#F59E0B]/20 focus-visible:ring-2 focus-visible:ring-[#F59E0B] motion-reduce:transition-none"
                      >
                        {t(item.labelKey)}
                      </button>
                    ))}
                  </div>
                )}
                {!isUser && message.quickReplies && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {message.quickReplies.map((quick) => (
                      <button
                        key={quick.id}
                        type="button"
                        onClick={() => onQuick(quick)}
                        className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-[#F5F1E8] transition-colors hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-[#F59E0B] motion-reduce:transition-none"
                      >
                        {t(quick.labelKey)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <form onSubmit={onSubmit} className="border-t border-white/10 px-3 py-2">
        <div className="flex items-center gap-2">
          <label htmlFor="synly-guide-input" className="sr-only">
            {t("guide.placeholder")}
          </label>
          <input
            id="synly-guide-input"
            ref={inputRef}
            value={draft}
            onChange={(event) => onDraftChange(event.target.value)}
            placeholder={t("guide.placeholder")}
            autoComplete="off"
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm text-[#F5F1E8] placeholder:text-white/40 outline-none focus:ring-1 focus:ring-[#F59E0B]/70"
          />
          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label={t("guide.send")}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F59E0B] text-[#0B0D13] transition-colors hover:bg-[#D97706] disabled:cursor-not-allowed disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-[#F59E0B] motion-reduce:transition-none"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </form>
    </div>
  );
}

export function SynlyGuideChat() {
  const { user } = useAuth();
  const { lang, t } = useLanguage();
  const navigate = useNavigate();
  const isVendor = user?.role === "vendor";
  const isAuthenticated = Boolean(user);

  const paths = useMemo<GuidePaths>(
    () => ({
      requests: isVendor ? "/dashboard/requests" : "/user/requests",
      catalog: isVendor ? "/dashboard/catalog" : "/user/catalog",
      map: isVendor ? "/dashboard" : "/user",
      support: "/support",
    }),
    [isVendor],
  );

  const [state, dispatch] = useReducer(guideReducer, paths, createInitialGuideState);
  const [draft, setDraft] = useState("");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!isAuthenticated) {
      wasOpen.current = false;
      return;
    }
    if (!state.open) {
      if (wasOpen.current) triggerRef.current?.focus();
      wasOpen.current = false;
      return;
    }

    wasOpen.current = true;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        dispatch({ type: "close" });
        return;
      }
      if (event.key !== "Tab" || !panelRef.current) return;

      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      if (focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(frame);
    };
  }, [state.open, isAuthenticated]);

  if (!user) return null;

  const send = (raw: string) => {
    const text = raw.trim();
    if (!text) return;
    const reply = resolveGuideReply(text, t, paths);
    dispatch({ type: "send", text, reply });
    setDraft("");
  };

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    send(draft);
  };

  const handleQuick = (quick: GuideQuickReply) => {
    if (quick.path) {
      navigate(quick.path);
      dispatch({ type: "close" });
      return;
    }
    if (!quick.intent) return;
    const reply = buildGuideReply(quick.intent, quick.serviceId ?? null, t, paths);
    dispatch({ type: "quick", label: t(quick.labelKey), reply });
  };

  const handleAction = (next: GuideAction) => {
    navigate(next.path);
    dispatch({ type: "close" });
  };

  const handleReset = () => {
    setDraft("");
    dispatch({ type: "reset", paths });
  };

  const handleClose = () => dispatch({ type: "close" });
  const toggle = () => dispatch({ type: state.open ? "close" : "open" });

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-expanded={state.open}
        aria-controls={state.open ? PANEL_ID : undefined}
        aria-label={state.open ? t("guide.close") : t("guide.open")}
        className="fixed bottom-4 end-4 z-50 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-[#0B0D13] shadow-lg shadow-amber-500/20 ring-1 ring-white/20 transition hover:brightness-105 focus-visible:ring-2 focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2 focus-visible:ring-offset-[#090A0F] motion-reduce:transition-none"
      >
        {state.open ? (
          <X className="h-5 w-5" aria-hidden="true" />
        ) : (
          <MessagesSquare className="h-5 w-5" aria-hidden="true" />
        )}
      </button>

      {state.open && (
        <GuideChatPanel
          lang={lang}
          t={t}
          state={state}
          draft={draft}
          inputRef={inputRef}
          panelRef={panelRef}
          onDraftChange={setDraft}
          onSubmit={submit}
          onQuick={handleQuick}
          onAction={handleAction}
          onReset={handleReset}
          onClose={handleClose}
        />
      )}
    </>
  );
}