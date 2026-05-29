import { describe, it, expect } from '@jest/globals';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { verifyToken } from '../src/services/auth.service.js';
import { registerBodySchema, loginBodySchema } from '../src/validators/auth.validators.js';

/**
 * MongoDB GEREKTİRMEYEN birim testler.
 * Bu testler sandbox dahil her ortamda çalışır.
 */
describe('Auth — Birim Testler (DB gerektirmez)', () => {
  describe('bcryptjs çalışması', () => {
    it('hash üretir ve doğrular', async () => {
      const hash = await bcrypt.hash('Test1234', 4);
      expect(hash).not.toBe('Test1234');
      expect(await bcrypt.compare('Test1234', hash)).toBe(true);
      expect(await bcrypt.compare('YanlısParola', hash)).toBe(false);
    });
  });

  describe('JWT üretimi ve doğrulaması', () => {
    it('geçerli token üretilir ve verifyToken ile doğrulanır', () => {
      const token = jwt.sign(
        { sub: 'user-123', role: 'user' },
        process.env.JWT_SECRET!,
        { expiresIn: '1h' },
      );

      const decoded = verifyToken(token);
      expect(decoded).not.toBeNull();
      expect(decoded?.sub).toBe('user-123');
      expect(decoded?.role).toBe('user');
    });

    it('yanlış secret ile imzalanmış token reddedilir', () => {
      const fake = jwt.sign({ sub: 'x', role: 'user' }, 'wrong-secret-1234567890123456789012');
      expect(verifyToken(fake)).toBeNull();
    });

    it('bozuk token reddedilir', () => {
      expect(verifyToken('not.a.token')).toBeNull();
      expect(verifyToken('')).toBeNull();
    });

    it('payload eksik alan içerse null döner', () => {
      const noRole = jwt.sign({ sub: 'x' }, process.env.JWT_SECRET!);
      expect(verifyToken(noRole)).toBeNull();
    });
  });

  describe('Zod register şeması', () => {
    it('geçerli veriyi kabul eder ve dönüştürür', () => {
      const result = registerBodySchema.safeParse({
        username: '  ayse  ', // trim edilecek
        email: '  AYSE@EXAMPLE.COM  ', // lowercase + trim
        password: 'Strong1Pass',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.username).toBe('ayse');
        expect(result.data.email).toBe('ayse@example.com');
      }
    });

    it('zayıf parolayı reddeder', () => {
      const tests = ['short', 'nouppercase1', 'NOLOWERCASE1', 'NoDigitHere'];
      for (const password of tests) {
        const result = registerBodySchema.safeParse({
          username: 'test',
          email: 'a@b.co',
          password,
        });
        expect(result.success).toBe(false);
      }
    });

    it('geçersiz e-postayı reddeder', () => {
      const result = registerBodySchema.safeParse({
        username: 'test',
        email: 'not-an-email',
        password: 'Strong1Pass',
      });
      expect(result.success).toBe(false);
    });

    it('kullanıcı adında özel karakter reddedilir', () => {
      const result = registerBodySchema.safeParse({
        username: 'has space',
        email: 'a@b.co',
        password: 'Strong1Pass',
      });
      expect(result.success).toBe(false);
    });
  });

  describe('Zod login şeması', () => {
    it('geçerli login verisini kabul eder', () => {
      const result = loginBodySchema.safeParse({
        email: 'a@b.co',
        password: 'anything',
      });
      expect(result.success).toBe(true);
    });

    it('boş parolayı reddeder', () => {
      const result = loginBodySchema.safeParse({
        email: 'a@b.co',
        password: '',
      });
      expect(result.success).toBe(false);
    });
  });
});
