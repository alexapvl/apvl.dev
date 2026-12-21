import { navigate } from "astro:transitions/client";
import { prefetch } from "astro:prefetch";
import { createSwipeGestures } from "./swipe-gestures";

// The project stage: one strip holding every project's cover, with the current
// one centred. The strip element persists across project pages, so moving to
// another project slides the same strip instead of rebuilding it.
//
// Ways to move: click a cover, arrow keys, drag on touch, or scroll sideways
// with the pointer over the covers.
// The strip moves first, then the page underneath is swapped.
//
// The motion is a spring stepped from script, not a CSS transition: swapping
// pages re-inserts the persisted strip into the new document, which cancels
// any CSS transition halfway and makes the strip jump.
//
// Listeners are attached once; the strip is looked up per event.

const TOUCH_DISTANCE = 60; // px dragged before a release moves on
const WHEEL_DISTANCE = 90; // px scrolled before moving on
const WHEEL_IDLE_MS = 140; // gap that ends a scroll gesture
const EDGE_RESISTANCE = 0.25; // drag feel past the first or last project

const SPRING_STIFFNESS = 210;
const SPRING_DAMPING = 28; // close to critical: settles fast, no wobble
const DIM_OPACITY = 0.4; // covers away from the centre

const PROJECT_PATH = /^\/stuff\/[^/]+\/?$/;

function getStage() {
  return document.querySelector<HTMLElement>("[data-stage]");
}

function getItems(stage: HTMLElement) {
  return [...stage.querySelectorAll<HTMLAnchorElement>("[data-stage-item]")];
}

function getActive(stage: HTMLElement): number {
  return Number(stage.style.getPropertyValue("--active")) || 0;
}

