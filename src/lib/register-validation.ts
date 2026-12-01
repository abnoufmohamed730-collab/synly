import type { RegisterFormData } from "../types/register";
import type { Role } from "../context/auth-types";
import { isPasswordPolicyValid } from "./password-policy";
import { normalizeE164 } from "./phone";

export function validateRegisterStep(
  step: number,
  role: Role | null,
  data: RegisterFormData,
  t: (key: string) => string
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (step === 0 && !role) errors.role = t("register.errorRole");
  if (step === 1) {
    if (!data.username.trim()) errors.username = t("register.errorRequired");
    if (!data.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) errors.email = t("register.errorEmail");
    if (!isPasswordPolicyValid(data.password)) errors.password = t("register.errorPassword");
    if (!normalizeE164(data.phone)) errors.phone = t("register.errorPhone");
  }
  if (step === 2 && role === "user") {
    if (!data.carModel.trim()) errors.carModel = t("register.errorRequired");
    if (!data.plateNumber.trim()) errors.plateNumber = t("register.errorRequired");
    if (!data.year) errors.year = t("register.errorRequired");
    if (!data.transmission) errors.transmission = t("register.errorRequired");
    if (!data.fuelType) errors.fuelType = t("register.errorRequired");
    if (!data.emergencyName.trim()) errors.emergencyName = t("register.errorRequired");
    if (!normalizeE164(data.emergencyPhone)) errors.emergencyPhone = t("register.errorPhone");
  }
  if (step === 2 && role === "vendor") {
    if (!data.businessName.trim()) errors.businessName = t("register.errorRequired");
    if (!data.serviceType) errors.serviceType = t("register.errorRequired");
    if (!normalizeE164(data.phoneNumbers.split(/[;,]/)[0] ?? "")) errors.phoneNumbers = t("register.errorPhone");
    if (!normalizeE164(data.emergencyLine)) errors.emergencyLine = t("register.errorPhone");
    if (!data.coordinates) errors.coordinates = t("register.errorRequired");
    if (!data.workingHours.trim()) errors.workingHours = t("register.errorRequired");
    if (data.paymentMethodsSelected.length === 0) errors.paymentMethods = t("register.errorRequired");
  }
  return errors;
}
