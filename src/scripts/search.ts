import { navigate } from "astro:transitions/client";
import { toggle as toggleMusic } from "./music-player";

// Site search: a dialog opened with Cmd/Ctrl+K, "/" or the navbar's search
// button. It filters an index of every page that is built with the site
// (pages/search.json.ts) and loaded the first time search is opened.

export interface SearchEntry {
  kind: "page" | "stuff" | "thought" | "social" | "action";
  title: string;
  href: string;
  description: string;
  tags: string[];
  text: string;
}

interface Result {
  entry: SearchEntry;
  /** A piece of the body around the match, when the title did not explain it */
  snippet?: string;
}

// Results are shown in groups, one per kind, under these headings
const GROUP_LABEL: Record<SearchEntry["kind"], string> = {
  page: "pages",
  stuff: "stuff",
  thought: "thoughts",
  social: "contact",
  action: "actions",
};
const GROUP_ORDER: SearchEntry["kind"][] = [
  "page",
  "stuff",
  "thought",
  "social",
  "action",
];

let index: Promise<SearchEntry[]> | null = null;
let results: Result[] = [];
let active = 0;
let terms: string[] = [];

function loadIndex() {
  index ??= fetch("/search.json")
    .then((response) => response.json() as Promise<SearchEntry[]>)
    .catch(() => {
      index = null; // try again next time
      return [];
    });
  return index;
}

const getDialog = () =>
  document.getElementById("search") as HTMLDialogElement | null;
const getInput = () =>
  document.getElementById("search-input") as HTMLInputElement | null;
const getList = () => document.getElementById("search-results");

function find(entries: SearchEntry[], query: string): Result[] {
  terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) {
    return GROUP_ORDER.flatMap((kind) =>
      entries.filter((entry) => entry.kind === kind).map((entry) => ({ entry }))
    );
  }

  const scored: { result: Result; score: number }[] = [];

  for (const entry of entries) {
    const title = entry.title.toLowerCase();
    const description = entry.description.toLowerCase();
    const tags = entry.tags.join(" ").toLowerCase();
    const text = entry.text.toLowerCase();

    let score = 0;
    let bodyOnly: string | null = null;

    // Every word typed has to appear somewhere in the entry
    const matchesAll = terms.every((term) => {
      let found = false;
      if (title.includes(term)) {
        score += title.startsWith(term) ? 15 : 10;
        found = true;
      }
      if (tags.includes(term)) {
        score += 5;
        found = true;
      }
      if (description.includes(term)) {
        score += 3;
        found = true;
      }
      if (text.includes(term)) {
        score += 1;
        if (!found) bodyOnly ??= term;
        found = true;
      }
      return found;
    });
    if (!matchesAll) continue;

    let snippet: string | undefined;
    if (bodyOnly) {
      const at = text.indexOf(bodyOnly);
      const start = Math.max(0, at - 40);
      const end = Math.min(entry.text.length, at + bodyOnly.length + 60);
      snippet =
        (start > 0 ? "…" : "") +
        entry.text.slice(start, end).trim() +
        (end < entry.text.length ? "…" : "");
    }

    scored.push({ result: { entry, snippet }, score });
  }

  scored.sort((a, b) => b.score - a.score);

  // Kept together by kind. The group holding the best match comes first, and
  // inside a group the best match is on top.
  const kinds: SearchEntry["kind"][] = [];
  for (const { result } of scored) {
    if (!kinds.includes(result.entry.kind)) kinds.push(result.entry.kind);
  }
  return kinds.flatMap((kind) =>
    scored
      .filter((item) => item.result.entry.kind === kind)
      .map((item) => item.result)
  );
}

/** `text` as nodes, with the typed words wrapped in <mark>. */
function highlight(text: string): Node {
  const fragment = document.createDocumentFragment();
  if (!terms.length) {
    fragment.append(text);
    return fragment;
  }

  const lower = text.toLowerCase();
  let position = 0;
  while (position < text.length) {
    let next = -1;
    let length = 0;
    for (const term of terms) {
      const at = lower.indexOf(term, position);
      if (at !== -1 && (next === -1 || at < next)) {
        next = at;
        length = term.length;
      }
    }
    if (next === -1) break;

    fragment.append(text.slice(position, next));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(next, next + length);
    fragment.append(mark);
    position = next + length;
  }
  fragment.append(text.slice(position));
  return fragment;
}

function setActive(next: number, scroll = true) {
  const list = getList();
  if (!list || !results.length) return;

  active = (next + results.length) % results.length;
  list.querySelectorAll<HTMLElement>(".search-result").forEach((item, i) => {
    const selected = i === active;
    item.setAttribute("aria-selected", selected ? "true" : "false");
    if (selected) {
      getInput()?.setAttribute("aria-activedescendant", item.id);
      if (scroll) item.scrollIntoView({ block: "nearest" });
    }
  });
}

