/**
 * Operasyonel HTTP hatası.
 * Beklenen hata durumları (validation, not found, unauthorized vb.) bu sınıf
 * ile fırlatılır. Programlama hatalarından (bug, crash) ayırt edilir.
 *
 * Kullanım:
 *   throw new HttpError(404, 'Cihaz bulunamadı');
 *   throw new HttpError(400, 'Geçersiz veri', { fields: ['email'] });
 */
export class HttpError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;
  public readonly isOperational: boolean;

  constructor(statusCode: number, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.details = details;
    this.isOperational = true;

    // V8 stack trace düzeltmesi
    Error.captureStackTrace(this, this.constructor);
  }
}
