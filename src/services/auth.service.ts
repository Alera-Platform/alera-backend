import bcrypt from 'bcryptjs';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { User, type UserDocument } from '../models/User.model.js';
import { env } from '../config/env.js';
import { HttpError } from '../utils/HttpError.js';
import { ROLES, type JwtPayload, type Role } from '../types/auth.js';

/**
 * Auth Service
 *
 * Tüm kimlik doğrulama iş mantığı burada toplanır.
 * HTTP'den habersizdir; controller'lar bu servisi kullanır.
 *
 * Avantaj: birim testlerde HTTP olmadan doğrudan test edilebilir.
 */

export interface RegisterInput {
  username: string;
  email: string;
  password: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthResult {
  user: {
    id: string;
    username: string;
    email: string;
    role: Role;
  };
  token: string;
}

/**
 * Plain parola → bcrypt hash.
 */
async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, env.BCRYPT_ROUNDS);
}

/**
 * Plain parolayı hash ile karşılaştır.
 */
async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * JWT token üret.
 */
function signToken(payload: JwtPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

/**
 * JWT token doğrula. Hatalıysa null döner.
 */
export function verifyToken(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);
    if (
      typeof decoded === 'object' &&
      decoded !== null &&
      typeof decoded.sub === 'string' &&
      typeof (decoded as { role?: unknown }).role === 'string'
    ) {
      return { sub: decoded.sub, role: (decoded as { role: Role }).role };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * UserDocument'tan AuthResult üret.
 */
function toAuthResult(user: UserDocument): AuthResult {
  return {
    user: {
      id: user._id.toString(),
      username: user.username,
      email: user.email,
      role: user.role,
    },
    token: signToken({ sub: user._id.toString(), role: user.role }),
  };
}

/**
 * Yeni kullanıcı kaydet.
 *
 * Hatalar:
 *  - 409 CONFLICT: e-posta veya kullanıcı adı kullanılıyor
 */
export async function register(input: RegisterInput): Promise<AuthResult> {
  // Önce manuel duplicate kontrolü — daha iyi hata mesajı için.
  // (DB'deki unique index yine de yarış koşulunu yakalar.)
  const existing = await User.findOne({
    $or: [{ email: input.email.toLowerCase() }, { username: input.username }],
  });

  if (existing) {
    const field =
      existing.email === input.email.toLowerCase() ? 'e-posta' : 'kullanıcı adı';
    throw new HttpError(409, `Bu ${field} zaten kullanılıyor`);
  }

  const passwordHash = await hashPassword(input.password);

  const user = await User.create({
    username: input.username,
    email: input.email.toLowerCase(),
    passwordHash,
    role: ROLES.USER, // Kayıt olan herkes normal kullanıcı; admin manuel atanır
  });

  return toAuthResult(user);
}

/**
 * Kullanıcı girişi.
 *
 * Hatalar:
 *  - 401 UNAUTHORIZED: e-posta veya parola yanlış
 *
 * GÜVENLİK: Kullanıcı yok / parola yanlış ayrı mesajlarla dönmez.
 * Bu, e-posta enumeration saldırısını zorlaştırır.
 */
export async function login(input: LoginInput): Promise<AuthResult> {
  const user = await User.findByEmail(input.email);

  if (!user) {
    throw new HttpError(401, 'E-posta veya parola hatalı');
  }

  const ok = await verifyPassword(input.password, user.passwordHash);
  if (!ok) {
    throw new HttpError(401, 'E-posta veya parola hatalı');
  }

  return toAuthResult(user);
}

/**
 * ID ile kullanıcı bul (me endpoint'i için).
 */
export async function getUserById(id: string): Promise<{
  id: string;
  username: string;
  email: string;
  role: Role;
  createdAt: Date;
} | null> {
  const user = await User.findById(id);
  if (!user) return null;
  return {
    id: user._id.toString(),
    username: user.username,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  };
}
