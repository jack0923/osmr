import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import {
  applyFontStacks,
  buildFontStacks,
  loadAppearance,
} from "./features/settings/appearance";
import { AppearanceProvider } from "./features/settings/useAppearance";
import { ReadingWidthProvider } from "./features/settings/useReadingWidth";
import { ChatDialogProvider } from "./features/chat/ChatDialogContext";
import { installNativeContextMenuGuard } from "./lib/context-menu";
import "./styles/app.css";

// 原生右键菜单全局屏蔽:应用内右键行为一律由自有菜单体系提供。
installNativeContextMenuGuard();

// Apply saved fonts before the first React paint so a custom choice does not
// briefly flash the default font.
const initialAppearance = loadAppearance();
applyFontStacks(buildFontStacks(initialAppearance.settings, []));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <AppearanceProvider>
      <ReadingWidthProvider>
        <ChatDialogProvider>
          <App />
        </ChatDialogProvider>
      </ReadingWidthProvider>
    </AppearanceProvider>
  </React.StrictMode>,
);
