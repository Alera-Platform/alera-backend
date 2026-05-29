import type { Request, Response, NextFunction } from 'express';
import * as deviceService from '../services/device.service.js';
import * as deviceStatusService from '../services/deviceStatus.service.js';
import { HttpError } from '../utils/HttpError.js';
import { sendItem } from '../utils/apiResponse.js';
import type {
  CreateDeviceBody,
  UpdateDeviceBody,
  ListDevicesQuery,
} from '../validators/device.validators.js';

/**
 * Device Controller
 *
 * Tüm endpoint'ler `authenticate` middleware'inden sonra mount edilir,
 * dolayısıyla req.user garanti vardır.
 */

function getCtx(req: Request): deviceService.RequesterContext {
  if (!req.user) {
    throw new HttpError(401, 'Kimlik doğrulama gerekli');
  }
  return { userId: req.user.id, role: req.user.role };
}

export async function create(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const device = await deviceService.createDevice(
      getCtx(req),
      req.body as CreateDeviceBody,
    );
    res.status(201).json({ success: true, data: device });
  } catch (err) {
    next(err);
  }
}

export async function list(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await deviceService.listDevices(
      getCtx(req),
      req.query as unknown as ListDevicesQuery,
    );
    res.status(200).json({
      success: true,
      data: result.items,
      meta: { total: result.total, count: result.items.length },
    });
  } catch (err) {
    next(err);
  }
}

export async function getOne(
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const device = await deviceService.getDeviceById(
      getCtx(req),
      req.params.id,
    );
    res.status(200).json({ success: true, data: device });
  } catch (err) {
    next(err);
  }
}

export async function update(
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const device = await deviceService.updateDevice(
      getCtx(req),
      req.params.id,
      req.body as UpdateDeviceBody,
    );
    res.status(200).json({ success: true, data: device });
  } catch (err) {
    next(err);
  }
}

export async function remove(
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await deviceService.deleteDevice(getCtx(req), req.params.id);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/devices/:id/status
 *
 * Bir cihazın yorumlanmış güncel durumunu döndürür: bağlantı,
 * aktivite (hareketli/durağan), açık alarmlar ve genel sağlık.
 * Panel ham veri yerine bu anlamlı özeti gösterir.
 */
export async function status(
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const summary = await deviceStatusService.getDeviceStatus(
      getCtx(req),
      req.params.id,
    );
    sendItem(res, summary);
  } catch (err) {
    next(err);
  }
}

/**
 * GET /api/devices/status/fleet
 *
 * Kullanıcının tüm cihazları için durum özeti listesi.
 * Dashboard'ın genel bakış görünümü bunu kullanır.
 */
export async function fleetStatus(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const summaries = await deviceStatusService.getFleetStatus(getCtx(req));
    res.status(200).json({
      success: true,
      data: summaries,
      meta: { count: summaries.length },
    });
  } catch (err) {
    next(err);
  }
}
