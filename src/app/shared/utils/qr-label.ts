// src/app/shared/utils/qr-label.ts
export interface ScannedLabel {
  /** SKU (campo S) */
  sku: string;
  /** Lote (campo BT) */
  batch: string;
  /** Texto original tal como llegó */
  raw: string;
}

/** Corrige lo que escribe el lector con el teclado en español: Ñ → ':' y ' → '-'. */
function fixKeyboard(text: string): string {
  return text.replace(/[Ññ]/g, ':').replace(/['’´]/g, '-');
}

/** true si el texto parece una etiqueta QR (empieza con "S:"), aunque esté incompleta. */
export function looksLikeLabel(text: string): boolean {
  return /^\s*S\s*:/i.test(fixKeyboard(text));
}

/**
 * Lee el formato: S:REP-PAN-APP-000006,BT:6,F:2026-10-27,P:P,B:true,U:USER,FA:T
 * Solo toma S y BT; el resto se ignora. Devuelve null si falta alguno.
 */
export function parseLabelQr(raw: string): ScannedLabel | null {
  // Si no es una etiqueta, no se toca (una búsqueda como "Baño" queda igual).
  if (!looksLikeLabel(raw)) return null;

  const fields = new Map<string, string>();
  for (const part of fixKeyboard(raw).split(',')) {
    const i = part.indexOf(':');
    if (i <= 0) continue;
    fields.set(part.slice(0, i).trim().toUpperCase(), part.slice(i + 1).trim());
  }

  const sku = fields.get('S');
  const batch = fields.get('BT');
  if (!sku || !batch) return null;
  return { sku: sku.toUpperCase(), batch, raw };
}