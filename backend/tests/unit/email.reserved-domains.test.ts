/**
 * Domaines réservés (RFC 2606 / 6761 / 6762) : aucun e-mail n'est jamais transmis à Brevo pour
 * une adresse de test (.test, .invalid, .local, .example, .localhost, example.com/net/org).
 * Le refus est journalisé sans l'adresse complète. axios est simulé : aucun appel réel.
 */
jest.mock('../../src/config/env', () => ({
  env: {
    NODE_ENV: 'production',
    BREVO_API_KEY: 'cle-factice-de-test',
    BREVO_FROM_EMAIL: 'contact@blalinker.com',
    BREVO_FROM_NAME: 'BLA Services',
  },
}));

jest.mock('../../src/config/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('axios', () => ({ __esModule: true, default: { post: jest.fn() } }));

import axios from 'axios';
import { logger } from '../../src/config/logger';
import { sendEmail } from '../../src/config/email';

const post = axios.post as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  post.mockResolvedValue({ data: { messageId: 'x' } });
});

describe('sendEmail : domaines réservés jamais envoyés', () => {
  it.each([
    'qa.test.blalinker@example.com',
    'client@diagnostic.invalid',
    'compte.alpha@seed.blalinker.test',
    'compte.bravo@test.blalinker.local',
    'compte.charlie@demo.example',
    'compte.delta@sub.example.org',
    'compte.echo@example.net',
    'compte.fox@machine.localhost',
    'Compte.Golf@EXAMPLE.COM.',
  ])('%s : aucun appel à Brevo, refus journalisé sans l\'adresse', async (to) => {
    await expect(sendEmail({ to, subject: 'Code', html: '<p>123456</p>' })).resolves.toBe(false);
    expect(post).not.toHaveBeenCalled();
    const logs = JSON.stringify((logger.warn as jest.Mock).mock.calls);
    expect(logs).toMatch(/réservé/);
    expect(logs).not.toContain(to);
    expect(logs).not.toContain(to.split('@')[0]);
  });

  it.each(['jean.dupont@gmail.com', 'contact@blalinker.com', 'x@myexample.com', 'y@example.com.sn'])(
    '%s : envoyé normalement', async (to) => {
      await expect(sendEmail({ to, subject: 'Code', html: '<p>123456</p>' })).resolves.toBe(true);
      expect(post).toHaveBeenCalledTimes(1);
    },
  );
});
