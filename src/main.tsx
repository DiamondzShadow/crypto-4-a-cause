import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";
import { ErrorBoundary } from "./components/ErrorBoundary";

// Global error surfacing to help diagnose blank-screen issues on Safari/mobile.
if (typeof window !== "undefined") {
  window.addEventListener("error", (e) => {
    console.error("window.error:", e.message, e.error);
  });
  window.addEventListener("unhandledrejection", (e) => {
    console.error("unhandledrejection:", (e as PromiseRejectionEvent).reason);
  });
}

createRoot(document.getElementById("root")!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
