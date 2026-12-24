// @ts-nocheck -- DOM yoğun, prototipten taşınmış düzenleyici kodu; davranış E2E testiyle doğrulanır.
// Belge üretimi: şablon doldurma, sayfalama, PDF, Word ve yazdırma.
import { tx, LOC } from "../i18n";
import { STATUS_LABEL } from "../domain/constants";
import { geom, renderTpl, SLOT_ZOOM, esc, hasContent, tplNeeds, paraPt, tplUnknown, varsToText, PROF_RE } from "../documents/template";
import { htmlToDocx } from "../documents/docx";
import { cleanHtml } from "../documents/sanitize";
import { alignPrintBands, printFrame } from "../documents/print";
import { tplPayload } from "../api/mappers";
import { projectBlocks, detailText } from "../domain/project";
import { shareTotal } from "../domain/shares";
import { EditorController } from "./EditorController";

/** .sablon dosyalarının biçim adı; dosyanın bir dosyapı şablonu olduğunu belirtir. */
const SABLON_FORMAT = "dosyapi-sablon";

export class DocumentController extends EditorController {
  openTpl(t, isNew) {
    this._zh = { header: t.header || "", body: t.body || "<p><br></p>", footer: t.footer || "" };
    this._range = null; this._zone = "body"; this._img = null; this._fmtJ = ""; this.histReset();
    this.setState({ rbTab: "home", rbMenu: null, fmt: {}, tplDraft: { ...t, margins: Object.assign({ t: 20, r: 20, b: 20, l: 20 }, t.margins || {}) }, tplMode: "edit", tplDirty: !!isNew, edPop: null, edInTable: false, edImg: false, tplSide: "vars", varQ: "" });
  }
  closeTpl() { this._zh = {}; this.setState({ tplDraft: null, tplDirty: false, edPop: null, edInTable: false, edImg: false }); }
  async saveTpl() {
    const d = this.state.tplDraft; if (!d) return false;
    this.syncZones(true);
    const name = (d.name || "").trim();
    if (!name) { this.toast(tx("Şablon adı zorunlu.")); return false; }
    // Kullanım yerleri şablondaki değişkenlerden türetilir (elle seçilmez).
    const contexts = tplNeeds(this._zh).contexts;
    const body = tplPayload({ ...d, name, contexts, header: this._zh.header || "", body: this._zh.body || "", footer: this._zh.footer || "" });
    try {
      const saved = await this.api.put("/templates", body);
      await this.refresh();
      this.setState({ tplDraft: { ...d, id: saved.id, name, contexts }, tplDirty: false });
      this.toast(tx("Şablon kaydedildi."));
      return true;
    } catch (e) { this.fail(e); return false; }
  }
  /** Şablonu .sablon dosyası olarak indirir: düz JSON, yalnızca düzen ve içerik (kimlik, tarih yok).
   *  Görseller içerikte data: adresi olarak durduğu için dosya başka kuruluma taşınabilir. */
  exportTpl(t) {
    const keep = ["name", "size", "orient", "margins", "font", "fontSize", "pageNo", "pageNoPos", "paraAfter", "header", "body", "footer"];
    const tpl = Object.fromEntries(keep.filter(k => t[k] !== undefined).map(k => [k, t[k]]));
    const file = { format: SABLON_FORMAT, version: 1, app: (this.state.system || {}).version || "", template: tpl };
    const name = (t.name || "sablon").replace(/[\\/:*?"<>|]+/g, "").trim() || "sablon";
    this.saveBlob(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }), name + ".sablon");
  }
  /** .sablon dosyasını yeni şablon olarak ekler. İçerik sunucuda kaydetmeden önce temizlenir
   *  (kalıcı XSS engeli); bağlı kayıtlar değişkenlerden yeniden türetilir. */
  async importTpl(file) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) return this.toast(tx("Dosya çok büyük (en çok 4 MB)."));
    let data;
    try { data = JSON.parse(await file.text()); } catch (e) { data = null; }
    const t = data && data.format === SABLON_FORMAT && data.template && typeof data.template === "object" ? data.template : null;
    if (!t || typeof t.name !== "string") return this.toast(tx("Bu dosya bir dosyapı şablonu değil."));
    if (Number(data.version) > 1) return this.toast(tx("Bu şablon daha yeni bir sürümle hazırlanmış; önce uygulamayı güncelleyin."));
    const names = new Set((this.state.templates || []).map(x => x.name));
    let name = t.name.trim() || tx("İçe aktarılan şablon");
    if (names.has(name)) { let n = 2; while (names.has(name + " (" + n + ")")) n++; name = name + " (" + n + ")"; }
    const zones = { header: String(t.header || ""), body: String(t.body || ""), footer: String(t.footer || "") };
    // Başka kurulumdan gelen şablon burada tanımlı olmayan meslek gruplarına ya da bu sürümün
    // tanımadığı değişkenlere bağlı olabilir; öyleyse kullanıcıya ne yapılacağı sorulur.
    const miss = tplUnknown(zones, this.state.professions);
    if (miss.profs.length || miss.unknown.length) return this.setState({ sheet: { type: "tplImport", imp: { t, name, zones, ...miss } } });
    return this.saveImported(t, name, zones);
  }
  /** İçe aktarma penceresindeki seçim. define: eksik meslekler Şirket Ayarları'na eklenir (zorunlu
   *  değil olarak; mevcut projelerde belge üretimini engellemesin), tanınmayan değişkenler düz
   *  metne çevrilir. Aksi halde eksik mesleklere ait değişkenler de düz metne çevrilir. */
  async resolveImport(define) {
    const imp = this.state.sheet && this.state.sheet.imp; if (!imp) return;
    this.setState({ sheet: null });
    const added = [];
    if (define) {
      for (const p of imp.profs) {
        try { await this.api.post("/professions", { name: p, required: false }); added.push(p); }
        catch (e) { this.fail(e); return; }
      }
    }
    const drop = new Set(imp.unknown), lost = new Set(define ? [] : imp.profs);
    const pick = (k) => drop.has(k) || (() => { const pm = PROF_RE.exec(k || ""); return !!pm && lost.has(pm[1]); })();
    const zones = { header: varsToText(imp.zones.header, pick), body: varsToText(imp.zones.body, pick), footer: varsToText(imp.zones.footer, pick) };
    await this.saveImported(imp.t, imp.name, zones, added);
  }
  async saveImported(t, name, zones, added?) {
    const body = tplPayload({ ...t, ...zones, id: "", name, contexts: tplNeeds(zones).contexts });
    try {
      await this.api.put("/templates", body);
      await this.refresh();
      this.toast(tx("Şablon içe aktarıldı: ") + name + (added && added.length ? " · " + tx("Eklenen meslekler: ") + added.join(", ") : ""));
    } catch (e) { this.fail(e); }
  }
  authorMiss(p) {
    const s = this.state, list = (p && p.assignments) || [];
    return (s.professions || []).filter(pf => (s.profRequired || {})[pf] !== false).filter(pf => !list.some(x => x.job === pf && s.authors.some(a => a.id === x.authorId)));
  }
  /** Şablonun kullandığı ama projede atanmamış zorunlu müellifler. Müellif bilgisi kullanmayan şablon
   *  eksik müellif yüzünden engellenmez; belge penceresinde elle seçim yapıldıysa o geçerlidir. */
  genAuthorMiss(t, gen) {
    const pr = gen.projectId && this.state.projects.find(p => p.id === gen.projectId);
    if (!t || !pr || gen.kind !== "project") return [];
    const need = tplNeeds(t), picked = gen.prof || {}, chosen = Array.isArray(gen.ids);
    // Tek kişilik "Müellif" değişkenleri için atanmış herhangi bir müellif yeter; liste hepsini ister.
    if (need.author && !need.authorList && !chosen && !(pr.assignments || []).length) return [tx("en az bir müellif")];
    return this.authorMiss(pr).filter(pf => (need.authorList && !chosen) || (need.profs.indexOf(pf) > -1 && !(pf in picked)) || (need.mimar && /mimar/i.test(pf)));
  }
  openGen(kind, d, prefer) {
    this.setState({ gen: { kind, ...d, tplId: prefer || null }, notifOpen: false, sheet: null }); }
  genSubject(g) {
    const s = this.state, parts = [];
    const pr = g.projectId && s.projects.find(p => p.id === g.projectId);
    if (pr) parts.push(pr.name);
    if (g.kind === "contractor" || (g.contractorIds || []).length) {
      const ids = g.kind === "contractor" ? (g.ids || (g.contractorId ? [g.contractorId] : [])) : g.contractorIds;
      const one = ids.length === 1 ? s.contractors.find(c => c.id === ids[0]) : null;
      parts.push(one ? one.title : ids.length + tx(" müteahhit"));
    }
    if (g.kind !== "contractor" && Array.isArray(g.ids)) {
      const one = g.ids.length === 1 ? s.authors.find(a => a.id === g.ids[0]) : null;
      parts.push(one ? one.first + " " + one.last : g.ids.length + tx(" müellif"));
    }
    return parts.join(" · ");
  }
  buildCtx(kind, d) {
    const s = this.state; d = d || {};
    const now = new Date(), A = (id) => s.authors.find(a => a.id === id);
    // Projede her atama bir satırdır (aynı kişi iki meslekte iki kez yer alır); _job o satırın mesleği.
    const assigned = (p) => (p.assignments || []).map(x => { const a = A(x.authorId); return a ? { ...a, _job: x.job } : null; }).filter(Boolean);
    // Kayıtlar birleştirilebilir: proje + seçili müellif(ler) + müteahhit (ör. bir projenin mühendis
    // müellifi için taahhütname). Seçim yoksa başlangıç türünün varsayılanı kullanılır.
    const project = d.projectId ? (s.projects.find(p => p.id === d.projectId) || null) : null;
    const jobIn = (id) => project ? (project.assignments || []).filter(x => x.authorId === id).map(x => x.job).join(", ") : "";
    let authors = [];
    if (kind !== "contractor" && Array.isArray(d.ids)) authors = d.ids.map(A).filter(Boolean).map(a => { const j = jobIn(a.id); return j ? { ...a, _job: j } : a; });
    else if (kind === "project" && project) authors = assigned(project);
    // Çoklu seçim: ilk müteahhit tekil değişkenleri, tamamı "Müteahhitler" listesini doldurur.
    const cids = kind === "contractor" ? (d.ids || (d.contractorId ? [d.contractorId] : [])) : (d.contractorIds || []);
    const contractors = cids.map(id => s.contractors.find(c => c.id === id)).filter(Boolean);
    let contractor = contractors[0] || null;
    if (project && !contractor) contractor = s.contractors.find(c => c.id === project.contractorId) || { title: project.contractor };
    const pAuthors = project ? assigned(project) : authors;
    const mimar = pAuthors.find(a => /mimar/i.test(a._job || (a.jobs || []).join(" "))) || null;
    const owners = project ? (project.owners || []) : [];
    const blocks = project ? projectBlocks(project) : [];
    const firmOf = (id) => (s.inspections || []).find(x => x.id === id) || null;
    const proxy = (project && project.proxy) || {};
    const au = (a) => a ? { adSoyad: ((a.first || "") + " " + (a.last || "")).trim(), tc: a.tc || "", telefon: a.phone || "", meslek: a._job || (a.jobs || []).join(", "), sirket: a.company || "", sicil: a.sicil || "", adres: a.address || "" } : {};
    const v = {};
    const put = (pre, o) => Object.keys(o).forEach(k => { v[pre + "." + k] = o[k]; });
    const ref = project || contractor || authors[0] || {};
    const pad = (x) => String(x).padStart(2, "0");
    put("genel", { tarih: pad(now.getDate()) + "." + pad(now.getMonth() + 1) + "." + now.getFullYear(), tarihUzun: now.toLocaleDateString(LOC(), { day: "numeric", month: "long", year: "numeric" }), sirket: s.company.name, belgeNo: "BLG-" + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) + "-" + String(ref.id || "0").toUpperCase().slice(0, 4) });
    if (project) put("proje", {
      adi: project.name, ada: project.ada, parsel: project.parsel, pafta: project.pafta || "", mahalle: project.mahalle || "", cadde: project.street || "",
      il: project.province || "", ilce: project.district || "", belediye: project.municipality || "",
      adres: [project.mahalle, project.street, [project.district, project.province].filter(Boolean).join(" / ")].filter(Boolean).join(", "), yibf: blocks.map(b => b.yibf).filter(Boolean).join(", "), blokSayisi: blocks.length > 1 ? String(blocks.length) : "", durum: STATUS_LABEL(project.status || (project.done ? "iskan" : "uygulama")),
      belgeDurumu: s.docTypes.map(dt => dt.name + ": " + ((project.docs || {})[dt.id] ? tx("var") : dt.required ? tx("EKSİK") : "—")).join(", "), not: project.note || "",
    });
    if (project) {
      const dt = detailText(project.details);
      put("ozellik", { arsaDurumu: dt.landStatus, arsaAlani: dt.landArea, imarDurumu: dt.zoning, kentselDonusum: dt.urbanRenewal, yikimDurumu: dt.demolition, yapiSinifi: dt.buildingClass, katAdedi: dt.floors, insaatAlani: dt.buildingArea, daireIsinma: dt.flatHeating, binaIsinma: dt.buildingHeating });
    }
    // Yapı denetim tekil değişkenleri ilk bloğun firmasıdır; bloklar listesi her bloğu ayrı verir.
    const b0 = blocks[0] || {};
    const firm = project ? firmOf(b0.inspectionId) : null;
    put("yapiDenetim", { firma: firm ? firm.name : ((project && project.inspection) || ""), telefon: (firm && firm.phone) || "", yibf: b0.yibf || "" });
    if (contractor) put("muteahhit", { unvan: contractor.title || "", yetkili: contractor.owner || "", yetkiliTc: contractor.ownerTc || "", yetkiNo: contractor.licence || "", sinif: contractor.rank || "", telefon: contractor.phone || "", adres: contractor.address || "" });
    put("mimar", au(mimar)); put("muellif", au(authors[0]));
    // Meslek müellifleri: belge penceresinde seçilen kişi (d.prof), yoksa projede o mesleğe atanan
    // ilk müellif; proje yoksa seçili müelliflerden o mesleği olan.
    const profs = (s.professions || []).slice();
    pAuthors.forEach(a => { if (a._job && profs.indexOf(a._job) < 0) profs.push(a._job); });
    profs.forEach(pf => {
      const pick = (d.prof || {})[pf];
      let a = pick ? A(pick) : null;
      if (a) a = { ...a, _job: pf };
      else if (pick === "") a = null; // "Atanmamış" seçildi: boş kalsın
      else if (project) a = pAuthors.find(x => x._job === pf) || null;
      else a = authors.find(x => (x.jobs || []).indexOf(pf) > -1) || null;
      put("meslek[" + pf + "]", au(a));
    });
    const o0 = owners[0] || {};
    put("arsaSahibi", { ad: o0.name || "", tc: o0.tc || "", telefon: o0.phone || "", adres: o0.address || "", hisse: o0.share || "", digerHisse: project && project.ownersRest ? shareTotal(owners, true).rest : "" });
    put("vekil", { ad: proxy.name || "", tc: proxy.tc || "", telefon: proxy.phone || "", adres: proxy.address || "" });
    return { brand: s.palette && s.palette.pri, vals: v, lists: {
      muellifler: authors.map((a, i) => ({ sira: i + 1, ...au(a) })),
      bloklar: blocks.map((b, i) => { const f = firmOf(b.inspectionId); return { sira: i + 1, blok: b.name || "", yibf: b.yibf || "", yapiDenetim: f ? f.name : "", telefon: (f && f.phone) || "" }; }),
      denetciler: (firm ? (firm.inspectors || []) : []).map((x, i) => ({ sira: i + 1, ad: x.name || "", tc: x.tc || "" })),
      muteahhitler: contractors.map((x, i) => ({ sira: i + 1, unvan: x.title || "", yetkili: x.owner || "", yetkiliTc: x.ownerTc || "", yetkiNo: x.licence || "", sinif: x.rank || "", telefon: x.phone || "", adres: x.address || "" })),
      arsaSahipleri: owners.map((o, i) => ({ sira: i + 1, ad: o.name || "", tc: o.tc || "", telefon: o.phone || "", adres: o.address || "", hisse: o.share || "", imza: "" })),
    } };
  }
  paperHtml(t, ctx) {
    const g = geom(t), px = (mm) => Math.round(mm * 3.7795);
    const H = renderTpl(t.header, ctx, "screen"), F = renderTpl(t.footer, ctx, "screen");
    const segs = renderTpl(t.body, ctx, "print").split("@@PB@@");
    const hH = hasContent(H), hF = hasContent(F);
    const pn = t.pageNo ? '<div data-pn="1" style="margin-top:6px;font-family:Arial,sans-serif;font-size:9pt;color:#555;text-align:' + (t.pageNoPos || "right") + '"></div>' : "";
    const sheet = (b) => '<div data-sheet="1" data-h="' + px(g.h) + '" style="width:' + px(g.w) + "px;height:" + px(g.h) + "px;box-sizing:border-box;background:#fff;color:#111;text-align:left;box-shadow:0 2px 14px rgba(0,0,0,.14);padding:" + px(g.m.t) + "px " + px(g.m.r) + "px " + px(g.m.b) + "px " + px(g.m.l) + "px;font-family:" + t.font + ";font-size:" + t.fontSize + 'pt;line-height:1.4;display:flex;flex-direction:column;overflow:hidden;margin:0 0 18px">' + (hH ? '<div style="flex:none;margin-bottom:10px">' + H + "</div>" : "") + '<div data-b="1" style="flex:1 1 auto;min-height:0;overflow:hidden">' + b + "</div>" + (hF || pn ? '<div style="flex:none;margin-top:10px">' + (hF ? F : "") + pn + "</div>" : "") + "</div>";
    return '<div data-zin="1" style="width:' + px(g.w) + 'px;--pa:' + paraPt(t) + 'pt">' + segs.map(sheet).join("") + "</div>";
  }
  paginate(root) {
    if (!root) return;
    const list = () => Array.from(root.querySelectorAll("[data-sheet]"));
    let i = 0, guard = 0;
    while (i < list().length && guard++ < 300) {
      const sh = list()[i], body = sh.querySelector("[data-b]");
      const over = () => body.scrollHeight > body.clientHeight + 1;
      if (body && over()) {
        const nx = sh.cloneNode(true), nb = nx.querySelector("[data-b]"); nb.innerHTML = "";
        let moved = false;
        while (over()) {
          const last = body.lastElementChild;
          if (last && last.tagName === "TABLE" && this.splitTableRow(last, nb)) { moved = true; continue; }
          if (body.children.length < 2) break;
          nb.insertBefore(last, nb.firstChild);
          moved = true;
        }
        if (moved) sh.parentNode.insertBefore(nx, sh.nextSibling);
        else { sh.style.height = "auto"; sh.style.minHeight = sh.getAttribute("data-h") + "px"; body.style.overflow = "visible"; }
      }
      i++;
    }
    const all = list();
    all.forEach((s, j) => { s.querySelectorAll("[data-pn]").forEach(p => { p.textContent = tx("Sayfa") + " " + (j + 1) + " / " + all.length; }); if (j === all.length - 1) s.style.marginBottom = "0"; });
  }
  /** Uzun tablonun son satırını sonraki sayfadaki devam tablosuna taşır; başlık satırı tekrar eder. */
  splitTableRow(table, nextBody) {
    const rows = Array.from(table.tBodies[0] ? table.tBodies[0].rows : table.rows);
    if (rows.length < 2) return false;
    let tail = nextBody.firstElementChild;
    if (!tail || !tail.hasAttribute("data-cont")) {
      tail = table.cloneNode(false);
      tail.setAttribute("data-cont", "1");
      const cols = table.querySelector(":scope > colgroup");
      if (cols) tail.appendChild(cols.cloneNode(true));
      if (table.tHead) tail.appendChild(table.tHead.cloneNode(true));
      tail.appendChild(document.createElement("tbody"));
      nextBody.insertBefore(tail, nextBody.firstChild);
    }
    const tbody = tail.tBodies[0];
    tbody.insertBefore(rows[rows.length - 1], tbody.firstChild);
    return true;
  }
  watchZoom(k, wrap) {
    this._zw = this._zw || {}; this._zro = this._zro || {};
    if (this._zro[k]) { this._zro[k].disconnect(); this._zro[k] = null; }
    this._zw[k] = wrap;
    const area = wrap && wrap.closest ? wrap.closest("[data-zarea]") : null;
    if (!area) return;
    if (!area._zwheel) {
      area._zwheel = true;
      area.addEventListener("wheel", (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); this.zoomStep(k, e.deltaY < 0 ? 1 : -1); }, { passive: false });
    }
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => { this._zraf = this._zraf || {}; cancelAnimationFrame(this._zraf[k]); this._zraf[k] = requestAnimationFrame(() => this.layoutZoom(k)); });
    ro.observe(area); if (wrap.firstElementChild) ro.observe(wrap.firstElementChild);
    this._zro[k] = ro;
  }
  layoutZoom(k) {
    const wrap = (this._zw || {})[k]; if (!wrap || !wrap.isConnected) return;
    const inner = wrap.firstElementChild; if (!inner) return;
    const area = wrap.closest("[data-zarea]") || wrap.parentNode, cs = getComputedStyle(area);
    const W = inner.offsetWidth, H = inner.offsetHeight; if (!W) return;
    const aw = area.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
    const zs = (this.state.zoom || {})[k];
    const z = typeof zs === "number" ? zs : Math.max(0.25, Math.min(1, aw / W));
    inner.style.transformOrigin = "0 0"; inner.style.transform = "scale(" + z + ")";
    wrap.style.width = Math.ceil(W * z) + "px"; wrap.style.height = Math.ceil(H * z) + "px"; wrap.style.margin = "0 auto";
    this._zcur = this._zcur || {}; this._zcur[k] = z;
    const lbl = Math.round(z * 100) + "%";
    if ((this.state.zoomLbl || {})[k] !== lbl) this.setState(st => ({ zoomLbl: { ...(st.zoomLbl || {}), [k]: lbl } }));
  }
  zoomStep(k, dir) {
    const z = (this._zcur || {})[k] || 1;
    const nz = dir > 0 ? Math.min(2, (Math.floor(z * 10 + 0.001) + 1) / 10) : Math.max(0.3, (Math.ceil(z * 10 - 0.001) - 1) / 10);
    this.setState(st => ({ zoom: { ...(st.zoom || {}), [k]: nz } }), () => this.layoutZoom(k));
  }
  zoomSet(k, v) { this.setState(st => ({ zoom: { ...(st.zoom || {}), [k]: v } }), () => this.layoutZoom(k)); }
  printHtml(t, ctx, title) {
    const g = geom(t), m = g.m;
    const H = renderTpl(t.header, ctx, "print").replace(/@@PB@@/g, ""), F = renderTpl(t.footer, ctx, "print").replace(/@@PB@@/g, "");
    const segs = renderTpl(t.body, ctx, "print").split("@@PB@@");
    const hH = hasContent(H), hF = hasContent(F);
    const boxName = { left: "bottom-left", center: "bottom-center", right: "bottom-right" }[t.pageNoPos || "right"];
    const pn = t.pageNo ? "@" + boxName + '{content:"' + tx("Sayfa") + ' " counter(page) " / " counter(pages);font-family:Arial,sans-serif;font-size:9pt;color:#555}' : "";
    const seg = (h) => '<table class="pg"><thead><tr><td><div class="sh"></div></td></tr></thead><tfoot><tr><td><div class="sf"></div></td></tr></tfoot><tbody><tr><td>' + h + "</td></tr></tbody></table>";
    const css = "@page{size:" + (t.size === "Letter" ? "letter" : t.size) + " " + g.or + ";margin:" + m.t + "mm " + m.r + "mm " + m.b + "mm " + m.l + "mm;" + pn + "}html,body{margin:0;padding:0;background:#fff}body{font-family:" + t.font + ";font-size:" + t.fontSize + "pt;color:#111;line-height:1.4;-webkit-print-color-adjust:exact;print-color-adjust:exact}p{margin:0 0 " + paraPt(t) + "pt}td p,th p{margin:0}.pg{width:100%;border-collapse:collapse}.pg>thead>tr>td,.pg>tfoot>tr>td,.pg>tbody>tr>td{padding:0;border:0}[data-float]{position:absolute;z-index:2}.brk{break-after:page;page-break-after:always;height:0}#H{position:fixed;top:0;left:0;right:0}#F{position:fixed;bottom:0;left:0;right:0}img{max-width:100%}@media screen{body{padding:" + m.t + "mm " + m.r + "mm " + m.b + "mm " + m.l + "mm;max-width:" + g.w + "mm;box-sizing:border-box;margin:0 auto}#H,#F{position:static}.sh,.sf{display:none}}";
    return "<!DOCTYPE html><html><head><meta charset=\"utf-8\"><title>" + esc(title) + "</title><style>" + css + "</style></head><body>" + (hH ? '<div id="H">' + H + "</div>" : "") + segs.map(seg).join('<div class="brk"></div>') + (hF ? '<div id="F">' + F + "</div>" : "") + "</body></html>";
  }
  /** Belgeyi görünmez alanda sayfalar ve her sayfayı metin olarak PDF'e yazar. */
  async pdfTpl(t, ctx, title) {
    const g = geom(t);
    const host = document.createElement("div");
    host.style.cssText = "position:absolute;left:-20000px;top:0;";
    host.innerHTML = cleanHtml(this.paperHtml(t, ctx));
    document.body.appendChild(host);
    try {
      await Promise.all(Array.from(host.querySelectorAll("img")).map(img => img.decode().catch(() => {})));
      this.paginate(host.firstElementChild);
      const { sheetsToPdf } = await import("../documents/pdf");
      return await sheetsToPdf(host, { widthMm: g.w, heightMm: g.h, format: g.fmt, orientation: g.or, title, lang: LOC() === "tr-TR" ? "tr" : "en" });
    } finally { host.remove(); }
  }
  saveBlob(blob, name) {
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    this.toast(name + tx(" indiriliyor."));
  }
  async wordTpl(t, ctx, fname) {
    const blob = await htmlToDocx({
      header: renderTpl(t.header, ctx, "word"), body: renderTpl(t.body, ctx, "word"), footer: renderTpl(t.footer, ctx, "word"),
      font: t.font, fontSize: t.fontSize, paraAfter: paraPt(t), pageNo: !!t.pageNo, pageNoPos: t.pageNoPos || "right", pageLabel: tx("Sayfa"), geometry: geom(t),
    });
    this.saveBlob(blob, fname + ".docx");
  }
  async genRun(kind, t, ctx, subj, gen) {
    if (this.state.genBusy) return;
    const miss = this.genAuthorMiss(t, gen);
    if (miss.length) return this.toast(tx("Bu şablon müellif bilgisi kullanıyor. Önce atayın: ") + miss.join(", "));
    const fname = (t.name + " - " + subj).replace(/[\\/:*?"<>|]+/g, "").trim();
    if (kind === "print") {
      printFrame(this.printHtml(t, ctx, fname), alignPrintBands);
      return;
    }
    this.setState({ genBusy: kind });
    try {
      if (kind === "word") await this.wordTpl(t, ctx, fname);
      else {
        const pdf = await this.pdfTpl(t, ctx, fname);
        if (kind === "pdf") { pdf.save(fname + ".pdf"); this.toast(fname + ".pdf" + tx(" indiriliyor.")); }
        else {
          const blob = pdf.output("blob");
          await this.api.upload("/projects/" + gen.projectId + "/files?name=" + encodeURIComponent(fname + ".pdf"), blob);
          await this.refresh();
          this.toast(tx("Belge projenin ek dosyalarına kaydedildi."));
        }
      }
    } catch (e) { this.toast(tx("Belge oluşturulamadı.")); }
    this.setState({ genBusy: "" });
  }
  applyTheme() { if (typeof document !== "undefined") document.body.setAttribute("data-theme", this.state.theme); }
  mkRef(n) { return this._refs[n] || (this._refs[n] = (elm) => { this.r[n] = elm; }); }
}
