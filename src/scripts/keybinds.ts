import { navigate } from "astro:transitions/client";
import { watchHover } from "../components/ui/hover";

// Keyboard shortcuts handler
export function initKeybinds() {
  // Only initialize once
  if ((window as any).__keybindsInitialized) return;
  (window as any).__keybindsInitialized = true;

  type AppWindow = Window & {
    __navPanelExpanded?: boolean;
  };

  const appWindow = window as AppWindow;
  appWindow.__navPanelExpanded ??= false;

  // Get nav panel element fresh each time (DOM changes with View Transitions)
  function getNavPanel() {
    return document.getElementById("nav-panel");
  }

  // The panel is open while it is pinned (the `n` key or a click) or while
  // the mouse is over it.
  let navPanelHovered = false;
  // A click pins it until a click elsewhere; the `n` key pins it until `n`.
  let navPanelPinnedByClick = false;

  function setNavPanelExpanded(pinned: boolean) {
    appWindow.__navPanelExpanded = pinned;
    const panel = getNavPanel();
    if (!panel) return;

    const expanded = pinned || navPanelHovered;

    panel.classList.toggle("expanded", expanded);
    // Only a pinned panel offers "close"; one that is merely hovered keeps
    // its "navigation" label
    panel.classList.toggle("pinned", pinned);

    panel
      .querySelector<HTMLButtonElement>('[data-nav-action="toggle"]')
      ?.setAttribute("aria-expanded", expanded ? "true" : "false");

    const keybinds = panel.querySelector<HTMLElement>("#nav-keybinds");
    if (keybinds) keybinds.inert = !expanded;

    panel
      .querySelector(".label-collapsed")
      ?.toggleAttribute("aria-hidden", pinned);
    panel
      .querySelector(".label-expanded")
      ?.toggleAttribute("aria-hidden", !pinned);
  }

  function expandNavPanel() {
    setNavPanelExpanded(true);
  }

  function collapseNavPanel() {
    setNavPanelExpanded(false);
  }

  function toggleNavPanel() {
    navPanelPinnedByClick = false;
    if (appWindow.__navPanelExpanded) {
      collapseNavPanel();
    } else {
      expandNavPanel();
    }
  }

  /** The panel's own button: pins it open, or closes it if already pinned. */
  function clickNavPanelToggle() {
    if (appWindow.__navPanelExpanded) {
      navPanelPinnedByClick = false;
      // Closed under the mouse: stay closed until it leaves and comes back
      navPanelHovered = false;
      collapseNavPanel();
    } else {
      navPanelPinnedByClick = true;
      expandNavPanel();
    }
  }

  function syncNavPanelState() {
    const panel = getNavPanel();
    if (!panel) return;

    panel.classList.add("state-sync");
    setNavPanelExpanded(!!appWindow.__navPanelExpanded);
    requestAnimationFrame(() => {
      panel.classList.remove("state-sync");
    });
  }

  function toggleTheme() {
    if (typeof (window as any).toggleTheme === "function") {
      (window as any).toggleTheme();
    }
  }

  function toggleMusic() {
    if ((window as any).musicPlayer) {
      (window as any).musicPlayer.toggle();
    }
  }

  function go(path: string) {
    if (window.location.pathname !== path) {
      navigate(path);
    }
  }

  // Expose for external use
  (window as any).toggleNavPanel = toggleNavPanel;
  watchHover("#nav-panel", (_panel, hovered) => {
    navPanelHovered = hovered;
    setNavPanelExpanded(!!appWindow.__navPanelExpanded);
  });
  syncNavPanelState();
  document.addEventListener("astro:after-swap", syncNavPanelState);
  document.addEventListener("astro:page-load", syncNavPanelState);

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

      case "n":
        toggleNavPanel();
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

    // A click elsewhere closes a panel that a click pinned open
    if (navPanelPinnedByClick && !target?.closest("#nav-panel")) {
      navPanelPinnedByClick = false;
      collapseNavPanel();
    }

    const trigger = target?.closest<HTMLElement>("[data-nav-action]");
    if (!trigger) return;

    switch (trigger.dataset.navAction) {
      case "toggle":
        clickNavPanelToggle();
        break;
      case "theme":
        toggleTheme();
        break;
      case "music":
        toggleMusic();
        break;
      case "back":
        history.back();
        break;
    }
  });
}
