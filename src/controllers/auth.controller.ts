import type { Request, Response, NextFunction } from 'express';
import * as authService from '../services/auth.service.js';
import { HttpError } from '../utils/HttpError.js';
import type { RegisterBody, LoginBody } from '../validators/auth.validators.js';

/**
 * Auth Controller
 *
 * HTTP katmanı:
 *  - req'ten input al
 *  - service'i çağır
 *  - res ile yanıt dön
 *
 * İş mantığı YOK; sadece HTTP↔Service köprüsü.
 */

/**
 * POST /api/auth/register
 */
export async function register(
  req: Request<unknown, unknown, RegisterBody>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.register(req.body);
    res.status(201).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * POST /api/auth/login
 */
export async function login(
  req: Request<unknown, unknown, LoginBody>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.login(req.body);
    res.status(200).json({
      success: true,
      data: result,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/auth/me
 *
 * Bearer token ile kullanıcı kendi bilgisini sorgular.
 * authenticate middleware'inden geçtiği için req.user dolu.
 */
export async function me(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    // authenticate middleware sayesinde garanti dolu
    if (!req.user) {
      throw new HttpError(401, 'Kimlik doğrulama gerekli');
    }

    const user = await authService.getUserById(req.user.id);
    if (!user) {
      // Token geçerli ama kullanıcı silinmiş (edge case)
      throw new HttpError(404, 'Kullanıcı bulunamadı');
    }

    res.status(200).json({
      success: true,
      data: user,
    });
  } catch (err) {
    next(err);
  }
}
