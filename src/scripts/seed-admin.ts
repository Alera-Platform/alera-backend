/**
 * Seed Admin Script
 *
 * İlk admin kullanıcıyı oluşturur veya mevcudunu admin'e yükseltir.
 *
 * Kullanım:
 *   ADMIN_EMAIL=admin@example.com \
 *   ADMIN_USERNAME=admin \
 *   ADMIN_PASSWORD=Strong1Password \
 *   npm run seed:admin
 *
 * Veya .env dosyasına ADMIN_* değişkenlerini ekleyip çalıştır.
 */

import bcrypt from 'bcryptjs';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { User } from '../models/User.model.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { ROLES } from '../types/auth.js';

async function seedAdmin(): Promise<void> {
  const email = process.env.ADMIN_EMAIL;
  const username = process.env.ADMIN_USERNAME;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !username || !password) {
    logger.error(
      'ADMIN_EMAIL, ADMIN_USERNAME and ADMIN_PASSWORD environment variables are required',
    );
    process.exit(1);
  }

  if (password.length < 8) {
    logger.error('ADMIN_PASSWORD must be at least 8 characters');
    process.exit(1);
  }

  await connectDatabase();

  try {
    const existing = await User.findOne({ email: email.toLowerCase() });

    if (existing) {
      if (existing.role === ROLES.ADMIN) {
        logger.info({ email }, 'Admin already exists, no changes made');
      } else {
        existing.role = ROLES.ADMIN;
        await existing.save();
        logger.info({ email }, 'Existing user promoted to admin');
      }
    } else {
      const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
      await User.create({
        username,
        email: email.toLowerCase(),
        passwordHash,
        role: ROLES.ADMIN,
      });
      logger.info({ email, username }, 'New admin user created');
    }
  } catch (err) {
    logger.error({ err }, 'Seed operation failed');
    process.exitCode = 1;
  } finally {
    await disconnectDatabase();
  }
}

seedAdmin().catch((err) => {
  logger.fatal({ err }, 'Seed script crashed');
  process.exit(1);
});
