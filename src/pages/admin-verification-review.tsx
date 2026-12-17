import { useCallback, useEffect, useRef, useState } from "react";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { useLanguage } from "../context/language-context-instance";
import { supabase } from "../integrations/supabase/client";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Textarea } from "../components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";

type DocumentStatus = "pending" | "approved" | "rejected";
type VerificationDocument = { id: string; user_id: string; doc_type: string; storage_path: string; status: DocumentStatus; notes: string | null; created_at: string };
type Identity = { name: string; centerName: string };
const PAGE_SIZE = 50;

export function AdminVerificationReviewPage() {
  const { t } = useLanguage();
  const [documents, setDocuments] = useState<VerificationDocument[]>([]);
  const [identities, setIdentities] = useState<Record<string, Identity>>({});
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<DocumentStatus | "all">("pending");
  const [authorized, setAuthorized] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const pageRef = useRef(0);
  const documentsRef = useRef<VerificationDocument[]>([]);
  documentsRef.current = documents;

  const refresh = useCallback(async (mode: "initial" | "more" | "refresh") => {
    if (mode === "initial") setLoading(true);
    if (mode === "more") setLoadingMore(true);
    try {
      const { data: authData, error: authError } = await supabase.auth.getUser();
      if (authError || !authData.user) throw new Error(t("admin.accessDenied"));
      const { data: profile, error: profileError } = await supabase.from("profiles").select("role").eq("user_id", authData.user.id).single();
      if (profileError || profile?.role !== "admin") {
        setAuthorized(false);
        setDocuments([]);
        throw new Error(t("admin.accessDenied"));
      }
      setAuthorized(true);

      const pageCount = mode === "more" ? 1 : mode === "refresh" ? pageRef.current + 1 : 1;
      const firstPage = mode === "more" ? pageRef.current + 1 : 0;
      const pages = await Promise.all(Array.from({ length: pageCount }, async (_, index) => {
        const page = firstPage + index;
        let query = supabase.from("verification_documents").select("id,user_id,doc_type,storage_path,status,notes,created_at").order("created_at", { ascending: false }).range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);
        if (statusFilter !== "all") query = query.eq("status", statusFilter);
        const { data, error } = await query;
        if (error) throw error;
        return (data ?? []) as VerificationDocument[];
      }));
      const rows = pages.flat();
      const nextDocuments = mode === "more" ? [...documentsRef.current, ...rows] : rows;
      setDocuments(nextDocuments);
      if (mode === "more") pageRef.current += 1;
      if (mode === "initial") pageRef.current = 0;
      setHasMore((pages[pages.length - 1]?.length ?? 0) === PAGE_SIZE);

      if (nextDocuments.length) {
        const userIds = [...new Set(nextDocuments.map((doc) => doc.user_id))];
        const [profiles, centers] = await Promise.all([
          supabase.from("profiles").select("user_id,display_name").in("user_id", userIds),
          supabase.from("service_centers").select("owner_id,name").in("owner_id", userIds),
        ]);
        if (profiles.error || centers.error) throw new Error(t("admin.identityLoadFailed"));
        const names = new Map((profiles.data ?? []).map((row) => [row.user_id, row.display_name]));
        const centerNames = new Map((centers.data ?? []).map((row) => [row.owner_id, row.name]));
        setIdentities(Object.fromEntries(userIds.map((id) => [id, { name: names.get(id) ?? t("admin.unknownUser"), centerName: centerNames.get(id) ?? t("admin.unknownCenter") }])));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("verification.loadError"));
    } finally {
      if (mode === "initial") setLoading(false);
      if (mode === "more") setLoadingMore(false);
    }
  }, [statusFilter, t]);

  useEffect(() => {
    pageRef.current = 0;
    setDocuments([]);
    setHasMore(true);
    void refresh("initial");
  }, [refresh]);

  const changeFilter = (value: string) => setStatusFilter(value as DocumentStatus | "all");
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
      await refresh("refresh");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("verification.submitError"));
    } finally {
      setBusy(null);
    }
  };

  const docTypeKey: Record<string, string> = { commercial_register: "commercialRegister", tax_id: "taxId" };
  return <div className="space-y-6 text-start">
    <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-lime-700 dark:text-lime-300">{t("admin.eyebrow")}</p><h1 className="mt-2 text-3xl font-bold">{t("admin.title")}</h1><p className="mt-2 text-muted-foreground">{t("admin.description")}</p></div>
    {!authorized && !loading ? <Card className="glass-card"><CardContent className="p-6 text-center text-muted-foreground">{t("admin.accessDenied")}</CardContent></Card> : <>
      <div className="max-w-xs"><Select value={statusFilter} onValueChange={changeFilter}><SelectTrigger aria-label={t("admin.filterStatus")}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="pending">{t("verification.status.pending")}</SelectItem><SelectItem value="approved">{t("verification.status.approved")}</SelectItem><SelectItem value="rejected">{t("verification.status.rejected")}</SelectItem><SelectItem value="all">{t("admin.allStatuses")}</SelectItem></SelectContent></Select></div>
      {loading ? <div className="glass-card rounded-2xl p-8 text-center text-muted-foreground">{t("orders.loading")}</div> : <div className="space-y-3">
        {documents.map((doc) => <Card key={doc.id} className="glass-card rounded-2xl border-white/10">
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div><CardTitle className="text-lg">{docTypeKey[doc.doc_type] ? t(`verification.${docTypeKey[doc.doc_type]}`) : t("admin.unknownDocument")}</CardTitle><p className="mt-1 text-sm text-foreground">{identities[doc.user_id]?.centerName}</p><p className="text-sm text-muted-foreground">{identities[doc.user_id]?.name} · {t(`verification.status.${doc.status}`)}</p>{doc.notes && <p className="mt-2 text-sm text-amber-700 dark:text-amber-200">{t("admin.reviewNotes", { notes: doc.notes })}</p>}</div>
            <Button variant="outline" className="rounded-xl" onClick={() => void openDocument(doc.storage_path)}><ExternalLink className="me-2 h-4 w-4" />{t("admin.openFile")}</Button>
          </CardHeader>
          {doc.status === "pending" && <CardContent className="space-y-3"><Textarea aria-label={t("admin.notesLabel")} value={notes[doc.id] ?? ""} onChange={(event) => setNotes((current) => ({ ...current, [doc.id]: event.target.value }))} placeholder={t("admin.notesPlaceholder")} maxLength={1000} /><div className="flex gap-3"><Button disabled={busy === doc.id} className="rounded-xl" onClick={() => void review(doc, "approved")}>{t("admin.approve")}</Button><Button disabled={busy === doc.id} variant="destructive" className="rounded-xl" onClick={() => void review(doc, "rejected")}>{t("admin.reject")}</Button></div></CardContent>}
        </Card>)}
        {documents.length === 0 && <Card className="glass-card rounded-2xl"><CardContent className="p-8 text-center text-muted-foreground">{t("admin.noDocuments")}</CardContent></Card>}
        {hasMore && <div className="flex justify-center"><Button variant="outline" disabled={loadingMore} onClick={() => void refresh("more")}>{loadingMore && <LoaderCircle className="me-2 h-4 w-4 animate-spin" />}{t("admin.loadMore")}</Button></div>}
      </div>}
    </>}
  </div>;
}
