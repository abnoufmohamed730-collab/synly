import type { ServiceRequest } from "../../services/request-service";
import { LiveTrackingPanel } from "./LiveTrackingPanel";

export interface OrderTrackingPanelProps {
  request: ServiceRequest;
  onClose?: () => void;
  onUpdate?: () => void;
}

/**
 * Customer-facing adapter kept for the existing page call site. All live data,
 * stage controls, chat, PIN handling and post-completion actions live in
 * LiveTrackingPanel; this only supplies the request id and refresh hook.
 */
export function OrderTrackingPanel({ request, onClose, onUpdate }: OrderTrackingPanelProps) {
  return (
    <LiveTrackingPanel
      entityId={request.id}
      role="customer"
      onClose={() => {
        onUpdate?.();
        onClose?.();
      }}
      onReordered={() => onUpdate?.()}
    />
  );
}