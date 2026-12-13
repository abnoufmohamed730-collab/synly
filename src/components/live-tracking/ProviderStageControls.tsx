import type { ServiceRequest } from "../../services/request-service";
import { LiveTrackingPanel } from "./LiveTrackingPanel";
import { useLanguage } from "../../context/language-context-instance";

export interface ProviderStageControlsProps {
  request: ServiceRequest;
  centerId: string | null;
  onUpdate?: () => void;
  onClose?: () => void;
}

/**
 * Provider-facing adapter. The full guarded workflow (start, complete with PIN,
 * cancel with reason/note, live location sharing, chat, activity and map) is in
 * LiveTrackingPanel; this checks centre assignment and supplies the refresh hook.
 */
export function ProviderStageControls({ request, centerId, onUpdate, onClose }: ProviderStageControlsProps) {
  const { lang } = useLanguage();
  const isAssigned = Boolean(centerId) && request.assigned_center_id === centerId;

  if (!isAssigned) {
    return (
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-sm text-muted-foreground">
        {lang === "ar"
          ? "هذا الطلب غير مخصص لمركزك، ولا يمكنك إدارة إجراءاته."
          : "This request is not assigned to your centre, so you cannot manage it."}
      </div>
    );
  }

  return (
    <LiveTrackingPanel
      entityId={request.id}
      role="provider"
      onClose={() => {
        onUpdate?.();
        onClose?.();
      }}
      onReordered={() => onUpdate?.()}
    />
  );
}