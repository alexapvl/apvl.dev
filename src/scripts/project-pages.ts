// The text under the project strip, swapped in place while the strip slides.
//
// A router navigation would freeze rendering while it captures both pages,
// right in the middle of the slide. Between two projects only the article and
// the head's tags differ, so those are replaced and nothing else is touched.

const FADE_OUT_MS = 90;
const FADE_IN_MS = 220;
const ARTICLE = "[data-project-slug]";
// What differs in <head> from one project to the next
const HEAD_TAGS =
  'meta[name], meta[property], link[rel="canonical"], script[type="application/ld+json"]';

const pages = new Map<string, Promise<Document | null>>();

const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

/** Fetch a project's page and keep it, so showing it later needs no network. */
export function fetchProjectPage(
  pathname: string,
  priority: RequestPriority = "auto"
): Promise<Document | null> {
  // With the trailing slash: without it the host answers with a redirect
  const url = `${pathname.replace(/\/$/, "")}/`;
  const known = pages.get(url);
  if (known) return known;

  const page = fetch(url, { priority })
    .then((response) => (response.ok ? response.text() : Promise.reject()))
    .then((html) => new DOMParser().parseFromString(html, "text/html"))
    .catch(() => {
      pages.delete(url); // try again next time
      return null;
    });
  pages.set(url, page);
  return page;
}

function updateHead(next: Document) {
  document.title = next.title;
  document.head.querySelectorAll(HEAD_TAGS).forEach((tag) => tag.remove());
  next.head
    .querySelectorAll(HEAD_TAGS)
    .forEach((tag) => document.head.append(document.importNode(tag, true)));
}

/** Put a project's page under the strip. `stillWanted` is asked right before
    the swap. False if the page could not be loaded. */
export async function showProjectPage(
  href: string,
  stillWanted: () => boolean
): Promise<boolean> {
  const next = await fetchProjectPage(new URL(href).pathname);
  const incoming = next?.querySelector<HTMLElement>(ARTICLE);
  if (!next || !incoming) return false;

  const current = document.querySelector<HTMLElement>(ARTICLE);
  if (!current || !stillWanted()) return true;

  const fade = !reducedMotion.matches;
  if (fade) {
    const out = current.animate(
      { opacity: [1, 0] },
      { duration: FADE_OUT_MS, easing: "ease-in", fill: "forwards" }
    );
    await out.finished.catch(() => {});
    // Closed, or swiped on, in the meantime
    if (!current.isConnected) return true;
    if (!stillWanted()) {
      out.cancel();
      return true;
    }
  }

  const article = document.importNode(incoming, true);
  current.replaceWith(article);
  updateHead(next);
  // Replaces the history entry, so Back returns to the list instead of
  // replaying every project. The router keeps its own data in the state.
  history.replaceState(history.state, "", href);

  // Read far down the page: start the new one from its top
  const stage = document.querySelector("[data-stage]");
  if (stage && stage.getBoundingClientRect().bottom < 0) window.scrollTo(0, 0);

  if (fade) {
    article.animate(
      { opacity: [0, 1] },
      { duration: FADE_IN_MS, easing: "ease-out" }
    );
  }

  const status = document.querySelector("[data-stage-status]");
  if (status) status.textContent = next.title;

  // Same signal the router gives: scripts set up what is new on the page
  document.dispatchEvent(new Event("astro:page-load"));
  return true;
}
