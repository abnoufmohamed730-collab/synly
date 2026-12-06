import { supabase } from "../integrations/supabase/client";

type Row = Record<string, unknown>;

const warnings: string[] = [];

/**
 * Resolve the authenticated user from the session. These functions never accept
 * a user id from the caller, so a client cannot request another user's data
 * (no IDOR / parameter tampering).
 */
async function currentUserId(): Promise<string> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Your session could not be verified.");
  return data.user.id;
}

async function readOr<T>(
  query: PromiseLike<{ data: T | null; error: { message: string } | null }>,
  fallback: T,
  label: string,
): Promise<T> {
  try {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data ?? fallback) as T;
  } catch (error) {
    // A single unavailable/optional table must never break the whole export.
    warnings.push(`${label}: ${error instanceof Error ? error.message : "unavailable"}`);
    return fallback;
  }
}

export async function exportAccountData() {
  warnings.length = 0;

  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) throw new Error("Your session could not be verified.");
  const userId = user.id;

  const [profile, preferences, vehicles, emergencyContacts, requests, customerOrders, supportRequests, verificationDocuments, notifications, center, deletionRequests] = await Promise.all([
    readOr(supabase.from("profiles").select("user_id,role,display_name,phone_e164,locale,created_at,updated_at").eq("user_id", userId).maybeSingle(), null as Row | null, "profiles"),
    readOr(supabase.from("user_preferences").select("alert_radius_km,notifications_enabled").eq("user_id", userId).maybeSingle(), null as Row | null, "user_preferences"),
    readOr(supabase.from("vehicles").select("id,make,model,year,plate_number,transmission,fuel_type,created_at,updated_at").eq("owner_id", userId).order("created_at"), [] as Row[], "vehicles"),
    readOr(supabase.from("emergency_contacts").select("id,name,phone_e164,created_at").eq("owner_id", userId).order("created_at"), [] as Row[], "emergency_contacts"),
    readOr(supabase.from("service_requests").select("id,request_type,urgency,status,description,latitude,longitude,address,scheduled_at,assigned_center_id,created_at,updated_at").eq("customer_id", userId).order("created_at", { ascending: false }), [] as Row[], "service_requests"),
    readOr(supabase.from("orders").select("id,status,total,service_center_id,created_at,updated_at").eq("customer_id", userId).order("created_at", { ascending: false }), [] as Row[], "orders"),
    readOr(supabase.from("support_requests").select("id,category,subject,message,status,created_at").eq("user_id", userId).order("created_at", { ascending: false }), [] as Row[], "support_requests"),
    readOr(supabase.from("verification_documents").select("id,doc_type,storage_path,status,notes,created_at,reviewed_at").eq("user_id", userId).order("created_at", { ascending: false }), [] as Row[], "verification_documents"),
    readOr(supabase.from("notifications").select("id,event_type,title,message,entity_type,entity_id,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false }), [] as Row[], "notifications"),
    readOr(supabase.from("service_centers").select("id,name,description,service_type,phone_e164,emergency_phone_e164,latitude,longitude,address,is_online,verification_status,created_at,updated_at").eq("owner_id", userId).maybeSingle(), null as Row | null, "service_centers"),
    readOr(supabase.from("account_deletion_requests").select("id,status,created_at,completed_at").eq("user_id", userId).order("created_at", { ascending: false }), [] as Row[], "account_deletion_requests"),
  ]);

  const documentsWithFiles = await Promise.all((verificationDocuments as Row[]).map(async (document) => {
    const path = document.storage_path;
    if (typeof path !== "string") return { ...document, fileDataUrl: null, storageError: "missing_path" as const };
    try {
      const { data: file, error } = await supabase.storage.from("verification-docs").download(path);
      if (error || !file) throw new Error(error?.message ?? "A verification document could not be downloaded.");
      const fileDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("A verification document could not be read."));
        reader.onerror = () => reject(new Error("A verification document could not be read."));
        reader.readAsDataURL(file);
      });
      return { ...document, fileDataUrl, storageError: null as string | null };
    } catch {
      // Never fail the whole export because one optional file is unavailable.
      return { ...document, fileDataUrl: null, storageError: "unavailable" as const };
    }
  }));

  const centerId = typeof center?.id === "string" ? center.id : null;
  const [centerHours, paymentMethods, socialLinks, catalogItems, centerOrders, vendorOffers] = centerId
    ? await Promise.all([
        readOr(supabase.from("service_center_hours").select("weekday,hours_text").eq("service_center_id", centerId).order("weekday"), [] as Row[], "service_center_hours"),
        readOr(supabase.from("service_center_payment_methods").select("method").eq("service_center_id", centerId), [] as Row[], "service_center_payment_methods"),
        readOr(supabase.from("service_center_social_links").select("platform,url").eq("service_center_id", centerId), [] as Row[], "service_center_social_links"),
        readOr(supabase.from("catalog_items").select("id,item_type,name,description,price,stock,unit,is_active,created_at,updated_at").eq("service_center_id", centerId).order("created_at", { ascending: false }), [] as Row[], "catalog_items"),
        readOr(supabase.from("orders").select("id,status,total,service_center_id,created_at,updated_at").eq("service_center_id", centerId).order("created_at", { ascending: false }), [] as Row[], "center_orders"),
        readOr(supabase.from("request_offers").select("id,request_id,price,currency,message,estimated_arrival_minutes,status,created_at").eq("service_center_id", centerId).order("created_at", { ascending: false }), [] as Row[], "vendor_offers"),
      ])
    : [[] as Row[], [] as Row[], [] as Row[], [] as Row[], [] as Row[], [] as Row[]];

  const customerOrderRows = customerOrders as Row[];
  const centerOrderRows = centerOrders as Row[];
  const allOrderIds = [...new Set([...customerOrderRows, ...centerOrderRows].map((order) => order.id).filter((id): id is string => typeof id === "string"))];
  const customerRequestIds = (requests as Row[]).map((request) => request.id).filter((id): id is string => typeof id === "string");
  const [orderItems, customerOffers] = await Promise.all([
    allOrderIds.length
      ? readOr(supabase.from("order_items").select("id,order_id,catalog_item_id,name_snapshot,unit_price,quantity,line_total,created_at").in("order_id", allOrderIds).order("created_at"), [] as Row[], "order_items")
      : Promise.resolve([] as Row[]),
    customerRequestIds.length
      ? readOr(supabase.from("request_offers").select("id,request_id,service_center_id,price,currency,message,estimated_arrival_minutes,status,created_at").in("request_id", customerRequestIds).order("created_at", { ascending: false }), [] as Row[], "customer_offers")
      : Promise.resolve([] as Row[]),
  ]);

  const allOrders = [...new Map([...customerOrderRows, ...centerOrderRows].map((order) => [String(order.id), order] as const)).values()];

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    account: { id: userId, email: user.email ?? null, createdAt: user.created_at },
    profile,
    preferences,
    vehicles,
    emergencyContacts,
    serviceRequests: requests,
    serviceRequestOffers: customerOffers,
    orders: allOrders,
    orderItems,
    supportRequests,
    verificationDocuments: documentsWithFiles,
    notifications,
    serviceCenter: center ? { ...center, hours: centerHours, paymentMethods, socialLinks } : null,
    catalogItems,
    serviceCenterOrders: centerOrders,
    serviceCenterOffers: vendorOffers,
    deletionRequests,
    warnings,
  };
}

export async function requestAccountDeletion() {
  const userId = await currentUserId();

  const { data, error } = await supabase
    .from("account_deletion_requests")
    .insert({ user_id: userId, status: "pending" })
    .select("id,status,created_at")
    .single();

  if (!error) return data;
  if (error.code === "23505") {
    const { data: existing, error: existingError } = await supabase
      .from("account_deletion_requests")
      .select("id,status,created_at")
      .eq("user_id", userId)
      .eq("status", "pending")
      .maybeSingle();
    if (!existingError && existing) return existing;
  }
  throw new Error(error.message);
}

export type AccountDeletionRequest = { id: string; status: string; created_at: string };

export async function getLatestDeletionRequest(): Promise<AccountDeletionRequest | null> {
  const userId = await currentUserId();
  const { data, error } = await supabase
    .from("account_deletion_requests")
    .select("id,status,created_at")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data;
}
