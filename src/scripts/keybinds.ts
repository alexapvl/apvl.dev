import { navigate } from "astro:transitions/client";

// Keyboard shortcuts handler
export function initKeybinds() {
  // Only initialize once
  if ((window as any).__keybindsInitialized) return;
  (window as any).__keybindsInitialized = true;

  function toggleTheme() {
    if (typeof (window as any).toggleTheme === "function") {
      (window as any).toggleTheme();
    }
  }

  function toggleMusic() {
    const player = (window as any).musicPlayer;
    if (!player) return;
    // Lets the navbar's music switch show whether it is playing
    Promise.resolve(player.toggle()).then(() => {
      window.dispatchEvent(new CustomEvent("musicchange"));
    });
  }

  function go(path: string) {
    if (window.location.pathname !== path) {
      navigate(path);
    }
  }

  document.addEventListener("keydown", (e) => {
    // Ignore if user is typing in an input
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      (e.target as HTMLElement)?.isContentEditable
    ) {
      return;
    }

    // Ignore if modifier keys are pressed
    if (e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }

    switch (e.key.toLowerCase()) {
      case "0":
        toggleTheme();
        break;

      case "m":
        toggleMusic();
        break;

      case "t":
        go("/thoughts");
        break;

      case "s":
        go("/stuff");
        break;

      case "h":
        go("/");
        break;

      // On a project page: step to the neighbouring project, or back out
      case "arrowleft":
        (window as any).stepProject?.(-1);
        break;

      case "arrowright":
        (window as any).stepProject?.(1);
        break;

      case "escape":
        (window as any).closeProject?.();
        break;

      case "backspace":
        e.preventDefault();
        history.back();
        break;
    }
  });

  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const trigger = target?.closest<HTMLElement>("[data-nav-action]");
    if (!trigger) return;

    switch (trigger.dataset.navAction) {
      case "theme":
        toggleTheme();
        break;
      case "music":
        toggleMusic();
        break;
    }
  });
}
