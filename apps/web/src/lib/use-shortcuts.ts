import { useEffect } from "react";
import { useNavigate } from "react-router";
import { destinations } from "../app/destinations.ts";

function isEditing(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      !!target.closest(
        'input, textarea, select, [role="textbox"], [contenteditable]:not([contenteditable="false"])',
      ))
  );
}

export function useShortcuts({
  isAssistantOpen,
  setAssistantOpen,
}: {
  isAssistantOpen: boolean;
  setAssistantOpen: (open: boolean) => void;
}) {
  const navigate = useNavigate();

  useEffect(() => {
    let prefixTime = 0;

    function onKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.keyCode === 229 ||
        isEditing(event.target)
      ) {
        prefixTime = 0;
        return;
      }
      if (event.repeat) return;

      const key = event.key.toLowerCase();
      if (key === "j" && event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey) {
        prefixTime = 0;
        event.preventDefault();
        setAssistantOpen(!isAssistantOpen);
        return;
      }

      if (isAssistantOpen || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {
        prefixTime = 0;
        return;
      }
      if (key === "g") {
        prefixTime = Date.now();
        return;
      }

      const destination =
        prefixTime &&
        Date.now() - prefixTime < 1000 &&
        destinations.find((item) => item.key === key);
      prefixTime = 0;
      if (destination) {
        event.preventDefault();
        void navigate(destination.to);
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [isAssistantOpen, navigate, setAssistantOpen]);
}
