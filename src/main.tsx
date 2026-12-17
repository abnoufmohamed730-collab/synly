import React from "react";
import ReactDOM from "react-dom/client";
import { toast } from "sonner";
import App from "./App";
import { initSentry } from "./lib/sentry";
import "./index.css";

// Must run before rendering so early bootstrap errors are still captured.
// No-op when VITE_SENTRY_DSN is unset/invalid (local, test, CI).
initSentry();

window.addEventListener("unhandledrejection", (event) => {
  console.error("[app] Unhandled asynchronous error", event.reason);
  toast.error("Something went wrong. Please try again.");
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
