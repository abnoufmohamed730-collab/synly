import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, LifeBuoy, Send } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../context/auth-context-instance";
import { useLanguage } from "../context/language-context-instance";
import { supabase } from "../integrations/supabase/client";
import { LegalPageLayout, LegalSection } from "../components/legal-page-layout";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Textarea } from "../components/ui/textarea";

const faqIds = [1, 2, 3, 4];
const categories = ["account", "safety", "service", "technical", "other"] as const;
type SupportCategory = typeof categories[number];

export function SupportPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [category, setCategory] = useState<SupportCategory>("account");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;
    const cleanSubject = subject.trim();
    const cleanMessage = message.trim();
    if (cleanSubject.length < 3 || cleanSubject.length > 120 || cleanMessage.length < 10 || cleanMessage.length > 3000) {
      toast.error(t("legal.support.validation"));
      return;
    }
    setSending(true);
    const { error } = await supabase.from("support_requests").insert({
      user_id: user.id,
      category,
      subject: cleanSubject,
      message: cleanMessage,
    });
    setSending(false);
    if (error) {
      toast.error(t("legal.support.failed"));
      return;
    }
    setSubject("");
    setMessage("");
    toast.success(t("legal.support.sent"));
  };

  return (
    <LegalPageLayout title={t("legal.support.title")} lead={t("legal.support.lead")}>
      <LegalSection title={t("legal.support.channelsTitle")}>
        <p>{t("legal.support.channelsBody")}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link to="/privacy" className="inline-flex items-center gap-2 rounded-xl border border-lime-400/20 bg-lime-500/10 px-4 py-2 text-sm font-semibold text-lime-200 hover:bg-lime-500/20">
            {t("legal.nav.privacy")}<ArrowUpRight className="h-4 w-4" />
          </Link>
          <Link to={user ? user.role === "vendor" ? "/dashboard/profile" : "/user/profile" : "/login"} className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-200 hover:bg-white/10">
            {t(user ? "legal.support.profileAction" : "legal.support.signInAction")}<ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </LegalSection>

      <LegalSection title={t("legal.support.faqTitle")}>
        <div className="space-y-3">
          {faqIds.map((id) => (
            <details key={id} className="group rounded-xl border border-white/10 bg-white/[0.025] p-4 open:border-lime-400/25 open:bg-lime-500/[0.04]">
              <summary className="cursor-pointer list-none font-semibold text-white marker:hidden">{t(`legal.support.faq${id}.question`)}</summary>
              <p className="mt-3 leading-7 text-slate-300">{t(`legal.support.faq${id}.answer`)}</p>
            </details>
          ))}
        </div>
      </LegalSection>

      <LegalSection title={t("legal.support.formTitle")}>
        <p className="mb-5">{t("legal.support.formDescription")}</p>
        {!user ? (
          <div className="rounded-2xl border border-lime-500/30 bg-lime-500/[0.06] p-5">
            <div className="flex items-start gap-3">
              <LifeBuoy className="mt-0.5 h-5 w-5 shrink-0 text-lime-700 dark:text-lime-300" />
              <div>
                <h3 className="font-semibold text-foreground">{t("legal.support.signInTitle")}</h3>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{t("legal.support.signInDescription")}</p>
                <Button asChild className="mt-4 rounded-xl bg-[#D8F338] text-[#090A0B] hover:bg-[#E2FF5A]">
                  <Link to="/login">{t("legal.support.signInAction")}</Link>
                </Button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="support-category">{t("legal.support.category")}</Label>
              <Select value={category} onValueChange={(value) => setCategory(value as SupportCategory)}>
                <SelectTrigger id="support-category" className="border-white/10 bg-slate-950/70 text-white"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {categories.map((item) => <SelectItem key={item} value={item}>{t(`legal.support.category.${item}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="support-subject">{t("legal.support.subject")}</Label>
              <Input id="support-subject" value={subject} onChange={(event) => setSubject(event.target.value)} placeholder={t("legal.support.subjectPlaceholder")} minLength={3} maxLength={120} required className="border-white/10 bg-slate-950/70 text-white placeholder:text-slate-500" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="support-message">{t("legal.support.message")}</Label>
              <Textarea id="support-message" value={message} onChange={(event) => setMessage(event.target.value)} placeholder={t("legal.support.messagePlaceholder")} minLength={10} maxLength={3000} required rows={6} className="resize-y border-white/10 bg-slate-950/70 text-white placeholder:text-slate-500" />
              <p className="text-xs leading-5 text-slate-400">{t("legal.support.privacyNote")}</p>
            </div>
            <Button type="submit" disabled={sending} className="rounded-xl bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] text-[#090A0B] hover:from-[#E2FF5A] hover:to-[#D6F24A]">
              <Send className="me-2 h-4 w-4" />{sending ? t("legal.support.sending") : t("legal.support.submit")}
            </Button>
          </form>
        )}
      </LegalSection>
    </LegalPageLayout>
  );
}

export default SupportPage;
