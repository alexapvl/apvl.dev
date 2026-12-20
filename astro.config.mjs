// @ts-check
import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';

// https://astro.build/config
export default defineConfig({
  site: 'https://apvl.dev',
  integrations: [mdx(), sitemap()],
  // Needed to prefetch neighbouring projects from script (astro:prefetch)
  prefetch: true,
});
