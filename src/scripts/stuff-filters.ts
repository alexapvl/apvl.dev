import type { ProjectRole } from "../utils/project-status";
import { centreStuffRow, initStuffLoop } from "./stuff-loop";

type RoleFilter = "all" | ProjectRole;

function isStuffPage(pathname = window.location.pathname): boolean {
  return pathname.replace(/\/$/, "") === "/stuff";
}

const ROLE_KEY = "stuff-role";

/** The filter last chosen on /stuff in this tab, or null for "all". */
export function getRememberedRole(): string | null {
  try {
    return sessionStorage.getItem(ROLE_KEY);
  } catch {
    return null;
  }
}

function rememberRole(role: RoleFilter) {
  try {
    if (role === "all") sessionStorage.removeItem(ROLE_KEY);
    else sessionStorage.setItem(ROLE_KEY, role);
  } catch {
    // Storage unavailable: the filter just won't survive opening a project
  }
}

function getStuffPathname(): string {
  return window.location.pathname;
}

function getAvailableRoles(root: HTMLElement): ProjectRole[] {
  const value = root.dataset.stuffRoles ?? "";
  return value
    .split(",")
    .map((role) => role.trim())
    .filter(Boolean) as ProjectRole[];
}

function getRoleFromUrl(availableRoles: ProjectRole[]): RoleFilter {
  const value = new URLSearchParams(window.location.search).get("role");
  if (!value || value === "all") return "all";
  if (availableRoles.includes(value as ProjectRole)) {
    return value as ProjectRole;
  }
  return "all";
}

function updateUrl(role: RoleFilter) {
  const params = new URLSearchParams();
  if (role !== "all") params.set("role", role);

  const query = params.toString();
  const pathname = getStuffPathname();
  const nextUrl = query ? `${pathname}?${query}` : pathname;
  const currentUrl = `${pathname}${window.location.search}`;

  if (nextUrl !== currentUrl) {
    history.replaceState(null, "", nextUrl);
  }
}

function applyFilters(root: HTMLElement) {
  const grid = root.querySelector<HTMLElement>("[data-stuff-grid]");
  const emptyState = root.querySelector<HTMLElement>("[data-stuff-empty]");
  if (!grid) return;

  const availableRoles = getAvailableRoles(root);
  const role = getRoleFromUrl(availableRoles);
  const items = [...grid.querySelectorAll<HTMLElement>("[data-stuff-item]")];

  let visibleCount = 0;

  for (const item of items) {
    const matchesRole = role === "all" || item.dataset.role === role;
    item.hidden = !matchesRole;
    if (matchesRole) visibleCount += 1;
  }

  if (emptyState) {
    emptyState.hidden = visibleCount > 0;
  }

  root.querySelectorAll<HTMLButtonElement>("[data-stuff-role]").forEach((btn) => {
    const isActive = btn.dataset.stuffRole === role;
    btn.classList.toggle("is-active", isActive);
    btn.setAttribute("aria-pressed", String(isActive));
  });

  const current = root.querySelector<HTMLElement>("[data-stuff-current]");
  if (current) current.textContent = role;

  updateUrl(role);
  rememberRole(role);
}

function setupPopstateListener() {
  const win = window as Window & { __stuffFiltersPopstate?: boolean };
  if (win.__stuffFiltersPopstate) return;

  win.__stuffFiltersPopstate = true;
  window.addEventListener("popstate", () => {
    if (!isStuffPage()) return;
    const root = document.querySelector<HTMLElement>("[data-stuff-filters]");
    if (!root) return;
    applyFilters(root);
    centreStuffRow(true);
  });
}

export function initStuffFilters() {
  const root = document.querySelector<HTMLElement>("[data-stuff-filters]");
  if (!root || root.dataset.initialized === "true") return;

  root.dataset.initialized = "true";
  setupPopstateListener();

  root.addEventListener("click", (event) => {
    const target = (event.target as Element | null)?.closest("button");
    if (!target) return;

    const nextRole = target.dataset.stuffRole as RoleFilter | undefined;
    if (!nextRole) return;

    updateUrl(nextRole);
    applyFilters(root);
    centreStuffRow(true);
  });

  applyFilters(root);
  initStuffLoop();
}
