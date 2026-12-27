/**
 * Défauts d'affichage corrigés le 2026-12-27 :
 * - graphique « Activité quotidienne » vide (barres en % dans une colonne sans hauteur) ;
 * - tableau `sr-only` qui allongeait le tableau de bord d'environ 1 200 px (un tableau ignore
 *   height:1px : il faut envelopper le tableau dans le bloc sr-only) ;
 * - classe Tailwind invalide à double opacité (« border-white/10/60 ») dans Contacts.
 */
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../services/api', () => ({ default: apiMock }));

import TrendsPanel from '../components/TrendsPanel';

const TRENDS = {
  currency: 'XOF',
  metrics: [{ key: 'signups', current: 10, previous: 8, deltaPercent: 25 }],
  daily: [
    { day: '2026-12-01', signups: 2, bookings: 6 },
    { day: '2026-12-02', signups: 4, bookings: 4 },
    { day: '2026-12-03', signups: 0, bookings: 1 },
  ],
};

describe('graphique « Activité quotidienne »', () => {
  it('colonnes à pleine hauteur et barres proportionnelles ; tableau accessible sans allonger la page', async () => {
    apiMock.get.mockResolvedValue({ data: TRENDS });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<QueryClientProvider client={client}><TrendsPanel /></QueryClientProvider>);

    const chart = await screen.findByTestId('daily-chart');
    expect(chart.className).not.toContain('items-end'); // colonnes étirées sur la hauteur du graphique
    const columns = [...chart.children] as HTMLElement[];
    expect(columns).toHaveLength(3);
    for (const column of columns) expect(column.className).toContain('h-full');
    // Colonne la plus haute (8 au total) : 6/8 = 75 % et 2/8 = 25 %.
    const [bookings, signups] = [...columns[0].children] as HTMLElement[];
    expect(bookings.style.height).toBe('75%');
    expect(signups.style.height).toBe('25%');

    const wrapper = screen.getByTestId('daily-table');
    expect(wrapper.className).toContain('sr-only');
    const table = wrapper.querySelector('table') as HTMLTableElement;
    expect(table.className).not.toContain('sr-only');
    expect(screen.getByRole('table', { name: 'Activité quotidienne' })).toBe(table);
    expect(table.querySelectorAll('tbody tr')).toHaveLength(3);
  });
});

describe('classes Tailwind valides', () => {
  it('aucune couleur à double opacité (ex. « border-white/10/60 », ignorée par Tailwind)', () => {
    const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/test/**'], { query: '?raw', import: 'default', eager: true });
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const DOUBLE = /(?:^|[\s'"`])((?:[a-z-]+:)*(?:bg|text|border|ring|divide|outline|shadow|fill|stroke|placeholder|from|via|to)-[a-z0-9-]+\/\d+\/\d+)(?=[\s'"`]|$)/gm;
    const offenders = Object.entries(sources).flatMap(([file, text]) => [...text.matchAll(DOUBLE)].map((m) => `${file}: ${m[1]}`));
    expect(offenders).toEqual([]);
  });
});
