import { supabase } from "../integrations/supabase/client";

export interface AuthUser {
  id: string;
  email?: string;
}

/**
 * Single source of truth for "who is signed in?". Every authorized read goes
 * through here so the app layer never trusts a caller-supplied user id.
 * Throws an explicit authorization error when there is no verified session.
 */
export async function getAuthenticatedUser(): Promise<AuthUser> {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) throw new Error("Unauthorized: your session could not be verified.");
  return data.user as AuthUser;
}

/** Returns the profile role for a user, or null when no profile row exists. */
export async function getRole(userId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from("profiles")
    .select("role")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as { role?: string } | null)?.role ?? null;
}

/** Throws unless the user's profile role is one of `allowedRoles`. */
export async function requireProfileRole(userId: string, allowedRoles: readonly string[]): Promise<string> {
  const role = await getRole(userId);
  if (!role) throw new Error("Forbidden: your profile could not be loaded.");
  if (!allowedRoles.includes(role)) throw new Error("Forbidden: you do not have permission to perform this action.");
  return role;
}

/** True when the given user owns the service center. */
export async function isServiceCenterOwner(centerId: string | null, userId: string): Promise<boolean> {
  if (!centerId) return false;
  const { data, error } = await supabase
    .from("service_centers")
    .select("owner_id")
    .eq("id", centerId)
    .maybeSingle();
  if (error || !data) return false;
  return (data as { owner_id?: string }).owner_id === userId;
}