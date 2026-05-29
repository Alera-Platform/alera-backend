import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import mongoose from 'mongoose';
import { HttpError } from '../utils/HttpError.js';
import { logger } from '../utils/logger.js';
import { env } from '../config/env.js';

/**
 * Standart hata yanıt formatı.
 * Tüm hatalar bu yapıda döner; istemciler tutarlı şekilde işleyebilir.
 */
interface ErrorResponseBody {
  success: false;
  error: {
    message: string;
    code: string;
    details?: unknown;
    stack?: string; // sadece development'ta
  };
}

/**
 * Rota bulunamadı (404) handler'ı.
 * Tüm route'lardan sonra mount edilir.
 */
export function notFoundHandler(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  next(new HttpError(404, `Kaynak bulunamadı: ${req.method} ${req.originalUrl}`));
}

/**
 * Merkezi hata yakalayıcı middleware.
 * Express, 4 parametreli fonksiyonları hata middleware'i olarak tanır.
 *
 * Hata tipine göre uygun HTTP kodu ve mesaj üretir:
 *  - HttpError    → kendi statusCode'u
 *  - ZodError     → 400 (validation)
 *  - Mongoose CastError    → 400
 *  - Mongoose ValidationError → 400
 *  - Mongoose Duplicate Key (11000) → 409
 *  - Diğer        → 500 (programlama hatası)
 */
export function errorHandler(
  err: Error,
  req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction,
): void {
  let statusCode = 500;
  let message = 'Beklenmedik bir sunucu hatası oluştu';
  let code = 'INTERNAL_SERVER_ERROR';
  let details: unknown = undefined;

  if (err instanceof HttpError) {
    statusCode = err.statusCode;
    message = err.message;
    code = `HTTP_${err.statusCode}`;
    details = err.details;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    message = 'Doğrulama hatası';
    code = 'VALIDATION_ERROR';
    details = err.flatten();
  } else if (err instanceof mongoose.Error.ValidationError) {
    statusCode = 400;
    message = 'Veritabanı doğrulama hatası';
    code = 'DB_VALIDATION_ERROR';
    details = Object.fromEntries(
      Object.entries(err.errors).map(([key, val]) => [key, val.message]),
    );
  } else if (err instanceof mongoose.Error.CastError) {
    statusCode = 400;
    message = `Geçersiz değer: ${err.path}`;
    code = 'CAST_ERROR';
  } else if (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code: number }).code === 11000
  ) {
    statusCode = 409;
    message = 'Bu kayıt zaten mevcut';
    code = 'DUPLICATE_KEY';
  }

  // 5xx hataları kritik — tam log düş
  if (statusCode >= 500) {
    logger.error(
      {
        err,
        method: req.method,
        url: req.originalUrl,
      },
      'Unexpected server error',
    );
  } else {
    logger.warn(
      {
        statusCode,
        code,
        method: req.method,
        url: req.originalUrl,
        message,
      },
      'Operational error',
    );
  }

  const responseBody: ErrorResponseBody = {
    success: false,
    error: {
      message,
      code,
      ...(details !== undefined && { details }),
      ...(env.NODE_ENV === 'development' && { stack: err.stack }),
    },
  };

  res.status(statusCode).json(responseBody);
}
