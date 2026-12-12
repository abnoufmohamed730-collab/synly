import { serve } from "https://deno.land/std@0.224.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const functionName = "cleanup-verification-docs";
// Server-only scheduled cleanup (invoked with the service-role key). No browser
// CORS/preflight is emitted or needed; the service-role key in the Authorization
// header remains the sole auth mechanism (unchanged).
const jsonHeaders = { "Content-Type": "application/json" };

serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: jsonHeaders });

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey || req.headers.get("Authorization") !== `Bearer ${serviceRoleKey}`) {
    return new Response("Unauthorized", { status: 401, headers: jsonHeaders });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: paths, error: queryError } = await supabase.rpc("list_orphan_verification_document_paths");
  if (queryError) {
    console.error(`[${functionName}] failed to list orphan paths`, { message: queryError.message });
    return new Response(JSON.stringify({ error: "Could not list orphan documents." }), { status: 500, headers: jsonHeaders });
  }

  const orphanPaths = (paths ?? []) as string[];
  let removed = 0;
  for (let offset = 0; offset < orphanPaths.length; offset += 100) {
    const batch = orphanPaths.slice(offset, offset + 100);
    const { error } = await supabase.storage.from("verification-docs").remove(batch);
    if (error) {
      console.error(`[${functionName}] failed to remove storage objects`, { count: batch.length, message: error.message });
      return new Response(JSON.stringify({ error: "Could not remove all orphan documents.", removed }), { status: 500, headers: jsonHeaders });
    }
    removed += batch.length;
  }

  console.info(`[${functionName}] completed orphan document cleanup`, { removed });
  return new Response(JSON.stringify({ removed }), { headers: jsonHeaders });
});
