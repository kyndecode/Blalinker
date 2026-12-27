/**
 * Messages d'erreur du serveur dans la langue du site (E2E-06, E2E-13, E2E-14, I18N-08) :
 * le serveur répond en français ; sur le site anglais, le message vient du CODE renvoyé
 * (errors.codes.*) ou de la catégorie de l'erreur, jamais du texte français.
 * « Adresse e-mail déjà utilisée » est rattachée au champ e-mail.
 */
import { AxiosError } from 'axios';
import i18next from 'i18next';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import fr from '../../i18n/fr.json';
import en from '../../i18n/en.json';
import { classifyApiError, getApiErrorMessage } from '../../utils/apiError';

const httpError = (status: number, data: Record<string, unknown> = {}) =>
  Object.assign(new AxiosError(`HTTP ${status}`, 'ERR_BAD_REQUEST'), { response: { status, data } });

beforeAll(async () => {
  if (!i18next.isInitialized) await i18next.init({ lng: 'fr', fallbackLng: 'fr', resources: { fr: { translation: fr } }, interpolation: { escapeValue: false } });
  i18next.addResourceBundle('fr', 'translation', fr, true, true);
  i18next.addResourceBundle('en', 'translation', en, true, true);
});
afterEach(async () => { await i18next.changeLanguage('fr'); });

describe('site en anglais', () => {
  it('P-D15 : 409 SERVICE_ALREADY_EXISTS traduit (au lieu de « information changed in the meantime »)', async () => {
    await i18next.changeLanguage('en');
    const msg = getApiErrorMessage(httpError(409, { error: 'Vous proposez déjà un service dans cette catégorie.', code: 'SERVICE_ALREADY_EXISTS' }));
    expect(msg).toBe(en.errors.codes.SERVICE_ALREADY_EXISTS);
    expect(msg).not.toBe(en.errors.conflict);
  });

  it('P-D10 : 409 BOOKING_DATE_PASSED traduit (au lieu du message générique des conflits)', async () => {
    await i18next.changeLanguage('en');
    const msg = getApiErrorMessage(httpError(409, { error: 'La date souhaitée pour cette demande est déjà passée.', code: 'BOOKING_DATE_PASSED' }));
    expect(msg).toBe(en.errors.codes.BOOKING_DATE_PASSED);
    expect(msg).not.toBe(en.errors.conflict);
  });

  it('E1 : service d’une catégorie retirée (409 SERVICE_CATEGORY_INACTIVE, 404 CATEGORY_UNAVAILABLE) traduit', async () => {
    await i18next.changeLanguage('en');
    const booking = getApiErrorMessage(httpError(409, { error: 'Ce service n’est plus proposé : sa catégorie a été retirée du site.', code: 'SERVICE_CATEGORY_INACTIVE' }));
    expect(booking).toBe(en.errors.codes.SERVICE_CATEGORY_INACTIVE);
    expect(booking).not.toBe(en.errors.conflict);
    const category = getApiErrorMessage(httpError(404, { error: 'Catégorie introuvable ou inactive', code: 'CATEGORY_UNAVAILABLE' }));
    expect(category).toBe(en.errors.codes.CATEGORY_UNAVAILABLE);
  });

  it('429 avec code : texte anglais du code (plus « Trop de requêtes »)', async () => {
    await i18next.changeLanguage('en');
    const msg = getApiErrorMessage(httpError(429, { error: 'Trop de requêtes. Veuillez réessayer dans quelques minutes.', code: 'RATE_LIMIT_EXCEEDED' }));
    expect(msg).toBe(en.errors.codes.RATE_LIMIT_EXCEEDED);
  });

  it('401 sans code : catégorie traduite (plus « Identifiants incorrects »)', async () => {
    await i18next.changeLanguage('en');
    expect(getApiErrorMessage(httpError(401, { error: 'Identifiants incorrects' }))).toBe(en.errors.unauthorized);
  });

  it('409 métier sans code connu : catégorie traduite', async () => {
    await i18next.changeLanguage('en');
    expect(getApiErrorMessage(httpError(409, { error: 'Réservation déjà acceptée.' }))).toBe(en.errors.conflict);
  });

  it('422 : messages de champ français remplacés par un message anglais', async () => {
    await i18next.changeLanguage('en');
    const c = classifyApiError(httpError(422, { error: 'Données invalides', errors: { email: ['Email invalide'] } }));
    expect(c.fieldErrors.email).toBe(en.errors.field_invalid);
    expect(c.message).toBe(en.errors.field_invalid);
  });
});

