import swaggerJsdoc from 'swagger-jsdoc';
import { env } from './env.js';

/**
 * OpenAPI 3.0 spesifikasyonu.
 *
 * Endpoint detayları route dosyalarındaki JSDoc @swagger bloklarından
 * otomatik toplanır. Bu dosya temel meta veriyi ve şema tanımlarını içerir.
 *
 * Erişim: GET /api-docs
 */
const options: swaggerJsdoc.Options = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'SENTINEL API',
      version: '1.0.0',
      description:
        'Mobil Güvenlik ve Davranış Analizi Platformu — Backend REST API.\n\n' +
        'Bursa Teknik Üniversitesi, Bilgisayar Mühendisliği — Node.js ile Web Programlama dönem projesi.',
      license: { name: 'MIT' },
    },
    servers: [
      {
        url: `http://localhost:${env.PORT}`,
        description: 'Geliştirme sunucusu',
      },
    ],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description:
            '/api/auth/login veya /register ile alınan JWT token. ' +
            'Format: Bearer <token>',
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            success: { type: 'boolean', example: false },
            error: {
              type: 'object',
              properties: {
                message: { type: 'string' },
                code: { type: 'string' },
                details: { type: 'object' },
              },
            },
          },
        },
        User: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            username: { type: 'string' },
            email: { type: 'string', format: 'email' },
            role: { type: 'string', enum: ['admin', 'user'] },
          },
        },
        AuthResult: {
          type: 'object',
          properties: {
            user: { $ref: '#/components/schemas/User' },
            token: { type: 'string', description: 'JWT token' },
          },
        },
        Device: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            ownerId: { type: 'string' },
            name: { type: 'string' },
            platform: {
              type: 'string',
              enum: ['android', 'ios', 'other'],
            },
            model: { type: 'string' },
            active: { type: 'boolean' },
            lastSeenAt: { type: 'string', format: 'date-time' },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        SensorReading: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            timestamp: { type: 'string', format: 'date-time' },
            meta: {
              type: 'object',
              properties: {
                deviceId: { type: 'string' },
                userId: { type: 'string' },
                sensorType: {
                  type: 'string',
                  enum: ['accelerometer', 'gyroscope', 'gps', 'battery'],
                },
              },
            },
            data: { type: 'object' },
          },
        },
        Alarm: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            type: {
              type: 'string',
              enum: ['fall', 'inactivity', 'anomaly'],
            },
            severity: {
              type: 'string',
              enum: ['low', 'medium', 'high', 'critical'],
            },
            status: {
              type: 'string',
              enum: ['open', 'acknowledged', 'resolved'],
            },
            deviceId: { type: 'string' },
            userId: { type: 'string' },
            description: { type: 'string' },
            triggeredAt: { type: 'string', format: 'date-time' },
            metadata: { type: 'object' },
          },
        },
      },
    },
    tags: [
      { name: 'Auth', description: 'Kimlik doğrulama ve hesap yönetimi' },
      { name: 'Devices', description: 'Cihaz yönetimi' },
      { name: 'Sensor Readings', description: 'Sensör verisi gönderme/sorgulama' },
      { name: 'Alarms', description: 'Alarm yönetimi' },
      { name: 'System', description: 'Sistem sağlık kontrolü' },
    ],
  },
  // JSDoc @swagger bloklarının bulunduğu dosyalar
  apis: ['./src/routes/*.ts', './dist/routes/*.js'],
};

export const swaggerSpec = swaggerJsdoc(options);
