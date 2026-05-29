/**
 * Test ortamı için zorunlu env değişkenleri.
 * Bu dosya tüm testlerden ÖNCE çalışır (jest.config.js setupFiles).
 */
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-must-be-at-least-32-characters-long-for-zod';
process.env.JWT_EXPIRES_IN = '1h';
process.env.BCRYPT_ROUNDS = '4'; // Testte hızlı olsun
process.env.MONGODB_URI = 'mongodb://localhost:27017/test-placeholder';
process.env.LOG_LEVEL = 'silent';
process.env.PORT = '3001';
