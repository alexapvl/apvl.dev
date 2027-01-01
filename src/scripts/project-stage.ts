import { navigate } from "astro:transitions/client";
import { prefetch } from "astro:prefetch";
import { fetchProjectPage, showProjectPage } from "./project-pages";
import { createSwipeGestures } from "./swipe-gestures";
import { getRememberedRole, initStuffFilters } from "./stuff-filters";
import { centreStuffRow } from "./stuff-loop";

// The project stage: one strip holding every project's cover, with the current
// one centred. The strip element persists across project pages, so moving to
// another project slides the same strip instead of rebuilding it.
//
// Ways to move: click a cover, arrow keys, drag (finger or mouse), or scroll
// sideways with the pointer over the covers.
//
// The strip is a loop: past the last project comes the first again. There are
// no copies of the covers. The strip's position simply keeps counting past
// either end, and each cover is shifted by whole laps (--loop) to whichever
// side it is nearer the centre on, so it is always the same element.
// The text underneath changes while the strip slides (see project-pages.ts).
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
// px scrolled up at the top of the page to close. Kept small: a trackpad
// scroll starts slowly, so a long distance makes the close feel late.
const CLOSE_DISTANCE = 40;
const CLOSE_IDLE_MS = 200; // gap that ends a vertical scroll gesture

const SPRING_STIFFNESS = 210;
const SPRING_DAMPING = 2 * Math.sqrt(SPRING_STIFFNESS); // critical: no overshoot
const DIM_OPACITY = 0.4; // covers away from the centre

const PROJECT_PATH = /^\/stuff\/[^/]+\/?$/;

function getStage() {
  return document.querySelector<HTMLElement>("[data-stage]");
}

/** Every cover in the strip, including those the list's filter hides. */
function getAllItems(stage: HTMLElement) {
  return [...stage.querySelectorAll<HTMLAnchorElement>("[data-stage-item]")];
}

/** The covers in the strip that are showing. Positions count these only. */
function getItems(stage: HTMLElement) {
  return getAllItems(stage).filter((item) => !item.hidden);
}

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Where the strip is, counted in covers. In a loop it runs past either end:
    -1 is the last project, shown to the left of the first. */
function getPosition(stage: HTMLElement): number {
  return Number(stage.style.getPropertyValue("--active")) || 0;
}

/** Index of the current project among the covers that are showing. */
function getActive(stage: HTMLElement): number {
  const count = getItems(stage).length;
  return count ? mod(getPosition(stage), count) : 0;
}

function setPosition(stage: HTMLElement, position: number) {
  stage.style.setProperty("--active", String(position));

  const items = getItems(stage);
  const index = items.length ? mod(position, items.length) : 0;
  items.forEach((item, i) => {
    item.classList.toggle("is-active", i === index);
    if (i === index) item.setAttribute("aria-current", "page");
    else item.removeAttribute("aria-current");
  });
}

/** Distance between two neighbouring covers, in px. Not rounded: on phones it
    is a fraction, and an error here multiplies by the cover's place in the
    strip, which then jumps by that much when it comes to rest. */
function getStep(stage: HTMLElement): number {
  const [first] = getItems(stage);
  if (!first?.parentElement) return 0;
  const gap = parseFloat(getComputedStyle(first.parentElement).columnGap) || 0;
  return first.getBoundingClientRect().width + gap;
}

/** Whether the strip wraps around. It needs enough covers that one changing
    sides does so out of sight; with fewer, the strip has two ends as before. */
function isLooping(stage: HTMLElement): boolean {
  const items = getItems(stage);
  if (items.length < 3) return false;

  const reach = window.innerWidth / 2 + items[0].offsetWidth / 2;
  return (items.length * getStep(stage)) / 2 >= reach;
}

/** Put every cover on the side of `centre` (a position, in covers) it is
    nearer to, and return how far each one then is from it. */
