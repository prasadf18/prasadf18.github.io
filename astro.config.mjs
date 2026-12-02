import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://prasadf18.github.io',
  base: '/',
  // these pages now live in the vault
  redirects: {
    '/origin-story': '/vault/#origin-story',
    '/collection': '/vault/#collection',
    // technical notes are part of the blog now
    '/technical': '/blogs',
  },
});
