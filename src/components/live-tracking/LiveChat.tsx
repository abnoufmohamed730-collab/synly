import { useRef, useState } from "react";
import { Check, CheckCheck, MapPin, Send } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../../context/auth-context-instance";
import { useLanguage } from "../../context/language-context-instance";
import type { LiveMessage } from "../../lib/live-order";

interface QuickReply {
  id: string;
  en: string;
  ar: string;
}

const QUICK_REPLIES: readonly QuickReply[] = [
  { id: "door", en: "I'm at the door", ar: "أنا عند الباب" },
  { id: "en-route", en: "On my way", ar: "أنا في الطريق" },
  { id: "call", en: "Please call me", ar: "اتصل بي من فضلك" },
  { id: "part", en: "Sending the part now", ar: "أرسلت القطعة الآن" },
  { id: "wait", en: "Please wait a moment", ar: "من فضلك انتظر لحظة" },
];

function quickReplyLabel(id: string, lang: "en" | "ar"): string {
  return QUICK_REPLIES.find((reply) => reply.id === id)?.[lang] ?? id;
}

export interface LiveChatProps {
  messages: LiveMessage[];
  /** True once the order is completed/cancelled — the thread becomes read-only. */
  readOnly: boolean;
  /** Sends a text or location message; the caller persists it via the RPC. */
  onSend: (body: string, latitude?: number | null, longitude?: number | null) => Promise<void>;
  sending?: boolean;
}

export function LiveChat({ messages, readOnly, onSend, sending = false }: LiveChatProps) {
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const currentUserId = user?.id ?? "";
  const [draft, setDraft] = useState("");
  const [sendingLocally, setSendingLocally] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  const busy = sending || sendingLocally;
  const mine = (message: LiveMessage) => message.sender_id === currentUserId;

  const send = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || readOnly || busy) return;
    setSendingLocally(true);
    try {
      await onSend(trimmed);
      setDraft("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("chat.sendFailed"));
    } finally {
      setSendingLocally(false);
    }
  };

  const sendLocation = async () => {
    if (readOnly || busy) return;
    if (!navigator.geolocation) {
      toast.error(t("chat.locationUnsupported"));
      return;
    }
    setSendingLocally(true);
    try {
      const position = await new Promise<{ lat: number; lng: number }>((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          (coords) => resolve({ lat: coords.coords.latitude, lng: coords.coords.longitude }),
          () => reject(new Error("location-denied")),
          { enableHighAccuracy: true, timeout: 10_000 },
        );
      });
      await onSend("📍", position.lat, position.lng);
      setDraft("");
    } catch {
      toast.error(t("chat.locationFailed"));
    } finally {
      setSendingLocally(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-xl border border-white/10 bg-white/[0.03]">
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
        <span className="text-xs font-semibold text-foreground">{t("chat.title")}</span>
        {readOnly && <span className="text-[11px] text-muted-foreground">{t("chat.readOnly")}</span>}
      </div>

      <div ref={listRef} role="log" aria-label={t("chat.title")} className="flex-1 space-y-2 overflow-y-auto px-3 py-3" style={{ maxHeight: 280 }}>
        {messages.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">{t("chat.empty")}</p>
        ) : (
          messages.map((message) => (
            <div key={message.id} className={`flex ${mine(message) ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${
                  mine(message)
                    ? "bg-blue-600 text-white"
                    : "border border-white/10 bg-card text-foreground"
                }`}
              >
                {message.latitude !== null && message.longitude !== null ? (
                  <span className="flex items-center gap-1.5">
                    <MapPin className="h-3.5 w-3.5" />
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${message.latitude}&mlon=${message.longitude}#map=16/${message.latitude}/${message.longitude}`}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {t("chat.locationPin")}
                    </a>
                  </span>
                ) : (
                  <span className="whitespace-pre-wrap break-words">{message.body}</span>
                )}
                <div className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${mine(message) ? "text-white/70" : "text-muted-foreground"}`}>
                  <span>{new Date(message.created_at).toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" })}</span>
                  {mine(message) &&
                    (message.read_at ? (
                      <CheckCheck className="h-3 w-3" aria-label={t("chat.read")} />
                    ) : (
                      <Check className="h-3 w-3" aria-label={t("chat.delivered")} />
                    ))}
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {readOnly ? (
        <div className="border-t border-white/10 px-3 py-2 text-center text-[11px] text-muted-foreground">
          {t("chat.readOnlyBanner")}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1.5 px-3 pb-1">
            {QUICK_REPLIES.map((reply) => (
              <button
                key={reply.id}
                type="button"
                disabled={busy}
                onClick={() => void send(quickReplyLabel(reply.id, lang))}
                className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-foreground transition-colors hover:bg-white/10 disabled:opacity-50"
              >
                {quickReplyLabel(reply.id, lang)}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 border-t border-white/10 px-3 py-2">
            <button
              type="button"
              onClick={() => void sendLocation()}
              disabled={busy}
              aria-label={t("chat.sendLocation")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 text-foreground transition-colors hover:bg-accent disabled:opacity-50"
            >
              <MapPin className="h-4 w-4" />
            </button>
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  void send(draft);
                }
              }}
              placeholder={t("chat.placeholder")}
              disabled={busy}
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-card/70 px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground outline-none focus:ring-1 focus:ring-blue-500/40 disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => void send(draft)}
              disabled={busy || !draft.trim()}
              aria-label={t("chat.send")}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-600 text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}