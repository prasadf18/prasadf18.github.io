import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://starvoy.in',
  base: '/',
  integrations: [
    // the vault is private, so keep it out of the sitemap
    sitemap({ filter: (page) => !page.includes('/vault') }),
  ],
  // these pages now live in the vault
  redirects: {
    '/origin-story': '/vault/#origin-story',
    '/collection': '/vault/#collection',
    // technical notes are part of the blog now
    '/technical': '/archive',
    '/blogs': '/archive',
  },
});
