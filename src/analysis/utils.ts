/**
 * Saf matematiksel yardımcılar.
 * State-less, side-effect'siz: birim testlere uygun.
 */

/**
 * 3 eksenli ivme/jiroskop verisinin magnitudu (toplam büyüklük).
 *
 * |a| = sqrt(x² + y² + z²)
 *
 * İvmeölçer için: durağan cihaz ~9.81 m/s² (yerçekimi)
 *                  serbest düşüş ~0
 *                  darbe çok yüksek (>25 m/s²)
 */
export function magnitude3D(
  vec: { x: number; y: number; z: number },
): number {
  return Math.sqrt(vec.x * vec.x + vec.y * vec.y + vec.z * vec.z);
}

/**
 * Bir sayı dizisinin ortalaması.
 */
export function mean(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/**
 * Bir sayı dizisinin varyansı (örneklem değil, popülasyon).
 *
 * σ² = (1/N) * Σ (xᵢ - μ)²
 *
 * Hareketsizlik tespitinde kullanılır:
 *  - Cihaz durağansa magnitude değerleri ~sabit → varyans çok düşük
 *  - Cihaz hareket ediyorsa magnitude oynar → varyans yüksek
 */
export function variance(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const m = mean(values);
  let acc = 0;
  for (const v of values) {
    const diff = v - m;
    acc += diff * diff;
  }
  return acc / values.length;
}

/**
 * Standart sapma.
 */
export function stdDev(values: readonly number[]): number {
  return Math.sqrt(variance(values));
}
