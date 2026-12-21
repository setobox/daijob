import { useEffect, useState } from "react";
import { readPreference, writePreference } from "../../lib/preferences.ts";

export type MotionPreference = "auto" | "reduced" | "full";

const motionKey = "daijob.motion";
const query = "(prefers-reduced-motion: reduce)";

function isMotionPreference(value: string | null): value is MotionPreference {
  return value === "auto" || value === "reduced" || value === "full";
}

function readSystemReduced(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia(query).matches
    : false;
}

export function resolveReducedMotion(pref: MotionPreference, systemReduced: boolean): boolean {
  if (pref === "reduced") return true;
  if (pref === "full") return false;
  return systemReduced;
}

export function useMotionPreference() {
  const [preference, setPreference] = useState<MotionPreference>(() => {
    const saved = readPreference(motionKey);
    return isMotionPreference(saved) ? saved : "auto";
  });
  const [systemReduced, setSystemReduced] = useState(readSystemReduced);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(query);
    const update = () => setSystemReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const isReduced = resolveReducedMotion(preference, systemReduced);

  useEffect(() => {
    document.documentElement.dataset.reducedMotion = isReduced ? "1" : "0";
  }, [isReduced]);

  function selectMotion(next: MotionPreference) {
    writePreference(motionKey, next);
    setPreference(next);
  }

  return {
    motionPreference: preference,
    isReducedMotion: isReduced,
    motionConfigValue: isReduced ? ("always" as const) : ("never" as const),
    selectMotion,
  };
}
