import type { APIRoute } from "astro";
import { getCollection } from "astro:content";
import { getProjects } from "../utils/projects";
import type { SearchEntry } from "../scripts/search";

/** MDX source reduced to the words a reader sees. */
function plainText(source: string): string {
  return source
    .replace(/^(import|export)\s.*$/gm, " ")
    .replace(/```[a-z]*\n?/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^#+\s*/gm, "")
    .replace(/[*_`>|]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

// The search index: every page a visitor can land on, built with the site.
export const GET: APIRoute = async () => {
  const projects = await getProjects();
  const posts = (
    await getCollection("thoughts", ({ data }) => !data.draft)
  ).sort((a, b) => b.data.pubDate.valueOf() - a.data.pubDate.valueOf());

  const entries: SearchEntry[] = [
    {
      kind: "page",
      title: "home",
      href: "/",
      description: "welcome to my personal corner of the internet",
      tags: [],
      // Mirrors the intro in components/Hero.astro
      text: "hello, I'm alex. I enjoy building stuff and sharing my thoughts. I'm a software developer from Cluj-Napoca. I build software at ROBITE, make my own apps and tools, build stuff for people and contribute to OSS.",
    },
    {
      kind: "page",
      title: "stuff",
      href: "/stuff",
      description: "everything I've built",
      // Other words people type for this page; matched, never shown
      tags: ["projects", "portfolio", "work", "apps", "tools", "client work"],
      text: "",
    },
    {
      kind: "page",
      title: "thoughts",
      href: "/thoughts",
      description: "everything I've written",
      tags: ["blog", "newsletter", "posts", "writing", "articles", "notes"],
      text: "",
    },
    {
      kind: "page",
      title: "credits",
      href: "/credits",
      description: "people whose work shaped this website",
      tags: ["inspiration", "thanks", "attribution"],
      text: "",
    },
    ...projects.map((project) => ({
      kind: "stuff" as const,
      title: project.data.title,
      href: `/stuff/${project.slug}`,
      description: project.data.description,
      tags: project.data.tech ?? [],
      text: plainText(project.body),
    })),
    ...posts.map((post) => ({
      kind: "thought" as const,
      title: post.data.title,
      href: `/thoughts/${post.slug}`,
      description: post.data.description,
      tags: post.data.tags ?? [],
      text: plainText(post.body),
    })),
    // Profiles: these open in a new tab; email copies the address instead
    {
      kind: "social",
      title: "X",
      href: "https://x.com/alexapvl",
      description: "@alexapvl",
      tags: ["twitter", "socials"],
      text: "",
    },
    {
      kind: "social",
      title: "linkedin",
      href: "https://linkedin.com/in/alexapvl",
      description: "in/alexapvl",
      tags: ["socials", "cv", "resume"],
      text: "",
    },
    {
      kind: "social",
      title: "github",
      href: "https://github.com/alexapvl",
      description: "alexapvl",
      tags: ["socials", "code", "repos", "git"],
      text: "",
    },
    {
      kind: "social",
      title: "email",
      href: "mailto:alex@apvl.dev",
      description: "alex@apvl.dev - copies the address",
      tags: ["socials", "mail", "contact", "reach out"],
      text: "",
    },
    // Things the site can do; search.ts runs them instead of following a link
    {
      kind: "action",
      title: "toggle music",
      href: "action:music",
      description: "play or pause the background music",
      tags: ["sound", "audio", "song", "play", "pause", "mute"],
      text: "",
    },
    {
      kind: "action",
      title: "toggle theme",
      href: "action:theme",
      description: "switch between dark and light",
      tags: ["dark", "light", "mode", "appearance", "colors"],
      text: "",
    },
  ];

  return new Response(JSON.stringify(entries), {
    headers: { "Content-Type": "application/json" },
  });
};
