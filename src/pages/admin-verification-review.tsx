import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "../context/language-context";
import { supabase } from "../integrations/supabase/client";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Textarea } from "../components/ui/textarea";

type VerificationDocument = { id: string; user_id: string; doc_type: string; storage_path: string; status: string; notes: string | null; created_at: string };
type Identity = { name: string; centerName: string };

export function AdminVerificationReviewPage() {
  const { t } = useLanguage();
  const [documents, setDocuments] = useState<VerificationDocument[]>([]);
  const [identities, setIdentities] = useState<Record<string, Identity>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const refresh = useCallback(async () => {
    const { data, error } = await supabase.from("verification_documents").select("*").order("created_at", { ascending: false });
    if (error) { toast.error(error.message); return; }
    const docs = (data ?? []) as VerificationDocument[];
    setDocuments(docs);
    if (!docs.length) return;
    const userIds = [...new Set(docs.map((doc) => doc.user_id))];
    const [profiles, centers] = await Promise.all([
      supabase.from("profiles").select("user_id,display_name").in("user_id", userIds),
      supabase.from("service_centers").select("owner_id,name").in("owner_id", userIds),
    ]);
    if (profiles.error || centers.error) { toast.error(t("admin.identityLoadFailed")); return; }
    const names = new Map((profiles.data ?? []).map((row) => [row.user_id, row.display_name]));
    const centerNames = new Map((centers.data ?? []).map((row) => [row.owner_id, row.name]));
    setIdentities(Object.fromEntries(userIds.map((id) => [id, { name: names.get(id) ?? t("admin.unknownUser"), centerName: centerNames.get(id) ?? t("admin.unknownCenter") }])));
  }, [t]);
  useEffect(() => { void refresh(); }, [refresh]);

  const openDocument = async (path: string) => {
    const popup = window.open("about:blank", "_blank");
    if (!popup) { toast.error(t("admin.popupBlocked")); return; }
    popup.opener = null;
    const { data, error } = await supabase.storage.from("verification-docs").createSignedUrl(path, 60);
    if (error) { popup.close(); toast.error(error.message); return; }
    popup.location.href = data.signedUrl;
  };

  const review = async (doc: VerificationDocument, status: "approved" | "rejected") => {
    const reviewNotes = notes[doc.id]?.trim() || null;
    if (status === "rejected" && !reviewNotes) { toast.error(t("admin.notesRequired")); return; }
    setBusy(doc.id);
    try {
      const { error } = await supabase.rpc("review_vendor_verification", { p_document_id: doc.id, p_status: status, p_notes: reviewNotes });
      if (error) throw error;
      toast.success(t("admin.documentStatus", { status: t(`verification.status.${status}`) }));
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("verification.submitError"));
    } finally {
      setBusy(null);
    }
  };

  const docTypeKey: Record<string, string> = { commercial_register: "commercialRegister", tax_id: "taxId" };
  return <div className="space-y-6 text-start">
    <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-orange-400">{t("admin.eyebrow")}</p><h1 className="mt-2 text-3xl font-bold">{t("admin.title")}</h1><p className="mt-2 text-muted-foreground">{t("admin.description")}</p></div>
    <div className="space-y-3">
      {documents.map((doc) => <Card key={doc.id} className="glass-card rounded-2xl border-white/10">
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div><CardTitle className="text-lg">{docTypeKey[doc.doc_type] ? t(`verification.${docTypeKey[doc.doc_type]}`) : t("admin.unknownDocument")}</CardTitle><p className="mt-1 text-sm text-foreground">{identities[doc.user_id]?.centerName}</p><p className="text-sm text-muted-foreground">{identities[doc.user_id]?.name} · {t(`verification.status.${doc.status}`)}</p>{doc.notes && <p className="mt-2 text-sm text-amber-200">{t("admin.reviewNotes", { notes: doc.notes })}</p>}</div>
          <Button variant="outline" className="rounded-xl" onClick={() => void openDocument(doc.storage_path)}><ExternalLink className="me-2 h-4 w-4" />{t("admin.openFile")}</Button>
        </CardHeader>
        {doc.status === "pending" && <CardContent className="space-y-3"><Textarea aria-label={t("admin.notesLabel")} value={notes[doc.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [doc.id]: event.target.value }))} placeholder={t("admin.notesPlaceholder")} maxLength={1000} /><div className="flex gap-3"><Button disabled={busy === doc.id} className="rounded-xl" onClick={() => void review(doc, "approved")}>{t("admin.approve")}</Button><Button disabled={busy === doc.id} variant="destructive" className="rounded-xl" onClick={() => void review(doc, "rejected")}>{t("admin.reject")}</Button></div></CardContent>}
      </Card>)}
      {documents.length === 0 && <Card className="glass-card rounded-2xl"><CardContent className="p-8 text-center text-muted-foreground">{t("admin.noDocuments")}</CardContent></Card>}
    </div>
  </div>;
}
