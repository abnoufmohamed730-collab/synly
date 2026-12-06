import { supabase } from "../integrations/supabase/client";

async function read<T>(query: PromiseLike<{ data: T | null; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data as T;
}

export async function exportAccountData(userId: string) {
  const { data: authResult, error: authError } = await supabase.auth.getUser();
  if (authError || !authResult.user || authResult.user.id !== userId) throw new Error("Your session could not be verified.");

  const [profile, preferences, vehicles, emergencyContacts, requests, customerOrders, supportRequests, verificationDocuments, notifications, center, deletionRequests] = await Promise.all([
    read<Record<string, unknown> | null>(supabase.from("profiles").select("user_id,role,display_name,phone_e164,locale,created_at,updated_at").eq("user_id", userId).maybeSingle()),
    read<Record<string, unknown> | null>(supabase.from("user_preferences").select("locale,alert_radius_km,notifications_enabled").eq("user_id", userId).maybeSingle()),
    read<Record<string, unknown>[]>(supabase.from("vehicles").select("id,make,model,year,plate_number,transmission,fuel_type,created_at,updated_at").eq("owner_id", userId).order("created_at")),
    read<Record<string, unknown>[]>(supabase.from("emergency_contacts").select("id,name,phone_e164,relationship,created_at").eq("owner_id", userId).order("created_at")),
    read<Record<string, unknown>[]>(supabase.from("service_requests").select("id,request_type,urgency,status,description,latitude,longitude,address,scheduled_at,assigned_center_id,created_at,updated_at").eq("customer_id", userId).order("created_at", { ascending: false })),
    read<Record<string, unknown>[]>(supabase.from("orders").select("id,status,subtotal,total,payment_method,service_center_id,created_at,updated_at").eq("customer_id", userId).order("created_at", { ascending: false })),
    read<Record<string, unknown>[]>(supabase.from("support_requests").select("id,category,subject,message,status,created_at").eq("user_id", userId).order("created_at", { ascending: false })),
    read<Record<string, unknown>[]>(supabase.from("verification_documents").select("id,doc_type,storage_path,status,notes,created_at,reviewed_at").eq("user_id", userId).order("created_at", { ascending: false })),
    read<Record<string, unknown>[]>(supabase.from("notifications").select("id,event_type,title,message,entity_type,entity_id,read_at,created_at").eq("user_id", userId).order("created_at", { ascending: false })),
    read<Record<string, unknown> | null>(supabase.from("service_centers").select("id,name,description,service_type,phone_e164,emergency_phone_e164,latitude,longitude,address,timezone,is_online,verification_status,created_at,updated_at").eq("owner_id", userId).maybeSingle()),
    read<Record<string, unknown>[]>(supabase.from("account_deletion_requests").select("id,status,created_at,completed_at").eq("user_id", userId).order("created_at", { ascending: false })),
  ]);

  const documentsWithFiles = await Promise.all(verificationDocuments.map(async (document) => {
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
        read<Record<string, unknown>[]>(supabase.from("service_center_hours").select("weekday,hours_text,opens_at,closes_at,is_active,is_closed").eq("service_center_id", centerId).order("weekday")),
        read<Record<string, unknown>[]>(supabase.from("service_center_payment_methods").select("method").eq("service_center_id", centerId)),
        read<Record<string, unknown>[]>(supabase.from("service_center_social_links").select("platform,url").eq("service_center_id", centerId)),
        read<Record<string, unknown>[]>(supabase.from("catalog_items").select("id,item_type,name,description,price,stock,unit,is_active,created_at,updated_at").eq("service_center_id", centerId).order("created_at", { ascending: false })),
        read<Record<string, unknown>[]>(supabase.from("orders").select("id,status,subtotal,total,payment_method,service_center_id,created_at,updated_at").eq("service_center_id", centerId).order("created_at", { ascending: false })),
        read<Record<string, unknown>[]>(supabase.from("request_offers").select("id,request_id,price,currency,message,estimated_arrival_minutes,status,created_at,updated_at").eq("service_center_id", centerId).order("created_at", { ascending: false })),
      ])
    : [[], [], [], [], [], []];

  const allOrderIds = [...new Set([...customerOrders, ...centerOrders].map((order) => order.id).filter((id): id is string => typeof id === "string"))];
  const customerRequestIds = requests.map((request) => request.id).filter((id): id is string => typeof id === "string");
  const [orderItems, customerOffers] = await Promise.all([
    allOrderIds.length
      ? read<Record<string, unknown>[]>(supabase.from("order_items").select("id,order_id,catalog_item_id,name_snapshot,item_type,unit_price,quantity,line_total,created_at").in("order_id", allOrderIds).order("created_at"))
      : Promise.resolve([] as Record<string, unknown>[]),
    customerRequestIds.length
      ? read<Record<string, unknown>[]>(supabase.from("request_offers").select("id,request_id,service_center_id,price,currency,message,estimated_arrival_minutes,status,created_at,updated_at").in("request_id", customerRequestIds).order("created_at", { ascending: false }))
      : Promise.resolve([] as Record<string, unknown>[]),
  ]);

  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    account: { id: authResult.user.id, email: authResult.user.email ?? null, createdAt: authResult.user.created_at },
    profile,
    preferences,
    vehicles,
    emergencyContacts,
    serviceRequests: requests,
    serviceRequestOffers: customerOffers,
    orders: [...new Map([...customerOrders, ...centerOrders].map((order) => [String(order.id), order] as const)).values()],
    orderItems,
    supportRequests,
    verificationDocuments: documentsWithFiles,
    notifications,
    serviceCenter: center ? { ...center, hours: centerHours, paymentMethods, socialLinks } : null,
    catalogItems,
    serviceCenterOrders: centerOrders,
    serviceCenterOffers: vendorOffers,
    deletionRequests,
  };
}

export async function requestAccountDeletion(userId: string) {
  const { data: authResult, error: authError } = await supabase.auth.getUser();
  if (authError || !authResult.user || authResult.user.id !== userId) throw new Error("Your session could not be verified.");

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

export async function getLatestDeletionRequest(userId: string): Promise<AccountDeletionRequest | null> {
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
