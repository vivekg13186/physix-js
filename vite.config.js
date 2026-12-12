// Fills in the site's own address in index.html so link previews (og:image etc.) get a full URL,
// which WhatsApp, Slack, X and Facebook need. On Vercel it uses the production domain automatically;
// set SITE_URL (e.g. https://physix.app) to override, for example after adding your own domain.
import { defineConfig } from 'vite';

const site = () => {
  const raw = process.env.SITE_URL || process.env.VERCEL_PROJECT_PRODUCTION_URL || '';
  if (!raw) return '';
  return (/^https?:\/\//.test(raw) ? raw : `https://${raw}`).replace(/\/$/, '');
};

export default defineConfig({
  plugins: [{
    name: 'site-url',
    transformIndexHtml: (html) => html.replaceAll('__SITE_URL__', site()),
  }],
});
