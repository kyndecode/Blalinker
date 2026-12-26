import { Request, Response, NextFunction } from 'express';
import { z, ZodType, ZodError } from 'zod';

/** Identifiant de la base (UUID, toutes versions : PostgreSQL accepte toute forme 8-4-4-4-12). */
const idSchema = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

/**
 * Paramètre d'adresse qui doit être un identifiant (à brancher avec `router.param('id', …)`) :
 * une valeur mal formée ne peut désigner aucune ressource -> 404, au lieu d'une erreur 500
 * renvoyée par la base.
 */
export function idParam(notFoundMessage = 'Ressource introuvable') {
  return (_req: Request, res: Response, next: NextFunction, value: unknown) => {
    if (idSchema.safeParse(value).success) return next();
    return res.status(404).json({ error: notFoundMessage, code: 'NOT_FOUND' });
  };
}

/**
 * Middleware de validation Zod pour body, query et params.
 * Retourne des erreurs de validation formatées (422).
 */
export function validate(schema: ZodType, source: 'body' | 'query' | 'params' = 'body') {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      const errors = formatZodErrors(result.error);
      return res.status(422).json({
        error: 'Données invalides',
        code:  'VALIDATION_ERROR',
        errors,
      });
    }
    req[source] = result.data;
    next();
  };
}

function formatZodErrors(err: ZodError): Record<string, string[]> {
  const formatted: Record<string, string[]> = {};
  for (const issue of err.issues) {
    const key = issue.path.join('.') || 'root';
    if (!formatted[key]) formatted[key] = [];
    formatted[key].push(issue.message);
  }
  return formatted;
}
