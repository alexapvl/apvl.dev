// A thought's title and date travel between a list (the timeline, the home
// page) and the post. Only the one being opened or closed is given a
// view-transition-name, and only for that navigation: naming every entry of a
// list makes the browser snapshot each one as its own layer on every page
// change, which costs frames right when the animation starts.
//
// Lists mark their entries with data-vt-name="thought-<slug>" (the title) and
// "thought-<slug>-date"; the post page carries the names itself.

const POST_PATH = /^\/thoughts\/([^/]+)\/?$/;

const slugOf = (pathname: string) => POST_PATH.exec(pathname)?.[1] ?? null;

function setNames(root: ParentNode, slug: string | null) {
  root.querySelectorAll<HTMLElement>("[data-vt-name]").forEach((element) => {
    if (element.closest(".thought-post")) return; // named in its own markup
    const name = element.dataset.vtName ?? "";
    const wanted =
      slug !== null &&
      (name === `thought-${slug}` || name === `thought-${slug}-date`);
    element.style.viewTransitionName = wanted ? name : "";
  });
}

export function initThoughtTransitions() {
  const win = window as Window & { __thoughtTransitions?: boolean };
  if (win.__thoughtTransitions) return;
  win.__thoughtTransitions = true;

  let travelling: string | null = null;

  document.addEventListener("astro:before-preparation", (event) => {
    // Opening a post from a list, or leaving one for a list
    travelling = slugOf(event.to.pathname) ?? slugOf(event.from.pathname);
    setNames(document, travelling);
  });

  // The page coming in, before it is captured
  document.addEventListener("astro:after-swap", () => {
    setNames(document, travelling);
  });

  document.addEventListener("astro:page-load", () => {
    travelling = null;
    setNames(document, null);
  });
}
