import type { Request, Response, NextFunction } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';

type Source = 'body' | 'query' | 'params';

/**
 * Generic Zod validasyon middleware.
 *
 * Kullanım:
 *   router.post('/login', validate(loginBodySchema), authController.login);
 *
 * Başarılı doğrulamada parse edilmiş veri req[source]'a yazılır.
 * Hata varsa errorHandler'a ZodError fırlatılır (oradan 400 yanıtı dönülür).
 *
 * NOT: Tip parametresi olarak ZodTypeAny kullanıyoruz çünkü
 * z.union, z.discriminatedUnion gibi yapılar ZodSchema<T> ile tam uyuşmuyor.
 * Tip güvenliği controller'larda cast ile sağlanıyor.
 */
export function validate(schema: ZodTypeAny, source: Source = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[source]);

    if (!result.success) {
      return next(result.error as ZodError);
    }

    // Parse edilmiş (transform uygulanmış) veriyi yerine yaz
    (req as unknown as Record<Source, unknown>)[source] = result.data;
    next();
  };
}
