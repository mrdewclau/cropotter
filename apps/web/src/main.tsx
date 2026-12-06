import { createRoot } from "react-dom/client";
import { lazy, Suspense } from "react";
import { App } from "./App.js";
import { VideoTool } from "./VideoTool.js";
import "./styles.css";
import { ImageFitTool } from "./ImageFitTool.js";
const AudioTool = lazy(() => import("./AudioTool.js"));
createRoot(document.getElementById("root")!).render(
  /^\/audio\/?$/.test(window.location.pathname) ? (
    <Suspense fallback={null}>
      <AudioTool />
    </Suspense>
  ) : /^\/video\/?$/.test(window.location.pathname) ? (
    <VideoTool />
  ) : /^\/fit\/?$/.test(window.location.pathname) ? (
    <ImageFitTool />
  ) : (
    <App />
  ),
);
