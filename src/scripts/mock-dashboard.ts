/**
 * Mock Dashboard Client
 *
 * Socket.IO ile sunucuya bağlanır ve gelen tüm event'leri terminal'de gösterir.
 * Web paneli (Faz 5) olmadan da real-time akışı test etmek için kullanılır.
 *
 * Kullanım:
 *   TOKEN="<jwt-token>" npm run mock:dashboard
 *
 * Token nasıl alınır:
 *   curl -X POST http://localhost:3000/api/auth/login \
 *     -H "Content-Type: application/json" \
 *     -d '{"email":"test@btu.edu.tr","password":"Test1Pass"}' \
 *     | jq -r '.data.token'
 */

import { io, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  ServerToClientEvents,
} from '../types/socket.js';

const SERVER_URL = process.env.SERVER_URL ?? 'http://localhost:3000';
const TOKEN = process.env.TOKEN;

if (!TOKEN) {
  // eslint-disable-next-line no-console
  console.error('TOKEN environment variable required');
  // eslint-disable-next-line no-console
  console.error('Example:');
  // eslint-disable-next-line no-console
  console.error('  TOKEN="eyJ..." npm run mock:dashboard');
  process.exit(1);
}

const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(
  SERVER_URL,
  {
    auth: { token: TOKEN },
    transports: ['websocket', 'polling'],
  },
);

// eslint-disable-next-line no-console
console.log(`Connecting to ${SERVER_URL}...`);

socket.on('connect', () => {
  // eslint-disable-next-line no-console
  console.log(`\n✓ Connected (socket id: ${socket.id})`);
  // eslint-disable-next-line no-console
  console.log('Listening for events. Press Ctrl+C to exit.\n');

  // Canlılık testi
  socket.emit('ping', (resp) => {
    // eslint-disable-next-line no-console
    console.log(`Ping OK — server time: ${resp.serverTime}`);
  });
});

socket.on('connect_error', (err) => {
  // eslint-disable-next-line no-console
  console.error(`Connection error: ${err.message}`);
});

socket.on('disconnect', (reason) => {
  // eslint-disable-next-line no-console
  console.log(`Disconnected: ${reason}`);
});

// ============================================
// Olay dinleyicileri
// ============================================
socket.on('sensor:reading', (event) => {
  const dataStr = JSON.stringify(event.data);
  // eslint-disable-next-line no-console
  console.log(
    `[SENSOR] ${event.timestamp} device=${event.deviceId} type=${event.sensorType} data=${dataStr}`,
  );
});

socket.on('alarm:new', (event) => {
  // eslint-disable-next-line no-console
  console.log(
    `\n*** ALARM *** [${event.severity.toUpperCase()}] ${event.type} — ${event.description}`,
  );
  // eslint-disable-next-line no-console
  console.log(`   device: ${event.deviceId}`);
  // eslint-disable-next-line no-console
  console.log(`   at:     ${event.triggeredAt}`);
  if (event.metadata) {
    // eslint-disable-next-line no-console
    console.log(`   meta:   ${JSON.stringify(event.metadata)}\n`);
  }
});

socket.on('alarm:updated', (event) => {
  // eslint-disable-next-line no-console
  console.log(`[ALARM-UPDATE] ${event.id} → ${event.status}`);
});

socket.on('device:status', (event) => {
  // eslint-disable-next-line no-console
  console.log(
    `[DEVICE] ${event.deviceId} → ${event.online ? 'online' : 'offline'} (last: ${event.lastSeenAt})`,
  );
});

socket.on('system:notice', (event) => {
  // eslint-disable-next-line no-console
  console.log(`[SYSTEM ${event.level}] ${event.message}`);
});

// Düzgün çıkış
process.on('SIGINT', () => {
  // eslint-disable-next-line no-console
  console.log('\nClosing...');
  socket.disconnect();
  process.exit(0);
});
