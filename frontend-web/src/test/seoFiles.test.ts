/**
 * Fichiers SEO statiques (SEO-05, SEO-06, SEO-07) : robots.txt couvre tous les espaces privés,
 * sitemap limité aux pages publiques avec date de mise à jour, données structurées complètes
 * (Organization + WebSite) au nom de la marque.
 */
import { describe, expect, it } from 'vitest';
import robots from '../../public/robots.txt?raw';
import sitemap from '../../public/sitemap.xml?raw';
import indexHtml from '../../index.html?raw';
import { BRAND_NAME, SITE_URL } from '../config/site';

const PUBLIC_ROUTES = ['/', '/search', '/about', '/help', '/contact', '/legal-notice', '/privacy', '/terms'];

describe('robots.txt', () => {
  it('espaces privés interdits à l’exploration, sitemap déclaré', () => {
    for (const path of ['/dashboard', '/bookings', '/profile', '/notifications', '/verify']) {
      expect(robots).toMatch(new RegExp(`^Disallow: ${path}$`, 'm'));
    }
    expect(robots).toMatch(new RegExp(`^Sitemap: ${SITE_URL}/sitemap.xml$`, 'm'));
  });
});

describe('sitemap.xml', () => {
  it('pages publiques seulement, chacune avec sa date de mise à jour', () => {
    const urls = [...sitemap.matchAll(/<url>([\s\S]*?)<\/url>/g)].map((m) => m[1]);
    const locs = urls.map((u) => u.match(/<loc>([^<]+)<\/loc>/)?.[1]);
    expect(locs).toEqual(PUBLIC_ROUTES.map((p) => `${SITE_URL}${p}`));
    for (const u of urls) expect(u).toMatch(/<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  });
});

describe('données structurées', () => {
  const blocks = [...indexHtml.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .flatMap((m) => { const data = JSON.parse(m[1]); return Array.isArray(data) ? data : data['@graph'] ?? [data]; });

  it('Organization au nom de la marque, logo PNG, Afrique sans liste de pays', () => {
    const org = blocks.find((b) => b['@type'] === 'Organization');
    expect(org.name).toBe(BRAND_NAME);
    expect(org.alternateName).toBe('BLA Services');
    expect(org.logo).toBe(`${SITE_URL}/icon-512.png`);
    expect(org.areaServed).toEqual({ '@type': 'Continent', name: 'Africa' });
  });

  it('WebSite : nom affiché par les moteurs, deux langues', () => {
    const site = blocks.find((b) => b['@type'] === 'WebSite');
    expect(site).toBeDefined();
    expect(site.name).toBe(BRAND_NAME);
    expect(site.url).toBe(`${SITE_URL}/`);
    expect(site.inLanguage).toEqual(['fr', 'en']);
  });
});
