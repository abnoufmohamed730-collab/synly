import { useEffect, useState } from "react";
import { useAuth } from "../context/auth-context-instance";
import { useLanguage } from "../context/language-context-instance";
import { UserProfileForm } from "../components/profile/UserProfileForm";
import { AccountDataPanel } from "../components/profile/AccountDataPanel";
import { fetchProfileSnapshot, savePreferences as savePreferencesToDatabase } from "../services/profile-service";
import { supabase } from "../integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Textarea } from "../components/ui/textarea";
import { Switch } from "../components/ui/switch";
import { Badge } from "../components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Save, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

export function ProfilePage() {
  const { mode } = useAuth();
  return mode === "vendor" ? <VendorProfile /> : <UserProfile />;
}

function UserProfile() {
  return <UserProfileForm />;
}

const serviceTypeOptions = [
  { value: "Mechanical Repair", labelKey: "shops.mechanicalRepair" },
  { value: "Auto Electric", labelKey: "shops.autoElectric" },
  { value: "Spare Parts Shop", labelKey: "shops.spareParts" },
  { value: "Towing/Roadside Assistance", labelKey: "shops.towingRoadside" },
  { value: "Gas Station", labelKey: "shops.gasStation" },
];

function VendorProfile() {
  const { user, updateUser } = useAuth();
  const { t } = useLanguage();
  const [form, setForm] = useState({
    businessName: user?.businessName || "",
    serviceType: user?.serviceType || "",
    location: user?.location || "",
    operatingHours: user?.operatingHours || "",
    email: user?.email || "",
    phone: String(user?.phoneNumbers || ""),
    about: user?.description || "",
  });
  const [radius, setRadius] = useState("25");
  const [notifications, setNotifications] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    let active = true;
    setLoading(true);
    fetchProfileSnapshot(user.id).then((snapshot) => {
      if (!active) return;
      const center = snapshot.serviceCenter;
      setForm({
        businessName: center?.name ?? "",
        serviceType: center?.service_type ?? "",
        location: center?.address ?? (center ? `${center.latitude}, ${center.longitude}` : ""),
        operatingHours: snapshot.hours[0]?.hours_text ?? "",
        email: user.email,
        phone: center?.phone_e164 ?? "",
        about: center?.description ?? "",
      });
      setRadius(String(snapshot.preferences?.alert_radius_km ?? 25));
      setNotifications(snapshot.preferences?.notifications_enabled ?? true);
    }).catch((error: Error) => {
      toast.error(error.message || t("screens.loadBusinessFailed"));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
      }, [user?.id, t]);
    
      const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await updateUser({
        businessName: form.businessName,
        serviceType: form.serviceType,
        description: form.about,
        location: form.location,
        operatingHours: form.operatingHours,
        phoneNumbers: form.phone,
      });
      if (form.email.trim() !== user.email) {
        const callbackUrl = new URL("/auth/callback", window.location.origin).href;
        const { error } = await supabase.auth.updateUser({ email: form.email.trim() }, { emailRedirectTo: callbackUrl });
        if (error) throw error;
        toast.success(t("screens.confirmEmailChange"));
      } else {
        toast.success(t("screens.saveBusinessSuccess"));
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("screens.saveBusinessFailed"));
    } finally {
      setSaving(false);
    }
  };

  const savePreferences = async () => {
    if (!user) return;
    setSaving(true);
    try {
      await savePreferencesToDatabase(user.id, { alertRadius: Number(radius), notificationsEnabled: notifications });
      toast.success(t("common.prefsSaved"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("screens.savePreferencesFailed"));
    } finally {
      setSaving(false);
    }
  };


  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-foreground">{t("profile.businessTitle")}</h1>
        <p className="text-muted-foreground">{loading ? t("screens.loadingBusinessProfile") : t("profile.businessSubtitle")}</p>
      </div>

      <Tabs defaultValue="business" className="space-y-4">
        <TabsList>
          <TabsTrigger value="business">{t("profile.businessInfo")}</TabsTrigger>
          <TabsTrigger value="settings">{t("common.settings")}</TabsTrigger>
        </TabsList>

        <TabsContent value="business" className="space-y-4">
          <Card className="glass-card">
            <CardHeader>
              <CardTitle>{t("profile.businessInfo")}</CardTitle>
              <CardDescription>{t("profile.businessInfoDesc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="businessName">{t("profile.businessName")}</Label>
                  <Input
                    id="businessName"
                    value={form.businessName}
                    onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="serviceType">{t("profile.serviceType")}</Label>
                  <Select value={form.serviceType} onValueChange={(v) => setForm({ ...form, serviceType: v })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {serviceTypeOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>{t(option.labelKey)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="location">{t("common.location")}</Label>
                <Input id="location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="hours">{t("profile.operatingHours")}</Label>
                  <Input id="hours" value={form.operatingHours} onChange={(e) => setForm({ ...form, operatingHours: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="phone">{t("common.phone")}</Label>
                  <Input id="phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="email">{t("common.email")}</Label>
                <Input id="email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>

              <div className="space-y-2">
                <Label htmlFor="about">{t("profile.about")}</Label>
                <Textarea id="about" value={form.about} onChange={(e) => setForm({ ...form, about: e.target.value })} rows={3} />
              </div>

              <Button
                disabled={loading || saving}
                onClick={handleSave}
                className="bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] hover:from-[#E2FF5A] hover:to-[#D6F24A] text-[#090A0B]"
              >
                <Save className="h-4 w-4 me-2" />
                {saving ? t("screens.saving") : t("common.saveChanges")}
              </Button>
            </CardContent>
          </Card>

          <Card className="glass-card">
            <CardHeader>
              <CardTitle>{t("profile.verification")}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-green-500/10 text-green-700 dark:bg-green-500/20 dark:text-green-400">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-medium text-foreground">{user?.verified ? t("profile.verified") : t("screens.verificationPending")}</p>
                  <p className="text-sm text-muted-foreground">{user?.verified ? t("profile.verifiedDesc") : t("screens.awaitingReview")}</p>
                </div>
                <Badge className={`ml-auto border ${user?.verified ? "bg-green-500/10 text-green-700 border-green-500/30 dark:bg-green-500/20 dark:text-green-400" : "bg-amber-500/10 text-amber-700 border-amber-500/30 dark:bg-amber-500/20 dark:text-amber-300"}`} variant="outline">
                  {user?.verified ? t("screens.verifiedBadge") : t("screens.pendingReview")}
                </Badge>
              </div>
            </CardContent>
          </Card>
        </TabsContent>


        <TabsContent value="settings" className="space-y-4">
          <Card className="glass-card">
            <CardHeader>
              <CardTitle>{t("common.alertRadius")}</CardTitle>
              <CardDescription>{t("screens.alertRadiusDesc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label>{t("common.distanceRadius")}</Label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="1"
                    max="50"
                    value={radius}
                    onChange={(e) => setRadius(e.target.value)}
                    className="flex-1 accent-[#D8F338]"
                  />
                  <span className="text-sm font-medium text-foreground w-16">{radius} {t("common.km")}</span>
                </div>
                <p className="text-xs text-muted-foreground">{t("common.customerAlerts", { radius })}</p>
              </div>
              <Button
                disabled={loading || saving}
                onClick={savePreferences}
                className="bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] hover:from-[#E2FF5A] hover:to-[#D6F24A] text-[#090A0B]"
              >
                <Save className="h-4 w-4 me-2" />
                {saving ? t("screens.saving") : t("common.saveRadius")}
              </Button>
            </CardContent>
          </Card>

          <Card className="glass-card">
            <CardHeader>
              <CardTitle>{t("common.notifications")}</CardTitle>
              <CardDescription>{t("profile.notificationsDesc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-foreground">{t("common.pushNotifications")}</p>
                  <p className="text-xs text-muted-foreground">{t("screens.pushDesc")}</p>
                </div>
                <Switch checked={notifications} onCheckedChange={setNotifications} />
              </div>
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-foreground">{t("common.emailNotifications")}</p>
                  <p className="text-xs text-muted-foreground">{t("profile.getUpdates")}</p>
                </div>
                <Switch checked={notifications} onCheckedChange={setNotifications} />
              </div>
              <Button
                disabled={loading || saving}
                onClick={savePreferences}
                className="bg-gradient-to-r from-[#D8F338] to-[#C8EE2B] hover:from-[#E2FF5A] hover:to-[#D6F24A] text-[#090A0B]"
              >
                <Save className="h-4 w-4 me-2" />
                {saving ? t("screens.saving") : t("common.savePreferences")}
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <AccountDataPanel />

    </div>
  );
}