import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "../integrations/supabase/client";
import { useLanguage } from "../context/language-context";

export function AuthCallbackPage() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const [error, setError] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const description = params.get("error_description");
    const errorCode = params.get("error");
    if (description || errorCode) {
      setError(description ?? "Sign-in could not be completed.");
      return;
    }

    let active = true;
    let redirected = false;

    const redirectForSession = async (session: Session | null) => {
      if (!session || !active || redirected) return;
      const { data, error } = await supabase
        .from("profiles")
        .select("role")
        .eq("user_id", session.user.id)
        .single();

      if (error) {
        setError(error.message);
        return;
      }
      if (!data) {
        setError("Unable to load your profile.");
        return;
      }

      redirected = true;
      const destination = data.role === "admin" ? "/admin/verification" : data.role === "vendor" ? "/dashboard/verification" : "/user";
      navigate(destination, { replace: true });
    };

    // Handle the session that Supabase exchanges from the OAuth/email code
    // before the auth-state listener attaches.
    void supabase.auth.getSession().then(({ data }) => {
      void redirectForSession(data.session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      void redirectForSession(session);
    });

    return () => { active = false; subscription.unsubscribe(); };
  }, [navigate]);

  return (
    <main className="min-h-screen bg-[#090A0F] text-white flex items-center justify-center p-6">
      <div className="glass-card max-w-md rounded-3xl border border-white/10 p-8 text-center">
        <h1 className="text-2xl font-bold">{error ? t("ops.callbackError") : t("ops.accountCallback")}</h1>
        <p className="mt-3 text-sm text-slate-300">
          {error || t("ops.callbackWait")}
        </p>
        {error && <Link to="/login" className="mt-5 inline-block font-semibold text-orange-300 hover:text-orange-200">{t("ops.returnSignIn")}</Link>}
      </div>
    </main>
  );
}