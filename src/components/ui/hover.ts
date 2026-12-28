// Hover tracking for things that open while the mouse is over them.
//
// Delegated from the document, so it keeps working for elements that view
// transitions replace on every page. Does nothing on touch screens.

interface HoverOptions {
  /** ms to wait before reporting that the mouse left (room to cross a gap). */
  leaveDelay?: number;
}

/**
 * Call `onChange` whenever the mouse enters or leaves an element matching
 * `selector`. It is given the element and whether it is now hovered.
 */
export function watchHover(
  selector: string,
  onChange: (element: HTMLElement, hovered: boolean) => void,
  { leaveDelay = 0 }: HoverOptions = {}
) {
  if (!window.matchMedia("(hover: hover)").matches) return;

  let current: HTMLElement | null = null;
  let leaveTimer: number | undefined;

  const set = (next: HTMLElement | null) => {
    window.clearTimeout(leaveTimer);
    if (next === current) return;

    const leave = () => {
      const previous = current;
      current = next;
      // An element swapped out by a page change has nothing left to close
      if (previous?.isConnected) onChange(previous, false);
      if (next) onChange(next, true);
    };

    if (current && !next && leaveDelay > 0) {
      leaveTimer = window.setTimeout(leave, leaveDelay);
    } else {
      leave();
    }
  };

  document.addEventListener("mouseover", (event) => {
    set((event.target as Element | null)?.closest<HTMLElement>(selector) ?? null);
  });
  // The mouse left the window
  document.documentElement.addEventListener("mouseleave", () => set(null));
}
