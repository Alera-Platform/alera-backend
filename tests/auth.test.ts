import { describe, it, expect, beforeAll, afterAll, beforeEach } from '@jest/globals';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import { User } from '../src/models/User.model.js';
import { ROLES } from '../src/types/auth.js';
import {
  setupTestDatabase,
  teardownTestDatabase,
  clearTestDatabase,
} from './helpers/database.js';

describe('Auth Endpoints', () => {
  let app: Express;

  beforeAll(async () => {
    await setupTestDatabase();
    app = createApp();
  });

  afterAll(async () => {
    await teardownTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  // -------------------- REGISTER --------------------
  describe('POST /api/auth/register', () => {
    const validBody = {
      username: 'ahmet',
      email: 'ahmet@example.com',
      password: 'Strong1Pass',
    };

    it('geçerli veriyle 201 döner ve token üretir', async () => {
      const res = await request(app).post('/api/auth/register').send(validBody);

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data.user.email).toBe(validBody.email);
      expect(res.body.data.user.username).toBe(validBody.username);
      expect(res.body.data.user.role).toBe(ROLES.USER);
      expect(typeof res.body.data.token).toBe('string');
      expect(res.body.data.user).not.toHaveProperty('passwordHash');
    });

    it('zayıf parolada 400 döner', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ ...validBody, password: 'weak' });

      expect(res.status).toBe(400);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('geçersiz e-postada 400 döner', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        .send({ ...validBody, email: 'not-an-email' });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('aynı e-posta ile ikinci kayıtta 409 döner', async () => {
      await request(app).post('/api/auth/register').send(validBody);
      const res = await request(app).post('/api/auth/register').send(validBody);

      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('HTTP_409');
    });

    it('e-postayı küçük harfe çevirir', async () => {
      await request(app)
        .post('/api/auth/register')
        .send({ ...validBody, email: 'AHMET@EXAMPLE.COM' });

      const user = await User.findOne({ email: 'ahmet@example.com' });
      expect(user).not.toBeNull();
    });

    it('açık endpoint üzerinden admin oluşturulamaz', async () => {
      const res = await request(app)
        .post('/api/auth/register')
        // Saldırgan elle role enjekte etmeye çalışsın
        .send({ ...validBody, role: 'admin' });

      expect(res.status).toBe(201);
      expect(res.body.data.user.role).toBe(ROLES.USER); // admin değil
    });
  });

  // -------------------- LOGIN --------------------
  describe('POST /api/auth/login', () => {
    const credentials = {
      username: 'ayse',
      email: 'ayse@example.com',
      password: 'Strong1Pass',
    };

    beforeEach(async () => {
      await request(app).post('/api/auth/register').send(credentials);
    });

    it('doğru bilgilerle 200 döner ve token verir', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: credentials.email,
        password: credentials.password,
      });

      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data.token).toBeDefined();
    });

    it('yanlış parolada 401 döner', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: credentials.email,
        password: 'WrongPass1',
      });

      expect(res.status).toBe(401);
      expect(res.body.error.message).toMatch(/E-posta veya parola hatalı/);
    });

    it('var olmayan e-postada 401 döner (enumeration koruması)', async () => {
      const res = await request(app).post('/api/auth/login').send({
        email: 'nobody@example.com',
        password: 'Whatever1',
      });

      expect(res.status).toBe(401);
      expect(res.body.error.message).toMatch(/E-posta veya parola hatalı/);
    });
  });

  // -------------------- ME --------------------
  describe('GET /api/auth/me', () => {
    const credentials = {
      username: 'mehmet',
      email: 'mehmet@example.com',
      password: 'Strong1Pass',
    };

    it('geçerli token ile kullanıcıyı döner', async () => {
      const registerRes = await request(app)
        .post('/api/auth/register')
        .send(credentials);
      const token = registerRes.body.data.token;

      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.email).toBe(credentials.email);
    });

    it('token olmadan 401 döner', async () => {
      const res = await request(app).get('/api/auth/me');
      expect(res.status).toBe(401);
    });

    it('geçersiz token ile 401 döner', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'Bearer invalid.token.here');

      expect(res.status).toBe(401);
    });

    it('Bearer şeması olmayan token ile 401 döner', async () => {
      const res = await request(app)
        .get('/api/auth/me')
        .set('Authorization', 'NotBearer xyz');

      expect(res.status).toBe(401);
    });
  });
});
