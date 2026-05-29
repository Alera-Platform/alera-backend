import type { Request, Response, NextFunction } from 'express';
import { HttpError } from '../utils/HttpError.js';
import type { Role } from '../types/auth.js';

/**
 * Rol bazlı erişim kontrolü middleware fabrikası.
 *
 * Kullanım:
 *   router.get('/admin/users',
 *     authenticate,                  // önce kimliği doğrula
 *     requireRole('admin'),          // sonra rol kontrolü
 *     adminController.listUsers
 *   );
 *
 *   // Birden çok rol:
 *   router.delete('/devices/:id',
 *     authenticate,
 *     requireRole('admin', 'user'),
 *     deviceController.delete
 *   );
 *
 * NOT: Bu middleware ÖNCE `authenticate`'tan sonra mount edilmelidir.
 * Aksi halde req.user yok → 401 fırlatır.
 */
export function requireRole(...allowed: Role[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      // Programlama hatası: authenticate'tan önce kullanıldı
      return next(
        new HttpError(401, 'Kimlik doğrulama gerekli'),
      );
    }

    if (!allowed.includes(req.user.role)) {
      return next(
        new HttpError(
          403,
          `Bu kaynağa erişim için yetki yetersiz (gerekli: ${allowed.join(' veya ')})`,
        ),
      );
    }

    next();
  };
}