describe('adresse ou numéro déjà utilisés', () => {
  it('réponse actuelle du serveur (409 DUPLICATE « Ce email est deja utilise ») : champ e-mail, texte correct', () => {
    const c = classifyApiError(httpError(409, { error: 'Ce email est deja utilise', code: 'DUPLICATE' }));
    expect(c.fieldErrors).toEqual({ email: fr.errors.codes.EMAIL_TAKEN });
    expect(c.message).toBe(fr.errors.codes.EMAIL_TAKEN);
  });

  it('code EMAIL_TAKEN / PHONE_TAKEN (forme cible) et anglais', async () => {
    await i18next.changeLanguage('en');
    expect(classifyApiError(httpError(409, { error: 'x', code: 'EMAIL_TAKEN' })).fieldErrors.email).toBe(en.errors.codes.EMAIL_TAKEN);
    expect(classifyApiError(httpError(409, { error: 'Ce telephone est deja utilise', code: 'DUPLICATE' })).fieldErrors.phone).toBe(en.errors.codes.PHONE_TAKEN);
  });
});

describe('site en français', () => {
  it('E3 : codes dont le texte du site fait foi : traduction du code, jamais le texte du serveur', () => {
    const duplicate = getApiErrorMessage(httpError(409, { error: 'Vous proposez déjà un service dans cette catégorie : modifiez-le plutôt que d’en créer un nouveau.', code: 'SERVICE_ALREADY_EXISTS' }));
    expect(duplicate).toBe(fr.errors.codes.SERVICE_ALREADY_EXISTS);
    expect(duplicate).toMatch(/sous-catégorie/);
    const inactive = getApiErrorMessage(httpError(409, { error: 'Texte du serveur', code: 'SERVICE_CATEGORY_INACTIVE' }));
    expect(inactive).toBe(fr.errors.codes.SERVICE_CATEGORY_INACTIVE);
  });

  it('message précis du serveur (français) gardé ; texte du code seulement s’il manque', () => {
    expect(getApiErrorMessage(httpError(403, { error: 'Mot de passe actuel requis.', code: 'CURRENT_PASSWORD_REQUIRED' }))).toBe('Mot de passe actuel requis.');
    expect(getApiErrorMessage(httpError(403, { code: 'CURRENT_PASSWORD_REQUIRED' }))).toBe(fr.errors.codes.CURRENT_PASSWORD_REQUIRED);
    expect(getApiErrorMessage(httpError(401, { error: 'Identifiants incorrects' }))).toBe('Identifiants incorrects');
  });
});

describe('messages de validation par défaut du serveur (anglais technique, P-D3)', () => {
  it('site français : « Too small: expected number to be >0 » devient « Vérifiez ce champ. »', () => {
    const c = classifyApiError(httpError(422, { error: 'Données invalides', code: 'VALIDATION_ERROR', errors: { price: ['Too small: expected number to be >0'], title: ['Le titre est trop court'] } }));
    expect(c.fieldErrors.price).toBe(fr.errors.field_invalid);
    expect(c.fieldErrors.title).toBe('Le titre est trop court');
    expect(c.message).toBe(fr.errors.field_invalid);
  });

  it.each(['Invalid input: expected number, received string', 'Too big: expected number to be <=70', 'Invalid email address', 'Required', 'Expected number, received nan'])(
    'site français : « %s » n’est jamais affiché', (raw) => {
      const c = classifyApiError(httpError(422, { error: 'Données invalides', errors: { field: [raw] } }));
      expect(c.fieldErrors.field).toBe(fr.errors.field_invalid);
    });
});
