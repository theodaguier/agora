import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@/lib/theme";
import "./index.css";
import { Connect } from "./Connect";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Connect />
  </StrictMode>,
);
