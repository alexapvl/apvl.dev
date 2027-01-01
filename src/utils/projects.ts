import { getCollection, type CollectionEntry } from "astro:content";
import { projectMeta } from "../data/project-meta";
import { getActivityTimestamp } from "./project-status";

export type Project = CollectionEntry<"stuff">;

function activity(project: Project): number {
  return getActivityTimestamp(
    project.data.pubDate,
    project.data.lastTouched,
    projectMeta[project.slug]
  );
}

/** All projects, most recently active first. The order /stuff shows them in. */
export async function getProjects(): Promise<Project[]> {
  return (await getCollection("stuff")).sort(
    (a, b) => activity(b) - activity(a)
  );
}
