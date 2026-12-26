/**
 * Catégories créées au démarrage sur une base VIDE : noms correctement accentués, slugs du
 * seed, clés d'icône reconnues par le site (CategoryIcon). Une base qui a déjà des catégories
 * n'est jamais modifiée.
 */
import { DEFAULT_CATEGORIES, ensureDefaultCategories } from '../../src/config/defaultCategories';

const SITE_ICON_KEYS = ['building', 'transport', 'beauty', 'education', 'cleaning', 'digital', 'repair', 'jobs'];

describe('catégories par défaut', () => {
  it('8 catégories : slugs du seed, clés d\'icône du site, noms accentués', () => {
    expect(DEFAULT_CATEGORIES.map((c) => c.slug)).toEqual([
      'batiment', 'transport', 'beaute', 'education', 'nettoyage-menage', 'numerique', 'reparation', 'emploi',
    ]);
    expect(DEFAULT_CATEGORIES.map((c) => c.iconUrl)).toEqual(SITE_ICON_KEYS);
    const names = DEFAULT_CATEGORIES.map((c) => c.name);
    expect(names).toEqual(expect.arrayContaining(['Bâtiment & Travaux', 'Transport & Déplacement', 'Beauté & Bien-être', 'Éducation & Formation']));
    for (const name of names) {
      expect(name).not.toMatch(/\b(Batiment|Deplacement|Beaute|Bien-etre|Education|Reparation)\b/);
    }
  });

  it('base vide : les 8 catégories sont créées (sans doublon)', async () => {
    const prisma = { category: { count: jest.fn().mockResolvedValue(0), createMany: jest.fn().mockResolvedValue({ count: 8 }) } };
    await expect(ensureDefaultCategories(prisma as never)).resolves.toBe(8);
    expect(prisma.category.createMany).toHaveBeenCalledWith({
      data: DEFAULT_CATEGORIES.map((c) => ({ ...c, isActive: true })),
      skipDuplicates: true,
    });
  });

  it('base avec des catégories : rien n\'est créé ni modifié', async () => {
    const prisma = { category: { count: jest.fn().mockResolvedValue(4), createMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() } };
    await expect(ensureDefaultCategories(prisma as never)).resolves.toBe(0);
    expect(prisma.category.createMany).not.toHaveBeenCalled();
    expect(prisma.category.update).not.toHaveBeenCalled();
    expect(prisma.category.updateMany).not.toHaveBeenCalled();
  });

  it('server.ts n\'écrit plus de noms sans accents ni de liste propre', () => {
    const fs = jest.requireActual('node:fs') as typeof import('node:fs');
    const path = jest.requireActual('node:path') as typeof import('node:path');
    const server = fs.readFileSync(path.join(__dirname, '../../src/server.ts'), 'utf8');
    expect(server).not.toMatch(/Batiment & Travaux|Beaute & Bien-etre|Transport & Deplacement/);
    expect(server).toMatch(/ensureDefaultCategories\(/);
  });
});
