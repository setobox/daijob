import { useEffect, useState } from "react";
import { readPreference, writePreference } from "../lib/preferences.ts";

const themeKey = "daijob.theme";
export type Theme = "system" | "light" | "dark";

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => {
    const savedTheme = readPreference(themeKey);
    return savedTheme === "light" || savedTheme === "dark" ? savedTheme : "system";
  });

  useEffect(() => {
    const scheme = window.matchMedia("(prefers-color-scheme: dark)");
    function applyTheme() {
      document.documentElement.dataset.theme =
        theme === "system" ? (scheme.matches ? "dark" : "light") : theme;
    }
    applyTheme();
    if (theme !== "system") return;
    scheme.addEventListener("change", applyTheme);
    return () => scheme.removeEventListener("change", applyTheme);
  }, [theme]);

  function selectTheme(value: Theme) {
    writePreference(themeKey, value);
    setTheme(value);
  }

  return { theme, selectTheme };
}
