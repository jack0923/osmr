/** 临时 textarea + execCommand 回退,用于 Clipboard API 不可用或被拒绝的环境。 */
function copyWithLegacyPath(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.top = "-1000px";
  area.style.opacity = "0";
  document.body.appendChild(area);
  try {
    area.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

/** 将文本写入剪贴板;成功返回 true,失败返回 false。 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 回退到兼容路径。
  }
  return copyWithLegacyPath(text);
}