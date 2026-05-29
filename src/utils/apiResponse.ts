import type { Response } from 'express';

/**
 * Standart API Yanıt Yardımcıları
 *
 * Tüm controller'lar bu fonksiyonları kullanarak tutarlı yanıt zarfı üretir.
 * Frontend ve mobil, tek bir öngörülebilir şema ile çalışır.
 */

/**
 * Sayfalama meta bilgisi.
 *
 * Frontend bu alanlarla "kaç sayfa var", "sonraki sayfa var mı",
 * "şu an kaçıncı sayfadayım" sorularını yanıtlayabilir.
 */
export interface PaginationMeta {
  /** Filtreye uyan toplam kayıt sayısı (sayfalama öncesi). */
  total: number;
  /** Bu yanıtta dönen kayıt sayısı. */
  count: number;
  /** İstenen sayfa boyutu (limit). */
  limit: number;
  /** Atlanan kayıt sayısı (offset). */
  skip: number;
  /** Bu sayfadan sonra başka kayıt var mı. */
  hasMore: boolean;
}

/**
 * Sayfalama meta'sı oluştur.
 */
export function buildPaginationMeta(params: {
  total: number;
  count: number;
  limit: number;
  skip: number;
}): PaginationMeta {
  return {
    total: params.total,
    count: params.count,
    limit: params.limit,
    skip: params.skip,
    hasMore: params.skip + params.count < params.total,
  };
}

/**
 * Başarılı liste yanıtı (sayfalama meta'sı ile).
 */
export function sendList<T>(
  res: Response,
  items: T[],
  pagination: { total: number; limit: number; skip: number },
  status = 200,
): void {
  res.status(status).json({
    success: true,
    data: items,
    meta: buildPaginationMeta({
      total: pagination.total,
      count: items.length,
      limit: pagination.limit,
      skip: pagination.skip,
    }),
  });
}

/**
 * Başarılı tekil kaynak yanıtı.
 */
export function sendItem<T>(res: Response, item: T, status = 200): void {
  res.status(status).json({
    success: true,
    data: item,
  });
}
