// On phones the stuff list is one row you swipe through, and it loops like the
// strip on a project page: the last project sits left of the first.
//
// The cards are not cloned. Whenever the row comes to rest, CSS `order` deals
// them out evenly on both sides of the current card, and the scroll position
// moves by the same amount, so nothing shifts on screen.

const REST_DELAY = 120; // ms without a scroll event before the row is at rest
const MIN_CARDS = 3; // fewer cannot have a neighbour on both sides

const getGrid = () =>
  document.querySelector<HTMLElement>("[data-stuff-grid]");

function visibleCards(grid: HTMLElement): HTMLElement[] {
  return [...grid.querySelectorAll<HTMLElement>("[data-stuff-item]")].filter(
    (card) => !card.hidden
  );
}

/** Deal the cards out around the one being shown. `toStart` shows the first. */
export function centreStuffRow(toStart = false) {
  const grid = getGrid();
  if (!grid) return;

  const all = grid.querySelectorAll<HTMLElement>("[data-stuff-item]");
  const cards = visibleCards(grid);
  const isRow = getComputedStyle(grid).overflowX === "auto";

  if (!isRow || cards.length < MIN_CARDS) {
    grid.removeAttribute("data-loop");
    all.forEach((card) => card.style.removeProperty("order"));
    if (toStart) grid.scrollLeft = 0;
    return;
  }

  const edge =
    grid.getBoundingClientRect().left +
    parseFloat(getComputedStyle(grid).paddingLeft);
  const offset = (card: HTMLElement) =>
    card.getBoundingClientRect().left - edge;

  let current = 0;
  if (!toStart) {
    const offsets = cards.map((card) => Math.abs(offset(card)));
    current = offsets.indexOf(Math.min(...offsets));
  }

  const count = cards.length;
  const before = Math.floor((count - 1) / 2);
  const orderOf = (index: number) => (index - current + before + count) % count;
  if (
    !toStart &&
    grid.hasAttribute("data-loop") &&
    cards.every((card, index) => card.style.order === String(orderOf(index)))
  ) {
    return;
  }

  const was = toStart ? 0 : offset(cards[current]);
  grid.setAttribute("data-loop", "");
  cards.forEach((card, index) => {
    card.style.order = String(orderOf(index));
  });
  grid.scrollLeft += offset(cards[current]) - was;
}

export function initStuffLoop() {
  const grid = getGrid();
  if (!grid || grid.dataset.loopReady === "true") return;
  grid.dataset.loopReady = "true";

  let timer = 0;
  let touching = false;

  const settle = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      // Never move the row under a finger
      if (!touching && grid.isConnected) centreStuffRow();
    }, REST_DELAY);
  };
  const onTouch = (event: TouchEvent) => {
    touching = event.touches.length > 0;
    if (!touching) settle();
  };

  grid.addEventListener("scroll", settle, { passive: true });
  grid.addEventListener("touchstart", onTouch, { passive: true });
  grid.addEventListener("touchend", onTouch, { passive: true });
  grid.addEventListener("touchcancel", onTouch, { passive: true });
  // Turning the phone can switch between the row and the grid
  new ResizeObserver(settle).observe(grid);

  centreStuffRow(true);
}
