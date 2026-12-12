import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { loadReadingWidth, saveReadingWidth, type ReadingWidth } from "./readingWidth";

export interface ReadingWidthContextValue {
  width: ReadingWidth;
  setWidth: (width: ReadingWidth) => void;
}

const ReadingWidthContext = createContext<ReadingWidthContextValue | null>(null);

/**
 * 应用级阅读宽度偏好。Provider 挂在应用根部，使关闭文档、切换工作区导致
 * 阅读视图卸载重挂时仍保持本次会话的选择；写入失败只影响下次启动。
 */
export function ReadingWidthProvider({ children }: { children: ReactNode }) {
  const [width, setWidthState] = useState<ReadingWidth>(() => loadReadingWidth());
  const widthRef = useRef(width);
  widthRef.current = width;

  const setWidth = useCallback((next: ReadingWidth) => {
    if (widthRef.current === next) return;
    widthRef.current = next;
    setWidthState(next);
    saveReadingWidth(next);
  }, []);

  const value = useMemo<ReadingWidthContextValue>(
    () => ({ width, setWidth }),
    [width, setWidth],
  );

  return (
    <ReadingWidthContext.Provider value={value}>
      {children}
    </ReadingWidthContext.Provider>
  );
}

// Provider 与 hook 同文件，开发期 fast refresh 不适用于该模块。
// eslint-disable-next-line react-refresh/only-export-components
export function useReadingWidth(): ReadingWidthContextValue {
  const value = useContext(ReadingWidthContext);
  if (!value) {
    throw new Error("useReadingWidth must be used inside ReadingWidthProvider");
  }
  return value;
}
