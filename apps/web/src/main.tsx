import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { VideoTool } from "./VideoTool.js";
import "./styles.css";
import { ImageFitTool } from "./ImageFitTool.js";
createRoot(document.getElementById("root")!).render(
  /^\/video\/?$/.test(window.location.pathname) ? (
    <VideoTool />
  ) : /^\/fit\/?$/.test(window.location.pathname) ? (
    <ImageFitTool />
  ) : (
    <App />
  ),
);
