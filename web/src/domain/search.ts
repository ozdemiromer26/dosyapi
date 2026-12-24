/** Arama için sadeleştirme: Türkçe büyük/küçük harf (İ/i, I/ı) ve şapkalı/noktalı harf farkı aranmaz;
 *  "istanbul" İSTANBUL'u, "ilica" ILICA'yı bulur. */
export const fold = (text: unknown): string =>
  String(text ?? "").toLocaleLowerCase("tr").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");

/** Aranan sözcüklerin hepsi alanların herhangi birinde geçmeli (sırası önemsiz). */
export function matches(query: string, fields: unknown[]): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fields.map(fold).join("\n");
  return words.every((w) => hay.includes(w));
}
