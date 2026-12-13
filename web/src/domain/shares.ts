// Tapu hisseleri: kesirlerin toplamı tam olarak 1/1 olmalı (ya da kalan diğer hissedarlarındır).
// Sunucu aynı kuralı ayrıca denetler.

import { tx } from "../i18n";

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));

export function parseShare(text: string): [bigint, bigint] | null {
  const compact = String(text || "").replace(/\s+/g, "");
  const match = /^(\d{1,13})(?:\/(\d{1,13}))?$/.exec(compact);
  if (!match) return null;
  const p = BigInt(match[1]), q = BigInt(match[2] ?? "1");
  return p > 0n && q > 0n && p <= q && q <= 1_000_000_000_000n ? [p, q] : null;
}

export interface ShareTotal {
  /** Girilen hisselerin toplamı, "3/4" biçiminde; geçersiz hisse varsa boş. */
  text: string;
  ok: boolean;
  /** Geçersiz ya da boş hissesi olan sahiplerin adları. */
  invalid: string[];
  /** Diğer hissedarlara kalan pay ("1/4"); kalan yoksa boş. */
  rest: string;
  /** Hata varsa kullanıcıya gösterilecek açıklama. */
  message: string;
}

/** Hisselerin toplamı 1/1 olmalı. `rest` işaretliyse girilenler bir kısmıdır: toplam 1/1'den küçük
 *  olmalı, kalan "diğer hissedarlar"ındır ve en az bir kişi girilmelidir. */
export function shareTotal(owners: { name: string; share: string }[], rest = false): ShareTotal {
  const out = (ok: boolean, text: string, message = "", invalid: string[] = [], restText = "") => ({ ok, text, message, invalid, rest: restText });
  if (!owners.length) return rest ? out(false, "", tx("Diğer hissedarlar seçiliyse en az bir arsa sahibini hissesiyle girin.")) : out(true, "");
  if (!rest && owners.length === 1 && !String(owners[0].share || "").trim()) return out(true, "1/1");
  let num = 0n, den = 1n;
  const invalid: string[] = [];
  for (const owner of owners) {
    const share = parseShare(owner.share);
    if (!share) { invalid.push(owner.name); continue; }
    const [p, q] = share;
    const n = num * q + p * den, d = den * q, g = gcd(n, d);
    num = n / g; den = d / g;
  }
  if (invalid.length) return out(false, "", tx("Geçersiz hisse: ") + invalid.join(", "), invalid);
  const text = num + "/" + den;
  if (rest) {
    if (num >= den) return out(false, text, tx("Diğer hissedarlara pay kalmıyor; girilen hisselerin toplamı ") + text + ".");
    const rn = den - num, g = gcd(rn, den);
    return out(true, text, "", [], (rn / g) + "/" + (den / g));
  }
  return num === 1n && den === 1n ? out(true, text) : out(false, text, tx("Hisselerin toplamı 1/1 olmalı; şu an ") + text + ".");
}
