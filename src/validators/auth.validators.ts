import { z } from 'zod';

/**
 * Parola politikası:
 *  - En az 8 karakter
 *  - En az 1 büyük harf, 1 küçük harf, 1 rakam
 *
 * Özel karakter zorunluluğu eklemedik — pratik kullanılabilirlik için.
 * Doküman parola politikası belirtmiyor, makul bir taban seçtik.
 */
const passwordSchema = z
  .string()
  .min(8, 'Parola en az 8 karakter olmalıdır')
  .max(128, 'Parola en fazla 128 karakter olabilir')
  .regex(/[a-z]/, 'Parola en az bir küçük harf içermelidir')
  .regex(/[A-Z]/, 'Parola en az bir büyük harf içermelidir')
  .regex(/[0-9]/, 'Parola en az bir rakam içermelidir');

const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Kullanıcı adı en az 3 karakter olmalıdır')
  .max(32, 'Kullanıcı adı en fazla 32 karakter olabilir')
  .regex(
    /^[a-zA-Z0-9_]+$/,
    'Kullanıcı adı sadece harf, rakam ve alt çizgi içerebilir',
  );

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Geçerli bir e-posta adresi giriniz')
  .max(254, 'E-posta çok uzun');

export const registerBodySchema = z.object({
  username: usernameSchema,
  email: emailSchema,
  password: passwordSchema,
});

export const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Parola boş olamaz'),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;
export type LoginBody = z.infer<typeof loginBodySchema>;
