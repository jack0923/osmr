import type {
  TranslationPhase,
  TranslationView,
} from "../features/translation/useDocumentTranslation";

interface TranslationControlProps {
  phase: TranslationPhase;
  view: TranslationView;
  done: number;
  total: number;
  onStart: () => void;
  onShowOriginal: () => void;
  onShowTranslated: () => void;
}

/**
 * 标题区翻译入口:未开始时是一个「翻译」按钮;开始后切换为
 * 「原文 / 译文」分段按钮,并在进行中显示进度。
 */
export function TranslationControl({
  phase,
  view,
  done,
  total,
  onStart,
  onShowOriginal,
  onShowTranslated,
}: TranslationControlProps) {
  if (phase === "idle") {
    return (
      <button
        type="button"
        className="button ghost"
        title="翻译引擎：哔哩哔哩 Index-Translate（内容将发送至第三方）"
        onClick={onStart}
      >
        翻译
      </button>
    );
  }

  return (
    <>
      <div className="translation-control" role="group" aria-label="翻译视图">
        <button
          type="button"
          className="translation-option"
          aria-pressed={view === "original"}
          onClick={onShowOriginal}
        >
          原文
        </button>
        <button
          type="button"
          className="translation-option"
          aria-pressed={view === "translated"}
          onClick={onShowTranslated}
        >
          译文
        </button>
      </div>
      {phase === "translating" && total > 0 ? (
        <span className="translation-progress" role="status">
          翻译中 {done}/{total}
        </span>
      ) : null}
    </>
  );
}

export default TranslationControl;
