// Must be first: registers PDF.js globally before the viewer component loads.
import "./lib/pdf";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
// PDF.js viewer styles are imported unlayered so they take precedence over Tailwind's base layer.
import "pdfjs-dist/legacy/web/pdf_viewer.css";
import "./styles.css";
import App from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
