import {
  Alert,
  Button,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui";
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
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            onClick={onStart}
            aria-label="翻译"
          >
            翻译
          </Button>
        </TooltipTrigger>
        <TooltipContent>
          翻译引擎：哔哩哔哩 Index-Translate（内容将发送至第三方）
        </TooltipContent>
      </Tooltip>
    );
  }

  return (
    <>
      <ToggleGroup
        type="single"
        layout="segment"
        aria-label="翻译视图"
        value={view}
        onValueChange={(next) => {
          if (next === "original") onShowOriginal();
          else if (next === "translated") onShowTranslated();
          else if (view === "original") onShowOriginal();
          else onShowTranslated();
        }}
      >
        <ToggleGroupItem value="original">原文</ToggleGroupItem>
        <ToggleGroupItem value="translated">译文</ToggleGroupItem>
      </ToggleGroup>
      {phase === "translating" && total > 0 ? (
        <Alert
          variant="default"
          role="status"
          className="items-center whitespace-nowrap border-0 bg-transparent px-0 py-0 text-text-muted"
        >
          翻译中 {done}/{total}
        </Alert>
      ) : null}
    </>
  );
}

export default TranslationControl;
