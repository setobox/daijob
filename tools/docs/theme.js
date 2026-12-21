const colorScheme = matchMedia("(prefers-color-scheme: dark)");
function applyTheme(next) {
  let theme = next;
  try {
    if (next) localStorage.setItem("daijob.docs-theme", next);
    theme ??= localStorage.getItem("daijob.docs-theme") ?? localStorage.getItem("daijob.theme");
  } catch {
    // 直接打开本地文件时，浏览器可能禁用偏好存储。
  }
  document.documentElement.dataset.theme =
    theme === "dark" || theme === "light" ? theme : colorScheme.matches ? "dark" : "light";
}
applyTheme();
colorScheme.addEventListener("change", () => applyTheme());
