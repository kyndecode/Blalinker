/** SEC-14 : chaque entrée du journal porte une empreinte HMAC de l'IP (64 caractères hexadécimaux). */
const create = jest.fn().mockResolvedValue({});
jest.mock('../../src/config/database', () => ({ prisma: { auditLog: { create: (...a: unknown[]) => create(...a) } } }));

import { writeAudit, hashIp } from '../../src/utils/audit.util';

describe('journal d\'audit : IP hachée', () => {
  beforeEach(() => create.mockClear());

  it('ip_hash = HMAC stable, différent de l\'IP et d\'un simple SHA-256', async () => {
    const h = hashIp('203.0.113.7');
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(hashIp('203.0.113.7')).toBe(h);
    expect(hashIp('203.0.113.8')).not.toBe(h);
    const { createHash } = await import('crypto');
    expect(h).not.toBe(createHash('sha256').update('203.0.113.7').digest('hex'));
  });

  it('écrit ip_hash avec chaque entrée ; aucune empreinte sans IP', async () => {
    await writeAudit({ action: 'test.action', ip: '203.0.113.7' });
    expect(create.mock.calls[0][0].data.ipHash).toBe(hashIp('203.0.113.7'));
    await writeAudit({ action: 'test.action' });
    expect(create.mock.calls[1][0].data.ipHash).toBeNull();
  });
});
