import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

const functionName = "cleanup-verification-docs";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey || req.headers.get("Authorization") !== `Bearer ${serviceRoleKey}`) {
    return new Response("Unauthorized", { status: 401, headers: corsHeaders });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: paths, error: queryError } = await supabase.rpc("list_orphan_verification_document_paths");
  if (queryError) {
    console.error(`[${functionName}] failed to list orphan paths`, { message: queryError.message });
    return Response.json({ error: "Could not list orphan documents." }, { status: 500, headers: corsHeaders });
  }

  const orphanPaths = (paths ?? []) as string[];
  let removed = 0;
  for (let offset = 0; offset < orphanPaths.length; offset += 100) {
    const batch = orphanPaths.slice(offset, offset + 100);
    const { error } = await supabase.storage.from("verification-docs").remove(batch);
    if (error) {
      console.error(`[${functionName}] failed to remove storage objects`, { count: batch.length, message: error.message });
      return Response.json({ error: "Could not remove all orphan documents.", removed }, { status: 500, headers: corsHeaders });
    }
    removed += batch.length;
  }

  console.info(`[${functionName}] completed orphan document cleanup`, { removed });
  return Response.json({ removed }, { headers: corsHeaders });
});
