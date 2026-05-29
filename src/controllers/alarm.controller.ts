import type { Request, Response, NextFunction } from 'express';
import * as alarmService from '../services/alarm.service.js';
import { HttpError } from '../utils/HttpError.js';
import { sendList, sendItem } from '../utils/apiResponse.js';
import type { RequesterContext } from '../services/device.service.js';
import type {
  ListAlarmsQuery as ListAlarmsValidatedQuery,
  UpdateAlarmStatusBody,
} from '../validators/alarm.validators.js';
import type { ListAlarmsQuery } from '../services/alarm.service.js';

function getCtx(req: Request): RequesterContext {
  if (!req.user) {
    throw new HttpError(401, 'Kimlik doğrulama gerekli');
  }
  return { userId: req.user.id, role: req.user.role };
}

export async function list(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    // Validator'dan gelen veri zaten doğru tipte; sadece service'in tipine cast
    const q = req.query as unknown as ListAlarmsValidatedQuery;
    const result = await alarmService.listAlarms(
      getCtx(req),
      q as unknown as ListAlarmsQuery,
    );
    sendList(res, result.items, {
      total: result.total,
      limit: (q as unknown as ListAlarmsQuery).limit,
      skip: (q as unknown as ListAlarmsQuery).skip,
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
    const alarm = await alarmService.getAlarmById(getCtx(req), req.params.id);
    sendItem(res, alarm);
  } catch (err) {
    next(err);
  }
}

export async function updateStatus(
  req: Request<{ id: string }>,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const { status } = req.body as UpdateAlarmStatusBody;
    const alarm = await alarmService.updateAlarmStatus(
      getCtx(req),
      req.params.id,
      status,
    );
    sendItem(res, alarm);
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
    await alarmService.deleteAlarm(getCtx(req), req.params.id);
    res.status(204).send();
  } catch (err) {
    next(err);
  }
}