function placeItems(stage: HTMLElement, centre: number): number[] {
  const items = getItems(stage);
  const looping = isLooping(stage);

  return items.map((item, index) => {
    const loop = looping
      ? Math.round((centre - index) / items.length) * items.length
      : 0;
    if (loop) item.style.setProperty("--loop", String(loop));
    else item.style.removeProperty("--loop");
    return Math.abs(index + loop - centre);
  });
}

/** The position nearest to where the strip is that shows the given cover. */
function nearestPosition(stage: HTMLElement, index: number): number {
  const count = getItems(stage).length;
  if (!isLooping(stage)) return index;

  let delta = mod(index - getPosition(stage), count);
  if (delta > count / 2) delta -= count;
  return getPosition(stage) + delta;
}

// --- Motion --------------------------------------------------------------

let x = 0; // where the strip is, px
let velocity = 0; // px per second
let frame = 0; // pending animation frame, 0 when at rest
let lastTime = 0;
let dragOffset = 0; // px added by a finger or the trackpad
let dragBase = 0; // how far from rest the strip was when the drag took hold
let dragTime = 0;
let dragging = false;

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Where the strip rests for the current project. */
function restX(stage: HTMLElement): number {
  return -getPosition(stage) * getStep(stage);
}

/** Draw the strip at a position; covers brighten as they near the centre. */
function render(stage: HTMLElement, position: number) {
  stage.style.setProperty("--stage-x", `${position}px`);

  const step = getStep(stage) || 1;
  const items = getItems(stage);
  placeItems(stage, -position / step).forEach((distance, index) => {
    items[index].style.setProperty(
      "--cover-opacity",
      String(1 - (1 - DIM_OPACITY) * Math.min(1, distance))
    );
  });
}

