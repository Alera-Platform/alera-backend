import type { Request, Response, NextFunction } from 'express';
import * as sensorService from '../services/sensor.service.js';
import { HttpError } from '../utils/HttpError.js';
import { sendList, sendItem } from '../utils/apiResponse.js';
import type {
  IngestReadingsBody,
  ListReadingsQuery,
} from '../validators/sensor.validators.js';
import type { RequesterContext } from '../services/device.service.js';

function getCtx(req: Request): RequesterContext {
  if (!req.user) {
    throw new HttpError(401, 'Kimlik doğrulama gerekli');
  }
  return { userId: req.user.id, role: req.user.role };
}

/**
 * POST /api/sensor-readings — tek veya batch okuma.
 */
export async function ingest(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await sensorService.ingestReadings(
      getCtx(req),
      req.body as IngestReadingsBody,
    );
    sendItem(res, result, 201);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/sensor-readings — filtreleme + sayfalama.
 */
export async function list(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const query = req.query as unknown as ListReadingsQuery;
    const result = await sensorService.listReadings(getCtx(req), query);
    sendList(res, result.items, {
      total: result.total,
      limit: query.limit,
      skip: query.skip,
    });
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/sensor-readings/devices/:deviceId/latest
 */
export async function latestForDevice(
  req: Request<{ deviceId: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const limitRaw = (req.query as { limit?: string }).limit;
    const limit = limitRaw ? Number(limitRaw) : 20;
    // Üst sınır 600: ivmeölçer ~10Hz örneklendiği için panel grafiği
    // anlamlı bir zaman penceresi (≈60sn) çizebilmeli. Tek cihaz için
    // "son N okuma" sorgusu time-series index'iyle verimli kalır.
    if (Number.isNaN(limit) || limit < 1 || limit > 600) {
      throw new HttpError(400, 'limit 1-600 arasında olmalıdır');
    }
    const items = await sensorService.getLatestForDevice(
      getCtx(req),
      req.params.deviceId,
      limit,
    );
    // Bu uç nokta sayfalama yapmaz (her zaman "son N"); basit sayım yeterli
    res.status(200).json({
      success: true,
      data: items,
      meta: { count: items.length },
    });
  } catch (err) {
    next(err);
  }
}
