import React from "react";
import ReactDOM from "react-dom/client";
import { LucideProvider } from "lucide-react";
import App from "./App";
import {
  applyFontStacks,
  buildFontStacks,
  loadAppearance,
} from "./features/settings/appearance";
import { AppearanceProvider } from "./features/settings/useAppearance";
import { ReadingWidthProvider } from "./features/settings/useReadingWidth";
import { installNativeContextMenuGuard } from "./lib/context-menu";
import "./styles/index.css";

// 原生右键菜单全局屏蔽:应用内右键行为一律由自有菜单体系提供。
installNativeContextMenuGuard();

// Apply saved fonts before the first React paint so a custom choice does not
// briefly flash the default font.
const initialAppearance = loadAppearance();
applyFontStacks(buildFontStacks(initialAppearance.settings, []));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <LucideProvider size={16} absoluteStrokeWidth>
      <AppearanceProvider>
        <ReadingWidthProvider>
          <App />
        </ReadingWidthProvider>
      </AppearanceProvider>
    </LucideProvider>
  </React.StrictMode>,
);