/** Hand the resting position back to CSS, so it stays right on resize. */
function rest(stage: HTMLElement) {
  stage.style.removeProperty("--stage-x");

  // Laps walked around the loop are dropped here, where it cannot be seen:
  // the same project at a position inside the strip looks identical
  const items = getItems(stage);
  if (items.length) setPosition(stage, mod(getPosition(stage), items.length));
  placeItems(stage, getPosition(stage));

  for (const item of items) {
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
  // A flick's speed carries into the slide, but never so much that the strip
  // runs past its target and has to come back
  const distance = restX(stage) - x;
  const limit = Math.sqrt(SPRING_STIFFNESS) * Math.abs(distance);
  velocity =
    Math.sign(velocity) === Math.sign(distance)
      ? Math.max(-limit, Math.min(limit, velocity))
      : 0;

  // Draw the starting position now. Otherwise the covers show their new
  // resting brightness for one frame before the motion starts.
  render(stage, x);
  lastTime = performance.now();
  frame = requestAnimationFrame(tick);
}

/** Before the target changes, note where the strip currently sits. */
function anchor(stage: HTMLElement) {
  if (!frame && !dragging) x = restX(stage);
}

function setDrag(stage: HTMLElement, moved: number) {
  anchor(stage);

  // Caught while still sliding: carry on from where it is, not from where it
  // was heading
  if (!dragging) {
    dragBase = x - restX(stage);
    dragTime = performance.now();
    velocity = 0;
  }
  const offset = dragBase + moved;

  // Without a loop, dragging right at the first project, or left at the
  // last, resists
  const active = getActive(stage);
  const atEdge =
    !isLooping(stage) &&
    ((offset > 0 && active === 0) ||
      (offset < 0 && active === getItems(stage).length - 1));

  dragging = true;
  dragOffset = atEdge ? offset * EDGE_RESISTANCE : offset;

  // Follow the gesture directly, no spring in between
  cancelAnimationFrame(frame);
  frame = 0;
  const from = x;
  x = restX(stage) + dragOffset;

  const now = performance.now();
  if (now > dragTime) {
    const speed = ((x - from) / (now - dragTime)) * 1000;
    velocity = velocity * 0.4 + speed * 0.6;
    dragTime = now;
  }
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

  const slug = wanted;
  showProjectPage(target.href, () => wanted === slug && Boolean(getStage())).then(
    (ok) => {
      if (!ok) {
        // Could not be fetched: let the router (and the browser) deal with it
        if (getStage()) navigate(target.href, { history: "replace" });
        return;
      }
      // Swiped on before the page was shown: load the one wanted now
      if (getStage() && navigating) {
        navigating = false;
        loadWanted();
      }
    }
  );
}

/** Slide the strip to a position and load that project's page. False if
    there is nothing there (past an end of a strip that does not loop). */
function goTo(position: number): boolean {
  const stage = getStage();
  if (!stage) return false;

  const items = getItems(stage);
  if (!items.length || position === getPosition(stage)) return false;
  if (!isLooping(stage) && (position < 0 || position > items.length - 1)) {
    return false;
  }

  const target = items[mod(position, items.length)];

  anchor(stage);
  setPosition(stage, position);
  animate(stage);

  wanted = target.dataset.slug ?? null;
  loadWanted();
  return true;
}

function step(direction: 1 | -1): boolean {
  const stage = getStage();
  return stage ? goTo(getPosition(stage) + direction) : false;
}

/** Show only the projects in the list's filter, so the strip is the same set
    of projects as the grid it was opened from. The filter is ignored when the
    given project is not part of it (a direct link, say): then all are shown. */
function filterStage(stage: HTMLElement, slug: string) {
  const all = getAllItems(stage);
  const current = all.find((item) => item.dataset.slug === slug);
  if (!current) return;

  const remembered = getRememberedRole();
  const role = remembered && current.dataset.role === remembered ? remembered : null;

  let changed = false;
  for (const item of all) {
    const hide = role !== null && item.dataset.role !== role;
    if (item.hidden !== hide) changed = true;
    item.hidden = hide;
  }
  if (!changed) return;

  // Positions shifted under the strip: place it straight on the project
  // without sliding there
  cancelAnimationFrame(frame);
  frame = 0;
  setPosition(stage, getItems(stage).indexOf(current));
  rest(stage);
}

/** Match the strip to the page that is showing (first load, back/forward). */
function sync() {
  const stage = getStage();
  const slug = getPageSlug();
  if (!stage || !slug) return;

  filterStage(stage, slug);

  const items = getItems(stage);
  const index = items.findIndex((item) => item.dataset.slug === slug);
  if (index === -1) return;

  if (index !== getActive(stage)) {
    const position = nearestPosition(stage, index);
    anchor(stage);
    setPosition(stage, position);
    animate(stage);
  }

  // Have the neighbours' pages, and the list, ready before they are asked for
  const looping = isLooping(stage);
  for (const offset of [1, -1, 2, -2]) {
    const neighbour = looping
      ? items[mod(index + offset, items.length)]
      : items[index + offset];
    if (neighbour) fetchProjectPage(neighbour.pathname, "low");
  }
  prefetch(getListUrl());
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

/** Where closing a project leads: the list, with the filter it was left in.
    The filter is dropped when the project being closed is not part of it,
    since its card would be hidden and its cover would have nowhere to land. */
// Where the open project was opened from, when that was not the stuff list
const ORIGIN_KEY = "project-origin";

function getListUrl(): string {
  const stage = getStage();
  const role = getRememberedRole();
  const current = stage ? getItems(stage)[getActive(stage)] : undefined;

  // Opened from the home page: closing goes back there
  if (sessionStorage.getItem(ORIGIN_KEY) === "/") return "/";

  if (!role || current?.dataset.role !== role) return "/stuff";
  return `/stuff?role=${encodeURIComponent(role)}`;
}

/** Close the open project and go back to the list. False if none is open. */
function close(): boolean {
  if (!getStage()) return false;
  navigate(getListUrl());
  return true;
}

// Pages that lay covers out as cards: a move between them carries the covers
const isCardPage = (pathname: string) =>
  ["/", "/stuff"].includes(pathname.replace(/\/$/, "") || "/");
// Whether this navigation leaves the covers where they are (see global.css)
let coversStill = false;

let lastSlug: string | null = null; // project the strip showed when leaving
// Whether this navigation moves covers between the grid and the strip
let zooming: "open" | "close" | null = null;

function findCard(slug: string) {
  return [
    ...document.querySelectorAll<HTMLAnchorElement>(
      ".stuff-grid a[href], .home-stuff a[href]"
    ),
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
    // Deal the phone's row out around it now, not in the middle of the animation
    centreStuffRow();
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
  // A mouse click should not leave a cover focused: the focus ring would
  // then show up as soon as a key is pressed. Tab focus still works.
  document.addEventListener("mousedown", (event) => {
    if ((event.target as Element | null)?.closest("[data-stage-item]")) {
      event.preventDefault();
    }
  });

  document.addEventListener("click", (event) => {
    const item = (event.target as Element | null)?.closest<HTMLAnchorElement>(
      "[data-stage-item]"
    );
    const stage = getStage();
    if (!item || !stage) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    event.preventDefault();
    // Where this cover is showing: its index, plus the laps it is shifted by
    const index = getItems(stage).indexOf(item);
    if (index === -1) return;
    goTo(index + (Number(item.style.getPropertyValue("--loop")) || 0));
  });
}

function setupTouch() {
  let pointerId: number | null = null;
  let startX = 0;
  let startY = 0;
  let dragging = false;
  let slop = 0; // px the finger moved before the strip took hold
  let suppressClick = false;

  const end = (event: PointerEvent, cancelled: boolean) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;

    const stage = getStage();
    if (!dragging || !stage) return;
    dragging = false;
    stage.removeAttribute("data-dragging");

    // The release would otherwise click the cover under the finger
    suppressClick = true;
    window.setTimeout(() => (suppressClick = false), 50);

    const dx = event.clientX - startX;
    let steps = Math.round(-dx / (getStep(stage) || 1));
    if (steps === 0 && Math.abs(dx) >= TOUCH_DISTANCE) steps = dx < 0 ? 1 : -1;

    let target = getPosition(stage) + steps;
    if (!isLooping(stage)) {
      target = Math.min(getItems(stage).length - 1, Math.max(0, target));
    }

    // Held still before letting go: that is not a flick
    if (performance.now() - dragTime > 80) velocity = 0;

    // The strip glides on from where the finger left it
    if (!cancelled) goTo(target);
    endDrag(stage);
  };

  document.addEventListener("pointerdown", (event) => {
    const target = event.target as Element | null;

    if (event.pointerType === "touch") {
      if (!target?.closest("[data-stage]")) return;
    } else {
      // A mouse drags the strip by its covers, with the main button
      if (event.button !== 0 || !target?.closest("[data-stage-item]")) return;
    }

    pointerId = event.pointerId;
    startX = event.clientX;
    startY = event.clientY;
    dragging = false;
  });

  document.addEventListener("pointermove", (event) => {
    if (event.pointerId !== pointerId) return;

    const stage = getStage();
    if (!stage) return;

    // The button was let go outside the window, where no pointerup reached us
    if (event.pointerType === "mouse" && event.buttons === 0) {
      end(event, false);
      return;
    }

    const dx = event.clientX - startX;
    const dy = event.clientY - startY;

    if (!dragging) {
      if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
      dragging = true;
      slop = dx;
      stage.setAttribute("data-dragging", "");
    }

    setDrag(stage, dx - slop);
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

      // Always ours over the covers, even past the first or last project
      // (where the strip just resists). Otherwise a browser with swipe
      // navigation turned on would go back or forward in history mid-swipe.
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

/** Scrolling up while already at the top of a project closes it, like Escape. */
function setupScrollUpToClose() {
  // Tells the scroll that closes the project apart from its own momentum and
  // from the next scroll, the same way sideways swipes are told apart
  const gesture = createSwipeGestures({
    distance: CLOSE_DISTANCE,
    idleMs: CLOSE_IDLE_MS,
  });
  let lastTime = -Infinity;
  // A scroll that began further down and only reached the top (often on
  // momentum) must not close the page; only one that starts at the top counts.
  let startedAtTop = false;
  // After closing, the momentum of that same scroll keeps arriving on the
  // list. It is swallowed, so the scroll only dismisses.
  let swallowing = false;

  document.addEventListener(
    "wheel",
    (event) => {
      if (swallowing) {
        if (gesture.feed(event.deltaY, event.timeStamp) === "ignore") {
          event.preventDefault();
          return;
        }
        // A new scroll (after a pause, the other way, or picking up again):
        // back to normal, without waiting for the old momentum to die out
        swallowing = false;
        gesture.reset();
      }

      if (!getStage()) return;
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;

      const atTop = window.scrollY <= 0;
      if (event.timeStamp - lastTime > CLOSE_IDLE_MS) startedAtTop = atTop;
      lastTime = event.timeStamp;

      if (!atTop) startedAtTop = false;
      if (!startedAtTop || event.deltaY >= 0) {
        gesture.reset();
        return;
      }

      // Ours now: no rubber-band bounce underneath
      event.preventDefault();

      if (gesture.feed(event.deltaY, event.timeStamp) === "commit") {
        swallowing = true;
        close();
      }
    },
    { passive: false }
  );
}

export function initProjectStage() {
  const win = window as Window & {
    __projectStageInitialized?: boolean;
    stepProject?: (direction: 1 | -1) => boolean;
    closeProject?: () => boolean;
  };
  if (win.__projectStageInitialized) return;
  win.__projectStageInitialized = true;

  win.stepProject = step;
  win.closeProject = close;

  setupClicks();
  setupTouch();
  setupWheel();
  setupScrollUpToClose();

  // Between two project pages the strip slides on its own, so its covers must
  // not also be morphed by the view transition. Leaving for (or arriving from)
  // /stuff, they do morph into the grid's cards.
  document.addEventListener("astro:before-preparation", (event) => {
    const stage = getStage();
    const toProject = PROJECT_PATH.test(event.to.pathname);

    if (!stage) {
      // Opening a project from the grid: the covers move into the strip
      const slug = event.to.pathname.replace(/\/$/, "").split("/").pop();
      zooming = toProject && slug && findCard(slug) ? "open" : null;
      if (toProject) {
        if (event.from.pathname === "/") sessionStorage.setItem(ORIGIN_KEY, "/");
        else sessionStorage.removeItem(ORIGIN_KEY);
      }
      coversStill =
        !zooming &&
        !(isCardPage(event.from.pathname) && isCardPage(event.to.pathname));
      document.documentElement.toggleAttribute("data-covers-still", coversStill);
      return;
    }

    stage.toggleAttribute("data-sliding", toProject);
    lastSlug = getItems(stage)[getActive(stage)]?.dataset.slug ?? null;
    const to = event.to.pathname.replace(/\/$/, "") || "/";
    zooming = to === "/stuff" || to === "/" ? "close" : null;
    coversStill = !zooming;
    document.documentElement.toggleAttribute("data-covers-still", coversStill);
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
    if (zooming) {
      document.documentElement.setAttribute("data-cover-zoom", zooming);
    }
    document.documentElement.toggleAttribute("data-covers-still", coversStill);
    // Apply the list's filter before the transition captures the page, so
    // covers fly to where their cards really are
    initStuffFilters();
    // Same for the strip, when a project was just opened from the list
    const stage = getStage();
    const slug = getPageSlug();
    if (stage && slug && !wanted) filterStage(stage, slug);
    // After the router has restored its own scroll position
    revealLastCard();
  });

  document.addEventListener("astro:page-load", () => {
    document.documentElement.removeAttribute("data-covers-still");
    onPageLoad();
    warmCovers();
  });

  // Whether the strip loops depends on the window's width
  window.addEventListener("resize", () => {
    const stage = getStage();
    if (stage && !frame && !dragging) rest(stage);
  });

  onPageLoad();
  warmCovers();
}
