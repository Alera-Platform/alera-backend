import type { Request } from 'express';

/**
 * Sistemdeki kullanıcı rolleri.
 * Doküman gereği: "En az iki rol — admin ve standart kullanıcı"
 */
export const ROLES = {
  ADMIN: 'admin',
  USER: 'user',
} as const;

export type Role = (typeof ROLES)[keyof typeof ROLES];

/**
 * Tüm rollerin listesi (Zod ve validasyon için).
 */
export const ALL_ROLES: readonly Role[] = Object.values(ROLES);

/**
 * JWT içine gömülen payload.
 * `sub` = subject (kullanıcı ID'si — JWT standardı)
 */
export interface JwtPayload {
  sub: string;
  role: Role;
}

/**
 * authenticate middleware'inden geçen isteklerde
 * req.user alanı garanti olarak dolu olur.
 *
 * Type assertion yerine bu tipi kullanmak,
 * controller'larda req.user'ın varlığını derleyiciye garanti eder.
 */
export interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    role: Role;
  };
}