function setActive(stage: HTMLElement, index: number) {
  stage.style.setProperty("--active", String(index));
  getItems(stage).forEach((item, i) => {
    item.classList.toggle("is-active", i === index);
    if (i === index) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}

/** Distance between two neighbouring covers, in px. */
function getStep(stage: HTMLElement): number {
  const [first, second] = getItems(stage);
  if (!first || !second) return first?.offsetWidth ?? 0;
  return second.offsetLeft - first.offsetLeft;
}

// --- Motion --------------------------------------------------------------

let x = 0; // where the strip is, px
let velocity = 0; // px per second
let frame = 0; // pending animation frame, 0 when at rest
let lastTime = 0;
let dragOffset = 0; // px added by a finger or the trackpad
let dragging = false;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Where the strip rests for the current project. */
function restX(stage: HTMLElement): number {
  return -getActive(stage) * getStep(stage);
}

/** Draw the strip at a position; covers brighten as they near the centre. */
function render(stage: HTMLElement, position: number) {
  stage.style.setProperty("--stage-x", `${position}px`);

  const step = getStep(stage) || 1;
  const centre = -position / step;
  getItems(stage).forEach((item, index) => {
    const distance = Math.min(1, Math.abs(index - centre));
    item.style.setProperty(
      "--cover-opacity",
      String(1 - (1 - DIM_OPACITY) * distance)
    );
  });
}

/** Hand the resting position back to CSS, so it stays right on resize. */
function rest(stage: HTMLElement) {
  stage.style.removeProperty("--stage-x");
  for (const item of getItems(stage)) {
    item.style.removeProperty("--cover-opacity");
  }
  velocity = 0;
}

function tick(now: number) {
  frame = 0;
  const stage = getStage();
  if (!stage) return;

  const target = restX(stage) + dragOffset;
  const dt = Math.min((now - lastTime) / 1000, 1 / 30);
  lastTime = now;

  const force = -SPRING_STIFFNESS * (x - target) - SPRING_DAMPING * velocity;
  velocity += force * dt;
  x += velocity * dt;

  if (Math.abs(x - target) < 0.4 && Math.abs(velocity) < 4) {
    rest(stage);
    return;
  }

  render(stage, x);
  frame = requestAnimationFrame(tick);
}

/** Let the spring carry the strip to wherever it should now rest. */
function animate(stage: HTMLElement) {
  if (reducedMotion.matches) {
    cancelAnimationFrame(frame);
    frame = 0;
    rest(stage);
    return;
  }

  if (frame) return;
  lastTime = performance.now();
  frame = requestAnimationFrame(tick);
}

/** Before the target changes, note where the strip currently sits. */
function anchor(stage: HTMLElement) {
  if (!frame && !dragging) x = restX(stage);
}

function setDrag(stage: HTMLElement, offset: number) {
  anchor(stage);

  // Dragging right at the first project, or left at the last, resists
  const active = getActive(stage);
  const atEdge =
    (offset > 0 && active === 0) ||
    (offset < 0 && active === getItems(stage).length - 1);

  dragging = true;
  dragOffset = atEdge ? offset * EDGE_RESISTANCE : offset;

  // Follow the gesture directly, no spring in between
  cancelAnimationFrame(frame);
  frame = 0;
  x = restX(stage) + dragOffset;
  velocity = 0;
  render(stage, x);
}

function endDrag(stage: HTMLElement) {
  if (!dragging) return;
  dragging = false;
  dragOffset = 0;
  animate(stage);
}

// --- Loading the page under the strip -------------------------------------

// The strip can be stepped faster than pages load. Only one navigation runs at
// a time; when it lands, the page catches up with wherever the strip is by then.
let wanted: string | null = null; // slug the strip has moved to
let navigating = false;
let navigationTimeout: number | undefined;

function getPageSlug() {
  return document.querySelector<HTMLElement>("[data-project-slug]")?.dataset
    .projectSlug;
}

function loadWanted() {
  const stage = getStage();
  if (!stage || !wanted || navigating) return;

  if (getPageSlug() === wanted) {
    wanted = null;
    return;
  }

  const target = getItems(stage).find((item) => item.dataset.slug === wanted);
  if (!target) {
    wanted = null;
    return;
  }

  navigating = true;
  // Never stay stuck if a navigation fails to finish
  window.clearTimeout(navigationTimeout);
  navigationTimeout = window.setTimeout(() => (navigating = false), 4000);

  // Stepping through projects replaces the history entry, so Back returns to
  // /stuff instead of replaying every project.
  navigate(target.href, { history: "replace" });
}

/** Slide the strip to a project and load its page. False if there is none. */
function goTo(index: number): boolean {
  const stage = getStage();
  if (!stage) return false;

  const target = getItems(stage)[index];
  if (!target || index === getActive(stage)) return false;

  anchor(stage);
  setActive(stage, index);
  animate(stage);

  wanted = target.dataset.slug ?? null;
  loadWanted();
  return true;
}

function step(direction: 1 | -1): boolean {
  const stage = getStage();
  return stage ? goTo(getActive(stage) + direction) : false;
}

/** Match the strip to the page that is showing (first load, back/forward). */
function sync() {
  const stage = getStage();
  const slug = getPageSlug();
  if (!stage || !slug) return;

  const items = getItems(stage);
  const index = items.findIndex((item) => item.dataset.slug === slug);
  if (index === -1) return;

  if (index !== getActive(stage)) {
    anchor(stage);
    setActive(stage, index);
    animate(stage);
  }

  // Have the neighbours' pages ready before they are asked for
  for (const neighbour of [items[index - 1], items[index + 1]]) {
    if (neighbour) prefetch(neighbour.href);
  }
}

/** A page has landed: either catch up with the strip, or follow the page. */
function onPageLoad() {
  navigating = false;
  window.clearTimeout(navigationTimeout);

  if (!getStage()) {
    wanted = null;
    return;
  }

  if (wanted) loadWanted();
  // Nothing further queued: this is a plain load or back/forward
  if (!wanted) sync();
}

// --- Returning to the grid -------------------------------------------------

let lastSlug: string | null = null; // project the strip showed when leaving
let zooming = false; // this navigation grows or shrinks a cover

function findCard(slug: string) {
  return [
    ...document.querySelectorAll<HTMLAnchorElement>(".stuff-grid a[href]"),
  ].find((link) => link.pathname.replace(/\/$/, "") === `/stuff/${slug}`);
}

/** On /stuff, bring the card of the project just left into view, so its
    cover has somewhere visible to shrink back into. */
function revealLastCard() {
  if (getStage() || !lastSlug) return;

  const card = findCard(lastSlug);
  lastSlug = null;
  if (!card) return;

  const rect = card.getBoundingClientRect();
  const visible =
    rect.top >= 0 &&
    rect.bottom <= window.innerHeight &&
    rect.left >= 0 &&
    rect.right <= window.innerWidth;

  // Instant: this runs before the view transition captures the new page
  if (!visible) {
    card.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
  }
}

/** Covers far from the current one are lazy; fetch them once the page is idle. */
function warmCovers() {
  const run = () => {
    getStage()
      ?.querySelectorAll<HTMLImageElement>('img[loading="lazy"]')
      .forEach((img) => (img.loading = "eager"));
  };

  if ("requestIdleCallback" in window) window.requestIdleCallback(run);
  else window.setTimeout(run, 600);
}

function setupClicks() {
  document.addEventListener("click", (event) => {
    const item = (event.target as Element | null)?.closest<HTMLAnchorElement>(
      "[data-stage-item]"
    );
    const stage = getStage();
    if (!item || !stage) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    event.preventDefault();
    goTo(getItems(stage).indexOf(item));
  });
}

function setupTouch() {
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let suppressClick = false;

  const end = (event: PointerEvent, cancelled: boolean) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;

    const stage = getStage();
    if (!dragging || !stage) return;
    dragging = false;

    // The release would otherwise click the cover under the finger
    suppressClick = true;
    window.setTimeout(() => (suppressClick = false), 50);

    const dx = event.clientX - startX;
    let steps = Math.round(-dx / (getStep(stage) || 1));
    if (steps === 0 && Math.abs(dx) >= TOUCH_DISTANCE) steps = dx < 0 ? 1 : -1;

    const last = getItems(stage).length - 1;
    const target = Math.min(last, Math.max(0, getActive(stage) + steps));

    // The strip glides on from where the finger left it
    if (!cancelled) goTo(target);
    endDrag(stage);
  };

  document.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "touch") return;
    if (!(event.target as Element | null)?.closest("[data-stage]")) return;

    pointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    dragging = false;
  });

  document.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointerId) return;

    const stage = getStage();
    if (!stage) return;

    const dx = event.clientX - startX;
    const dy = event.clientY - startY;

    if (!dragging) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      dragging = true;
    }

    setDrag(stage, dx);
  });

  document.addEventListener("pointerup", (event) => end(event, false));
  document.addEventListener("pointercancel", (event) => end(event, true));

  document.addEventListener(
    "click",
    (event) => {
      if (!suppressClick) return;
      event.preventDefault();
      event.stopPropagation();
    },
    true
  );
}

