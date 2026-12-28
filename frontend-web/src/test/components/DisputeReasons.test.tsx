/**
 * Motifs de litige (I18N-06) : chaque libellé correspond au code enregistré par le serveur. Avant,
 * « Comportement inapproprié » envoyait « harassment », « Autre comportement problématique »
 * envoyait « inappropriate » et « Travail non conforme » envoyait « other ».
 */
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DisputeDialog } from '../../components/booking/BookingDialogs';
import { tr } from '../tr';

describe('motifs de litige', () => {
  it('libellé = code du serveur ; « Autre problème » par défaut', () => {
    render(<DisputeDialog open onClose={vi.fn()} busy={false} error={null} onSubmit={vi.fn()} />);
    const select = within(screen.getByRole('dialog')).getByRole('combobox');
    const options = within(select).getAllByRole('option').map((o) => [o.getAttribute('value'), o.textContent]);
    expect(options).toEqual([
      ['no_show', tr('booking_dialogs.dispute_reasons.no_show')],
      ['fraud', tr('booking_dialogs.dispute_reasons.fraud')],
      ['harassment', tr('booking_dialogs.dispute_reasons.harassment')],
      ['inappropriate', tr('booking_dialogs.dispute_reasons.inappropriate')],
      ['other', tr('booking_dialogs.dispute_reasons.other')],
    ]);
    expect(select).toHaveValue('other');
    expect(tr('booking_dialogs.dispute_reasons.harassment')).toBe('Harcèlement');
    expect(tr('booking_dialogs.dispute_reasons.inappropriate')).toBe('Comportement inapproprié');
  });
});
