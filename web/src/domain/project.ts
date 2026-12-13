// Proje özellikleri (seçmeli değerler), bloklar ve telefon biçimi. Sunucu aynı değerleri ayrıca denetler
// (crates/dosyapi-core/src/services/changes.rs: normalize_details, normalize_blocks).
import { tx } from "../i18n";
import { uid } from "./constants";

export const URBAN = [["var", "Var"], ["yok", "Yok"]];
export const LAND_STATUS = [["arsa", "Arsa"], ["bina", "Arsa üstü bina"], ["tarla", "Tarla"]];
export const DEMOLITION = [["gerekmiyor", "Yıkım gerekmiyor"], ["yikilacak", "Yıkılacak"], ["ruhsat", "Yıkım ruhsatı alındı"], ["yikildi", "Yıkıldı"]];
export const BUILDING_CLASSES = ["I-A", "I-B", "II-A", "II-B", "II-C", "III-A", "III-B", "III-C", "IV-A", "IV-B", "IV-C", "V-A", "V-B", "V-C", "V-D"];
export const FLAT_HEATING = [["petek", "Petekli (radyatör)"], ["yerden", "Yerden ısıtma"]];
export const BUILDING_HEATING = [["kombi", "Bireysel kombi"], ["merkezi", "Merkezi sistem"], ["diger", "Diğer"]];

export const EMPTY_DETAILS = {
  urbanRenewal: "", landArea: "", buildingArea: "", landStatus: "", demolition: "", buildingClass: "",
  floors: "", zoning: "", flatHeating: "", buildingHeating: "",
};

const label = (list: string[][], v: string) => { const it = list.find(x => x[0] === v); return it ? tx(it[1]) : ""; };
// Sunucu alanı "1250,5" biçiminde saklar; gösterirken binlik ayraç eklenir: 1.250,5 m².
const m2 = (v: string) => {
  if (!v) return "";
  const [int, dec] = String(v).split(",");
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (dec ? "," + dec : "") + " m²";
};

/** Görünen (çevrilmiş) değerler; boş alan boş metin döner. Şablon değişkenleri de bunu kullanır. */
export function detailText(d: any) {
  d = d || {};
  return {
    urbanRenewal: label(URBAN, d.urbanRenewal), landArea: m2(d.landArea), buildingArea: m2(d.buildingArea),
    landStatus: label(LAND_STATUS, d.landStatus), demolition: label(DEMOLITION, d.demolition),
    buildingClass: d.buildingClass || "", floors: d.floors || "", zoning: d.zoning || "",
    flatHeating: label(FLAT_HEATING, d.flatHeating), buildingHeating: label(BUILDING_HEATING, d.buildingHeating),
  };
}

/** Özellik grupları: kartta ve formda aynı düzen. */
export const DETAIL_GROUPS = [
  { title: "Arsa ve imar", fields: [
    ["landStatus", "Arsa durumu", "select", LAND_STATUS], ["landArea", "Arsa alanı", "area"],
    ["urbanRenewal", "Kentsel dönüşüm", "seg", URBAN], ["demolition", "Yıkım durumu", "select", DEMOLITION],
    ["zoning", "İmar durumu", "text"],
  ] },
  { title: "Yapı", fields: [
    ["buildingClass", "Yapı sınıfı", "select", BUILDING_CLASSES.map(x => [x, x])], ["floors", "Kat adedi", "int"],
    ["buildingArea", "Toplam inşaat alanı", "area"],
  ] },
  { title: "Isınma", fields: [
    ["flatHeating", "Daire ısınma", "select", FLAT_HEATING], ["buildingHeating", "Bina ısınma", "select", BUILDING_HEATING],
  ] },
] as { title: string; fields: [string, string, string, string[][]?][] }[];

export const newBlock = () => ({ id: uid(), name: "", yibf: "", inspectionId: "" });

/** Düzenleme için blok listesi: eski kayıtta (yalnız YİBF / firma) tek satır, hiç yoksa boş bir satır. */
export function draftBlocks(p: any) {
  const list = (p && p.blocks) || [];
  if (list.length) return list.map((b: any) => ({ ...b }));
  if (p && (p.yibf || p.inspectionId)) return [{ ...newBlock(), yibf: p.yibf || "", inspectionId: p.inspectionId || "" }];
  return [newBlock()];
}

/** Kayıtlı bloklar (eski kayıtta proje alanlarından tek blok). */
export function projectBlocks(p: any) {
  const list = (p && p.blocks) || [];
  if (list.length) return list;
  return p && (p.yibf || p.inspectionId) ? [{ id: "legacy", name: "", yibf: p.yibf || "", inspectionId: p.inspectionId || "" }] : [];
}

/** Türkiye numarasını yazarken gruplar: 0532 123 45 67, +90 532 123 45 67, 0212 123 45 67.
 *  Başka ülke kodu (+49 …) ve dahili (x12) olduğu gibi rakam olarak kalır. */
export function fmtPhone(value: string): string {
  const raw = String(value || "");
  const digits = raw.replace(/\D/g, "");
  const group = (x: string) => [x.slice(0, 3), x.slice(3, 6), x.slice(6, 8), x.slice(8, 10)].filter(Boolean).join(" ");
  if (!digits) return raw.trim().startsWith("+") ? "+" : "";
  if (raw.trim().startsWith("+")) {
    if (!digits.startsWith("90")) return "+" + digits.slice(0, 15);
    const rest = digits.slice(2, 12);
    return rest ? "+90 " + group(rest) : "+90";
  }
  if (digits[0] === "0") return "0" + group(digits.slice(1, 11));
  return group(digits.slice(0, 10));
}

/** Telefon kutusu için: değeri biçimler, imleci aynı rakamın arkasında tutar. Silme tuşu bir
 *  boşluğu sildiyse (rakam sayısı değişmediyse) önündeki rakam silinir. */
export function phoneInput(e: any) {
  const el = e.target, prev = el.dataset.prev || "";
  let value = el.value, caret = el.selectionStart == null ? value.length : el.selectionStart;
  const count = (s: string) => s.replace(/\D/g, "").length;
  const kind = e.nativeEvent && e.nativeEvent.inputType;
  if (kind === "deleteContentBackward" && count(value) === count(prev) && caret > 0) {
    let i = caret - 1;
    while (i >= 0 && !/\d/.test(value[i])) i--;
    if (i >= 0) { value = value.slice(0, i) + value.slice(i + 1); caret = i; }
  }
  const before = count(value.slice(0, caret));
  const out = fmtPhone(value);
  el.value = out;
  el.dataset.prev = out;
  let pos = 0, seen = 0;
  while (pos < out.length && seen < before) { if (/\d/.test(out[pos])) seen++; pos++; }
  if (before === 0 && out.startsWith("+")) pos = 1;
  try { if (document.activeElement === el) el.setSelectionRange(pos, pos); } catch (er) { /* bazı kutularda seçim yok */ }
  return out;
}