function setupWheel() {
  // One swipe moves one project, however hard or long it was
  const swipes = createSwipeGestures({
    distance: WHEEL_DISTANCE,
    idleMs: WHEEL_IDLE_MS,
  });
  let idleTimer: number | undefined;

  const endGesture = () => {
    swipes.reset();
    const stage = getStage();
    if (stage) endDrag(stage);
  };

  document.addEventListener(
    "wheel",
    (event) => {
      const stage = getStage();
      if (!stage) return;
      if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
      // Only with the pointer on the covers, so a stray sideways scroll while
      // reading never changes project. A gesture that started there carries on.
      const overCovers = Boolean(
        (event.target as Element | null)?.closest(".stage-track")
      );
      if (!overCovers && !swipes.active) return;

      const direction = event.deltaX > 0 ? 1 : -1;
      const hasNeighbour = Boolean(
        getItems(stage)[getActive(stage) + direction]
      );

      // Nothing that way and no gesture in progress: leave it to the browser,
      // so its own back/forward swipe still works at the ends.
      if (!swipes.active && !hasNeighbour) return;

      event.preventDefault();
      window.clearTimeout(idleTimer);
      idleTimer = window.setTimeout(endGesture, WHEEL_IDLE_MS);

      const result = swipes.feed(event.deltaX, event.timeStamp);
      if (result === "ignore") return;

      if (result === "commit") {
        step(swipes.travelled > 0 ? 1 : -1);
        endDrag(stage);
        return;
      }

      setDrag(stage, -swipes.travelled);
    },
    { passive: false }
  );
}

export function initProjectStage() {
  const win = window as Window & {
    __projectStageInitialized?: boolean;
    stepProject?: (direction: 1 | -1) => boolean;
  };
  if (win.__projectStageInitialized) return;
  win.__projectStageInitialized = true;

  win.stepProject = step;

  setupClicks();
  setupTouch();
  setupWheel();

  // Between two project pages the strip slides on its own, so its covers must
  // not also be morphed by the view transition. Leaving for (or arriving from)
  // /stuff, they do morph into the grid's cards.
  document.addEventListener("astro:before-preparation", (event) => {
    const stage = getStage();
    const toProject = PROJECT_PATH.test(event.to.pathname);

    if (!stage) {
      // Opening a project from the grid: the covers move into the strip
      const slug = event.to.pathname.replace(/\/$/, "").split("/").pop();
      zooming = Boolean(toProject && slug && findCard(slug));
      return;
    }

    stage.toggleAttribute("data-sliding", toProject);
    lastSlug = getItems(stage)[getActive(stage)]?.dataset.slug ?? null;
    zooming = event.to.pathname.replace(/\/$/, "") === "/stuff";
  });

  document.addEventListener("astro:before-swap", (event) => {
    if (!zooming) return;
    // Lasts for this transition only
    event.viewTransition.finished.finally(() => {
      document.documentElement.removeAttribute("data-cover-zoom");
    });
  });

  document.addEventListener("astro:after-swap", () => {
    // The swap replaces <html>'s attributes, so this is set afterwards
    document.documentElement.toggleAttribute("data-cover-zoom", zooming);
    // After the router has restored its own scroll position
    revealLastCard();
  });

  document.addEventListener("astro:page-load", () => {
    onPageLoad();
    warmCovers();
  });
  onPageLoad();
  warmCovers();
}
