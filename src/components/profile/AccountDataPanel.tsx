import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Download, ShieldAlert, Trash2 } from "lucide-react";
import { useAuth } from "../../context/auth-context-instance";
import { useLanguage } from "../../context/language-context-instance";
import { supabase } from "../../integrations/supabase/client";
import { exportAccountData, getLatestDeletionRequest, requestAccountDeletion, type AccountDeletionRequest } from "../../services/account-data-service";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { toast } from "sonner";

export function AccountDataPanel() {
  const { user } = useAuth();
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const [exporting, setExporting] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [request, setRequest] = useState<AccountDeletionRequest | null>(null);
  const [loadingRequest, setLoadingRequest] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");

  useEffect(() => {
    if (!user) return;
    let active = true;
    getLatestDeletionRequest().then((latest) => {
      if (active) setRequest(latest);
    }).catch(() => {
      if (active) toast.error(t("profile.accountDataLoadFailed"));
    }).finally(() => {
      if (active) setLoadingRequest(false);
    });
    return () => { active = false; };
  }, [user?.id, t]);

  if (!user) return null;

  const handleExport = async () => {
    setExporting(true);
    try {
      const data = await exportAccountData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `synly-account-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success(t("profile.exportSuccess"));
    } catch {
      toast.error(t("profile.exportFailed"));
    } finally {
      setExporting(false);
    }
  };

  const handleDeletionRequest = async () => {
    if (confirmation !== t("profile.deleteConfirmKeyword")) return;
    setSubmitting(true);
    try {
      // Register an explicit, idempotent deletion request for the audit/status
      // trail. Identity is resolved server-side from the caller's JWT inside the
      // delete-account Edge Function; no user_id is sent from the client.
      try {
        await requestAccountDeletion();
      } catch {
        // Best-effort: the Edge Function still verifies the JWT and deletes.
      }
      const { data, error } = await supabase.functions.invoke("delete-account");
      if (error) throw error;
      const payload = data as { ok?: boolean; status?: "completed" | "needs_review" } | null;
      if (payload?.status === "needs_review") {
        const latest = await getLatestDeletionRequest();
        if (latest) setRequest(latest);
        toast.info(t("profile.deleteStatus.pending"));
        return;
      }
      // Best-effort local sign-out; navigation must still happen if the token
      // is already invalid because the server deleted the auth user.
      try { await supabase.auth.signOut(); } catch { /* session already invalidated */ }
      toast.success(t("profile.deleteRequestSuccess"));
      navigate("/login", { replace: true });
    } catch {
      toast.error(t("profile.deleteRequestFailed"));
    } finally {
      setSubmitting(false);
    }
  };

  const deletionStatusKey = request && ["pending", "processing", "completed", "rejected"].includes(request.status)
    ? `profile.deleteStatus.${request.status}`
    : "profile.deleteStatus.none";

  return (
    <>
      <Card className="glass-card border-blue-400/15">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldAlert className="h-5 w-5 text-blue-300" />{t("profile.accountDataTitle")}</CardTitle>
          <CardDescription>{t("profile.accountDataDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5 lg:grid-cols-2">
          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <h3 className="font-semibold text-white">{t("profile.exportTitle")}</h3>
            <p className="mt-1 min-h-12 text-sm leading-6 text-slate-400">{t("profile.exportDescription")}</p>
            <Button onClick={() => void handleExport()} disabled={exporting} className="mt-4 rounded-xl bg-blue-600 text-white hover:bg-blue-500">
              <Download className="me-2 h-4 w-4" />{exporting ? t("profile.exporting") : t("profile.exportAction")}
            </Button>
          </section>

          <section className="rounded-2xl border border-red-400/15 bg-red-500/[0.035] p-4">
            <h3 className="font-semibold text-white">{t("profile.deleteTitle")}</h3>
            <p className="mt-1 min-h-12 text-sm leading-6 text-slate-400">{t("profile.deleteDescription")}</p>
            <p className="mt-3 text-sm text-slate-300" role="status">
              {loadingRequest ? t("profile.deleteStatus.loading") : t(deletionStatusKey)}
            </p>
            <Button variant="destructive" onClick={() => setDialogOpen(true)} disabled={loadingRequest || submitting || request?.status === "completed"} className="mt-4 rounded-xl">
              <Trash2 className="me-2 h-4 w-4" />{request?.status === "pending" ? t("profile.deletePendingAction") : t("profile.deleteAction")}
            </Button>
          </section>
          <nav aria-label={t("legal.nav.ariaLabel")} className="flex flex-wrap gap-x-5 gap-y-2 border-t border-white/10 pt-4 text-sm lg:col-span-2">
            <Link to="/privacy" className="text-blue-300 transition hover:text-blue-200">{t("legal.nav.privacy")}</Link>
            <Link to="/terms" className="text-blue-300 transition hover:text-blue-200">{t("legal.nav.terms")}</Link>
            <Link to="/support" className="text-blue-300 transition hover:text-blue-200">{t("legal.nav.support")}</Link>
          </nav>
        </CardContent>
      </Card>

      <AlertDialog open={dialogOpen} onOpenChange={(open) => { setDialogOpen(open); if (!open) setConfirmation(""); }}>
        <AlertDialogContent dir={lang === "ar" ? "rtl" : "ltr"}>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("profile.deleteDialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("profile.deleteDialogDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="delete-account-confirmation">{t("profile.deleteConfirmLabel", { keyword: t("profile.deleteConfirmKeyword") })}</Label>
            <Input id="delete-account-confirmation" autoComplete="off" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>{t("common.cancel")}</AlertDialogCancel>
            <Button variant="destructive" onClick={() => void handleDeletionRequest()} disabled={submitting || confirmation !== t("profile.deleteConfirmKeyword")}>
              {submitting ? t("profile.deleteSubmitting") : t("profile.deleteConfirmAction")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
