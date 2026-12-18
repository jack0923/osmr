import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

/** 合并条件类名并消除 Tailwind 冲突；组件层统一使用。 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
