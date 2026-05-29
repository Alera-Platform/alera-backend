import type { Request, Response, NextFunction } from 'express';
import { verifyToken } from '../services/auth.service.js';
import { HttpError } from '../utils/HttpError.js';

/**
 * Express Request tipini req.user içerecek şekilde genişlet.
 * Bu sayede tüm controller'lar req.user'a tip-güvenli erişebilir.
 */
declare module 'express-serve-static-core' {
  interface Request {
    user?: {
      id: string;
      role: import('../types/auth.js').Role;
    };
  }
}

/**
 * Authorization header'ı parse et.
 * Format: "Bearer <token>"
 */
function extractToken(header: string | undefined): string | null {
  if (!header) return null;
  const parts = header.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') return null;
  return parts[1] ?? null;
}

/**
 * authenticate middleware.
 *
 * Geçerli bir Bearer token yoksa 401 fırlatır.
 * Token doğruysa req.user'ı doldurur ve sonraki middleware'e geçer.
 *
 * Kullanım:
 *   router.get('/me', authenticate, authController.me);
 */
export function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const token = extractToken(req.headers.authorization);

  if (!token) {
    return next(
      new HttpError(401, 'Kimlik doğrulama gerekli (Bearer token yok)'),
    );
  }

  const payload = verifyToken(token);
  if (!payload) {
    return next(new HttpError(401, 'Geçersiz veya süresi dolmuş token'));
  }

  req.user = {
    id: payload.sub,
    role: payload.role,
  };

  next();
}
