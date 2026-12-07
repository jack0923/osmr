/**
 * 应用内原生右键菜单全局屏蔽。
 *
 * 在 WebView2 中,原生菜单是 Chromium 内置菜单,`contextmenu` 事件的默认行为
 * 即弹出该菜单。冒泡阶段 preventDefault 即可抑制,且先于本监听器执行的是
 * 目标元素自身的处理器(如 Radix ContextMenu.Trigger),二者互不干扰。
 */

let installed = false;

export function installNativeContextMenuGuard(): void {
  if (installed) return;
  installed = true;
  document.addEventListener("contextmenu", (event) => {
    event.preventDefault();
  });
}