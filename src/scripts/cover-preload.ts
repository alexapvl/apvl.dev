// Before a view transition swaps in the next page, fetch and decode the
// project covers it will show. Otherwise the transition snapshots the new page
// with empty image boxes and the covers pop in a moment later.

const MAX_WAIT_MS = 400; // never hold a navigation longer than this
const MAX_COVERS = 9; // the covers around the current project, or the first rows of /stuff

function decode(source: HTMLImageElement): Promise<void> {
  const img = new Image();
  img.sizes = source.sizes;
  img.srcset = source.srcset;
  img.src = source.getAttribute("src") ?? "";
  return img.decode().catch(() => {});
}

export function initCoverPreload() {
  const win = window as Window & { __coverPreloadInitialized?: boolean };
  if (win.__coverPreloadInitialized) return;
  win.__coverPreloadInitialized = true;

  document.addEventListener("astro:before-preparation", (event) => {
    const load = event.loader;

    event.loader = async () => {
      await load();

      const covers = [
        ...event.newDocument.querySelectorAll<HTMLImageElement>(
          "[data-stage-item][data-near] img, .stuff-grid .project-cover img"
        ),
      ].slice(0, MAX_COVERS);
      if (covers.length === 0) return;

      await Promise.race([
        Promise.all(covers.map(decode)),
        new Promise((resolve) => window.setTimeout(resolve, MAX_WAIT_MS)),
      ]);
    };
  });
}
