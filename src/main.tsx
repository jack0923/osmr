import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import {
  applyFontStacks,
  buildFontStacks,
  loadAppearance,
} from "./features/settings/appearance";
import { AppearanceProvider } from "./features/settings/useAppearance";
import "./styles/app.css";

// Apply saved fonts before the first React paint so a custom choice does not
// briefly flash the default font.
const initialAppearance = loadAppearance();
applyFontStacks(buildFontStacks(initialAppearance.settings, []));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppearanceProvider>
      <App />
    </AppearanceProvider>
  </React.StrictMode>,
);
