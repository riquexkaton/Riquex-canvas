import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ReactFlowProvider } from "@xyflow/react";
import { MotionConfig } from "motion/react";
import App from "./App";
import { M3_SPRING_SPATIAL } from "./lib/motion";
import "./index.css";

class CanvasErrorBoundary extends Component<
  { children: ReactNode },
  { error: string | null }
> {
  state = { error: null as string | null };

  static getDerivedStateFromError(err: unknown) {
    return {
      error: err instanceof Error ? `${err.message}\n${err.stack || ""}` : String(err)
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[Riquex Canvas] React error:", error, info);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            padding: 24,
            background: "#0d0d0f",
            color: "#fca5a5",
            fontFamily: "monospace",
            fontSize: 12,
            whiteSpace: "pre-wrap"
          }}
        >
          <h2 style={{ color: "#ef6461", marginBottom: 8 }}>
            Riquex Canvas — Error de renderizado
          </h2>
          {this.state.error}
        </div>
      );
    }
    return this.props.children;
  }
}

window.addEventListener("error", (evt) => {
  console.error("[Riquex Canvas] Global error:", evt.error || evt.message);
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <CanvasErrorBoundary>
      <MotionConfig reducedMotion="user" transition={M3_SPRING_SPATIAL}>
        <ReactFlowProvider>
          <App />
        </ReactFlowProvider>
      </MotionConfig>
    </CanvasErrorBoundary>
  </StrictMode>
);
