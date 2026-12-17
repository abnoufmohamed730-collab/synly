import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/auth-context-instance";
import { useLanguage } from "../context/language-context-instance";
import { supabase } from "../integrations/supabase/client";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { toast } from "sonner";

type DocumentType = "commercial_register" | "tax_id";
type VerificationDocument = { id: string; doc_type: DocumentType; status: "pending" | "approved" | "rejected"; notes: string | null; created_at: string };
const vendorDocs: { type: DocumentType; key: string }[] = [
  { type: "commercial_register", key: "verification.commercialRegister" },
  { type: "tax_id", key: "verification.taxId" },
];
const MAX_SUBMISSIONS = 3;

export function VendorVerificationPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [documents, setDocuments] = useState<VerificationDocument[]>([]);
  const [files, setFiles] = useState<Partial<Record<DocumentType, File>>>({});
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!user || user.role !== "vendor") return;
    const { data, error } = await supabase.from("verification_documents").select("id,doc_type,status,notes,created_at").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    setDocuments((data ?? []) as VerificationDocument[]);
  }, [user]);

  useEffect(() => { void refresh().catch(() => toast.error(t("verification.loadError"))); }, [refresh, t]);

  const submit = async () => {
    if (!user || user.role !== "vendor" || busy) return;
    const selected = vendorDocs.filter(({ type }) => files[type]);
    if (!selected.length) return;
    setBusy(true);
    try {
      for (const { type } of selected) {
        const file = files[type]!;
        const history = documents.filter((document) => document.doc_type === type);
        if (history.length >= MAX_SUBMISSIONS) throw new Error(t("verification.retryLimit"));
        if (history.some((document) => document.status === "pending" || document.status === "approved")) continue;
        if (!["image/jpeg", "image/png", "application/pdf"].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error(t("verification.fileError"));
        const ext = file.name.split(".").pop()?.toLowerCase() || "bin";
        const path = `${user.id}/${type}/${crypto.randomUUID()}.${ext}`;
        const { error: uploadError } = await supabase.storage.from("verification-docs").upload(path, file, { contentType: file.type, upsert: false });
        if (uploadError) throw new Error(uploadError.message);
        const { error: rowError } = await supabase.from("verification_documents").insert({ user_id: user.id, doc_type: type, storage_path: path });
        if (rowError) {
          await supabase.storage.from("verification-docs").remove([path]);
          throw new Error(rowError.message);
        }
      }
      setFiles({});
      toast.success(t("verification.submitted"));
      await refresh();
      await supabase.auth.refreshSession();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("verification.submitError"));
    } finally {
      setBusy(false);
    }
  };

  const verified = user?.verified ?? false;
  if (user?.role !== "vendor") return <div className="mx-auto max-w-3xl space-y-6 text-start"><h1 className="text-3xl font-bold">{t("verification.vendorOnlyTitle")}</h1><p className="text-muted-foreground">{t("verification.vendorOnlyDescription")}</p></div>;

  return <div className="mx-auto max-w-3xl space-y-6 text-start">
    <div><p className="text-xs font-semibold uppercase tracking-[0.2em] text-lime-700 dark:text-lime-300">{t("verification.eyebrow")}</p><h1 className="mt-2 text-3xl font-bold">{verified ? t("verification.verifiedTitle") : t("verification.pendingTitle")}</h1><p className="mt-2 text-muted-foreground">{verified ? t("verification.approvedDescription") : t("verification.vendorDescription")}</p></div>
    {vendorDocs.map(({ type, key }) => {
      const history = documents.filter((document) => document.doc_type === type);
      const latest = history[0];
      const canSubmit = !verified && !latest?.status.includes("pending") && latest?.status !== "approved" && history.length < MAX_SUBMISSIONS;
      return <Card key={type} className="glass-card rounded-2xl border-white/10"><CardHeader><CardTitle>{t(key)}</CardTitle></CardHeader><CardContent className="space-y-3">
        {latest && <div className="rounded-xl border border-white/10 bg-white/5 p-3 text-sm"><p>{t("verification.documentStatus", { status: t(`verification.status.${latest.status}`) })}</p>{latest.notes && <p className="mt-2 text-muted-foreground">{t("verification.rejectionNotes", { notes: latest.notes })}</p>}{history.length < MAX_SUBMISSIONS && latest.status === "rejected" && <p className="mt-2 text-xs text-muted-foreground">{t("verification.retryCount", { count: history.length, max: MAX_SUBMISSIONS })}</p>}</div>}
        {canSubmit && <label className="block space-y-2 text-sm font-medium">{t("verification.chooseFile")}<input type="file" accept="image/jpeg,image/png,application/pdf" className="block w-full rounded-xl border border-white/10 bg-white/5 p-3 text-sm" onChange={(event) => setFiles((current) => ({ ...current, [type]: event.target.files?.[0] }))} /></label>}
        {!canSubmit && history.length >= MAX_SUBMISSIONS && <p className="text-sm text-muted-foreground">{t("verification.retryLimit")}</p>}
        <p className="text-xs text-muted-foreground">{t("verification.fileRequirements")}</p>
      </CardContent></Card>;
    })}
    <Button disabled={busy || !Object.keys(files).length} onClick={() => void submit()} className="rounded-xl">{busy ? t("verification.uploading") : t("verification.submit")}</Button>
  </div>;
}
