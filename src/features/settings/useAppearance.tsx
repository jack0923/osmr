import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { listSystemFonts } from "../../api/commands";
import { errorMessage } from "../../lib/errors";
import type { SystemFontFamily } from "../../types/ipc";
import {
  applyFontStacks,
  applyTheme,
  buildFontStacks,
  DEFAULT_APPEARANCE,
  loadAppearance,
  NOTICE_SAVE_FAILED,
  saveAppearance,
  validateSystemFontAvailability,
  type AppearanceSettings,
  type FontRef,
  type FontStacks,
  type ThemeMode,
} from "./appearance";
import {
  buildFontOptions,
  findFontOption,
  type FontOption,
} from "./fonts";

export type FontCatalogStatus = "idle" | "loading" | "ready" | "error";

export interface AppearanceContextValue {
  settings: AppearanceSettings;
  stacks: FontStacks;
  options: FontOption[];
  status: FontCatalogStatus;
  error: string | null;
  notice: string | null;
  setChinese: (ref: FontRef) => void;
  setLatin: (ref: FontRef) => void;
  setTheme: (mode: ThemeMode) => void;
  reset: () => void;
  retryFonts: () => void;
  clearNotice: () => void;
  isFontAvailable: (ref: FontRef) => boolean;
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null);

function defaultSettings(): AppearanceSettings {
  return {
    version: 1,
    chinese: { ...DEFAULT_APPEARANCE.chinese },
    latin: { ...DEFAULT_APPEARANCE.latin },
    theme: DEFAULT_APPEARANCE.theme,
  };
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [initial] = useState(() => loadAppearance());
  const [settings, setSettings] = useState<AppearanceSettings>(initial.settings);
  const [systemFonts, setSystemFonts] = useState<SystemFontFamily[]>([]);
  const [status, setStatus] = useState<FontCatalogStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(initial.notice);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const options = useMemo(
    () => buildFontOptions(systemFonts),
    [systemFonts],
  );
  const stacks = useMemo(
    () => buildFontStacks(settings, systemFonts),
    [settings, systemFonts],
  );

  useLayoutEffect(() => {
    applyFontStacks(stacks);
  }, [stacks]);

  useLayoutEffect(() => {
    applyTheme(settings.theme);
  }, [settings.theme]);

  const commit = useCallback(
    (next: AppearanceSettings, clearNotice = false) => {
      settingsRef.current = next;
      setSettings(next);
      if (saveAppearance(next)) {
        if (clearNotice) setNotice(null);
      } else {
        setNotice(NOTICE_SAVE_FAILED);
      }
    },
    [],
  );

  const setChinese = useCallback(
    (ref: FontRef) => {
      commit({ ...settingsRef.current, chinese: ref });
    },
    [commit],
  );

  const setLatin = useCallback(
    (ref: FontRef) => {
      commit({ ...settingsRef.current, latin: ref });
    },
    [commit],
  );

  const setTheme = useCallback(
    (mode: ThemeMode) => {
      commit({ ...settingsRef.current, theme: mode });
    },
    [commit],
  );

  const reset = useCallback(() => {
    commit(defaultSettings(), true);
  }, [commit]);

  const loadFonts = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const fonts = await listSystemFonts();
      if (fonts.length === 0) {
        setStatus("error");
        setError("未找到可用的系统字体。");
        return;
      }
      setSystemFonts(fonts);
      setStatus("ready");

      const checked = validateSystemFontAvailability(
        settingsRef.current,
        fonts,
      );
      if (checked.notice) {
        settingsRef.current = checked.settings;
        setSettings(checked.settings);
        if (!saveAppearance(checked.settings)) {
          setNotice(NOTICE_SAVE_FAILED);
        } else {
          setNotice(checked.notice);
        }
      }
    } catch (reason) {
      setStatus("error");
      setError(errorMessage(reason));
    }
  }, []);

  useEffect(() => {
    void loadFonts();
  }, [loadFonts]);

  const clearNotice = useCallback(() => setNotice(null), []);

  const isFontAvailable = useCallback(
    (ref: FontRef): boolean => {
      if (ref.source === "bundled") return true;
      return findFontOption(options, ref) !== undefined;
    },
    [options],
  );

  const value = useMemo<AppearanceContextValue>(
    () => ({
      settings,
      stacks,
      options,
      status,
      error,
      notice,
      setChinese,
      setLatin,
      setTheme,
      reset,
      retryFonts: () => void loadFonts(),
      clearNotice,
      isFontAvailable,
    }),
    [
      settings,
      stacks,
      options,
      status,
      error,
      notice,
      setChinese,
      setLatin,
      setTheme,
      reset,
      loadFonts,
      clearNotice,
      isFontAvailable,
    ],
  );

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

// The provider and its hook intentionally live together; fast refresh is not
// used for this module during development.
// eslint-disable-next-line react-refresh/only-export-components
export function useAppearance(): AppearanceContextValue {
  const value = useContext(AppearanceContext);
  if (!value) {
    throw new Error("useAppearance must be used inside AppearanceProvider");
  }
  return value;
}
