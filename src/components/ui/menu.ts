import { watchHover } from "./hover";

// Behaviour for Menu.astro. The menu is a native popover, which already gives
// click to open, Escape, click-outside to close and the top layer. This adds:
//
// - opening while the mouse is over it, and closing when it leaves
// - closing after an item is chosen
// - placing the panel under its button where CSS anchor positioning is missing
// - open and close for browsers without the Popover API
//
// Listeners are delegated and attached once.

const HOVER_LEAVE_MS = 120; // room to cross the gap between button and panel
const GAP = 4; // px between button and panel, when placed from script

const hasPopover = "popover" in HTMLElement.prototype;
const hasAnchor = CSS.supports("anchor-name: --a");

function getParts(menu: HTMLElement) {
  return {
    trigger: menu.querySelector<HTMLElement>("[data-menu-trigger]"),
    panel: menu.querySelector<HTMLElement>("[data-menu-panel]"),
  };
}

function isOpen(panel: HTMLElement): boolean {
  return hasPopover
    ? panel.matches(":popover-open")
    : panel.classList.contains("is-open");
}

/** Without anchor positioning, put the panel under its button's right edge.
    Top-layer panels are absolute to the page, so they scroll with it. */
function place(menu: HTMLElement) {
  const { trigger, panel } = getParts(menu);
  if (!trigger || !panel) return;

  const rect = trigger.getBoundingClientRect();
  panel.style.minWidth = `${rect.width}px`;
  panel.style.top = `${rect.bottom + window.scrollY + GAP}px`;
  panel.style.left = `${rect.right + window.scrollX - panel.offsetWidth}px`;
}

function setOpen(menu: HTMLElement, open: boolean) {
  const { panel } = getParts(menu);
  if (!panel || isOpen(panel) === open) return;

  if (hasPopover) {
    if (open) panel.showPopover();
    else panel.hidePopover();
    return;
  }

  panel.classList.toggle("is-open", open);
  onToggled(menu, open);
}

function onToggled(menu: HTMLElement, open: boolean) {
  const { trigger } = getParts(menu);
  trigger?.setAttribute("aria-expanded", String(open));

  // The fallback panel sits inside the menu, which CSS places on its own
  if (open && hasPopover && !hasAnchor) place(menu);
}

export function closeMenu(menu: HTMLElement) {
  setOpen(menu, false);
}

export function initMenus() {
  const win = window as Window & { __menusInitialized?: boolean };
  if (win.__menusInitialized) return;
  win.__menusInitialized = true;

  // `toggle` does not bubble; capture it for every menu
  document.addEventListener(
    "toggle",
    (event) => {
      const panel = event.target as HTMLElement;
      const menu = panel.closest?.<HTMLElement>("[data-menu]");
      if (!menu || !panel.matches("[data-menu-panel]")) return;
      onToggled(menu, (event as ToggleEvent).newState === "open");
    },
    true
  );

  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;
    const menu = target?.closest<HTMLElement>("[data-menu]");

    if (!hasPopover) {
      // Click outside closes whatever is open
      for (const open of document.querySelectorAll<HTMLElement>("[data-menu]")) {
        if (open !== menu) setOpen(open, false);
      }
    }
    if (!menu) return;

    if (target?.closest("[data-menu-item]")) {
      setOpen(menu, false);
      return;
    }

    // With the Popover API the button shows the panel by itself
    // (popovertargetaction="show"); this is how touch and keyboard open it
    if (!hasPopover && target?.closest("[data-menu-trigger]")) {
      setOpen(menu, true);
    }
  });

  if (!hasPopover) {
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      for (const menu of document.querySelectorAll<HTMLElement>("[data-menu]")) {
        setOpen(menu, false);
      }
    });
  }

  watchHover(
    "[data-menu]",
    (menu, hovered) => setOpen(menu, hovered),
    { leaveDelay: HOVER_LEAVE_MS }
  );
}