function render() {
  const list = getList();
  const dialog = getDialog();
  if (!list || !dialog) return;

  const rows: HTMLElement[] = [];
  let group: SearchEntry["kind"] | null = null;

  results.forEach(({ entry, snippet }, i) => {
    if (entry.kind !== group) {
      group = entry.kind;
      const heading = document.createElement("li");
      heading.className = "search-group";
      heading.setAttribute("role", "presentation");
      heading.textContent = GROUP_LABEL[entry.kind];
      rows.push(heading);
    }

    const item = document.createElement("li");
    item.id = `search-result-${i}`;
    item.className = "search-result";
    item.setAttribute("role", "option");
    item.dataset.index = String(i);

    const link = document.createElement("a");
    link.href = entry.href;
    link.tabIndex = -1;
    if (/^https?:/.test(entry.href)) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }

    const title = document.createElement("span");
    title.className = "search-result-title";
    title.append(highlight(entry.title));

    const detail = document.createElement("span");
    detail.className = "search-result-detail";
    detail.append(highlight(snippet ?? entry.description));

    link.append(title, detail);
    item.append(link);
    rows.push(item);
  });

  list.replaceChildren(...rows);

  dialog.toggleAttribute("data-empty", results.length === 0);
  list.scrollTop = 0;
  setActive(0, false);
}

async function update() {
  const query = getInput()?.value ?? "";
  results = find(await loadIndex(), query.trim());
  render();
}

function open() {
  const dialog = getDialog();
  const input = getInput();
  if (!dialog || !input || dialog.open) return;

  input.value = "";
  dialog.showModal();
  update();
}

function close() {
  getDialog()?.close();
}

async function go(result: Result | undefined) {
  if (!result) return;
  const { href } = result.entry;

  // Email: copy the address, say so on its row, then close
  if (href.startsWith("mailto:")) {
    try {
      await navigator.clipboard.writeText(href.slice("mailto:".length));
      const detail = getList()?.querySelector(
        '.search-result[aria-selected="true"] .search-result-detail'
      );
      if (detail) detail.textContent = "copied";
      window.setTimeout(close, 700);
    } catch {
      close();
      window.location.href = href;
    }
    return;
  }

  close();

  // An action: run it here, there is nowhere to go
  if (href === "action:theme") {
    (window as any).toggleTheme?.();
    return;
  }
  if (href === "action:music") {
    await toggleMusic();
    // Lets the navbar's music switch show whether it is playing
    window.dispatchEvent(new CustomEvent("musicchange"));
    return;
  }

  // Another site: a new tab, like the profile links in the footer
  if (/^https?:/.test(href)) {
    window.open(href, "_blank", "noopener,noreferrer");
    return;
  }

  if (href !== window.location.pathname) navigate(href);
}

function isTyping(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target as HTMLElement | null)?.isContentEditable
  );
}

export function initSearch() {
  if ((window as any).__searchInitialized) return;
  (window as any).__searchInitialized = true;

  document.addEventListener("keydown", (event) => {
    const dialog = getDialog();

    // Cmd/Ctrl+K toggles search from anywhere
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      if (dialog?.open) close();
      else open();
      return;
    }

    if (!dialog?.open) {
      if (
        event.key === "/" &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !isTyping(event.target)
      ) {
        event.preventDefault();
        open();
      }
      return;
    }

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setActive(active + 1);
        break;
      case "ArrowUp":
        event.preventDefault();
        setActive(active - 1);
        break;
      case "Enter":
        event.preventDefault();
        go(results[active]);
        break;
    }
  });

  document.addEventListener("input", (event) => {
    if ((event.target as HTMLElement | null)?.id === "search-input") update();
  });

  document.addEventListener("click", (event) => {
    const target = event.target as Element | null;

    if (target?.closest("[data-search-open]")) {
      open();
      return;
    }

    const dialog = getDialog();
    if (!dialog?.open) return;

    // The dialog element itself is only hit on its backdrop
    if (target === dialog) {
      close();
      return;
    }

    const item = target?.closest<HTMLElement>(".search-result");
    if (item) {
      event.preventDefault();
      go(results[Number(item.dataset.index)]);
    }
  });

  // The pointer picks the row it is over, so Enter and click agree
  document.addEventListener("pointermove", (event) => {
    const item = (event.target as Element | null)?.closest<HTMLElement>(
      ".search-result"
    );
    if (item && Number(item.dataset.index) !== active) {
      setActive(Number(item.dataset.index), false);
    }
  });

  // Warm the index once the pointer shows interest in the button
  document.addEventListener(
    "pointerover",
    (event) => {
      if ((event.target as Element | null)?.closest("[data-search-open]")) {
        loadIndex();
      }
    },
    { passive: true }
  );
}
