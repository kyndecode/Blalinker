/**
 * E4 (A-D16) : compteur sous les listes accordé au nombre (« 1 prestataire », « 0 réservation »,
 * « 2 prestataires »), au lieu d'un libellé toujours au pluriel (« 1 prestataires »).
 * Règles du français (0 et 1 au singulier) et de l'anglais (1 seul au singulier).
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Pagination from '../components/ui/Pagination';
import { countLabel } from '../i18n/count';

const PROVIDERS = { one: 'prestataire', other: 'prestataires' };
const counter = () => screen.getByRole('navigation', { name: 'Pagination' }).querySelector('span')?.textContent?.replace(/\s/g, ' ');

describe('compteur de la pagination (E4)', () => {
  it.each([
    [0, '0 prestataire'],
    [1, '1 prestataire'],
    [2, '2 prestataires'],
    [1200, '1 200 prestataires'],
  ])('%i -> « %s »', (total, expected) => {
    render(<Pagination page={1} totalPages={1} total={total} noun={PROVIDERS} onChange={vi.fn()} />);
    expect(counter()).toBe(expected);
  });

  it('sans total : aucun compteur', () => {
    render(<Pagination page={1} totalPages={1} noun={PROVIDERS} onChange={vi.fn()} />);
    expect(counter()).toBe('');
  });

  it('règles du français et de l’anglais', () => {
    expect(countLabel(0, { one: 'réservation', other: 'réservations' }, 'fr')).toBe('0 réservation');
    expect(countLabel(1, { one: 'signalement', other: 'signalements' }, 'fr')).toBe('1 signalement');
    expect(countLabel(0, { one: 'booking', other: 'bookings' }, 'en')).toBe('0 bookings');
    expect(countLabel(1, { one: 'booking', other: 'bookings' }, 'en')).toBe('1 booking');
    expect(countLabel(3, { one: 'booking', other: 'bookings' }, 'en')).toBe('3 bookings');
  });
});
