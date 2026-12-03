// @ts-nocheck -- DOM yoğun, prototipten taşınmış düzenleyici kodu; davranış E2E testiyle doğrulanır.
// Belge şablonu düzenleyicisi: içerik alanları, seçim, tablo ve geçmiş işlemleri.
import { tx, LOC } from "../i18n";
import { SIZES, FONTS } from "../domain/constants";
import { V, TABLE, PB_HTML, varLabel, SLOT_ZOOM, CHIP_CSS, geom } from "../documents/template";
import { cleanHtml } from "../documents/sanitize";
import { AppCore } from "./AppCore";

export class EditorController extends AppCore {
  slotRef(name) {
    this._sr = this._sr || {};
    return this._sr[name] || (this._sr[name] = (el) => {
      this._se = this._se || {}; this._se[name] = el;
      if (el) { const h = (this._sh || {})[name] || ""; el.innerHTML = cleanHtml(h); el._h = h; this.afterSlot(name, el); }
      else this.watchZoom(SLOT_ZOOM[name], null);
    });
  }
  afterSlot(name, el) { this.paginate(el.firstElementChild); this.watchZoom(SLOT_ZOOM[name], el); this.layoutZoom(SLOT_ZOOM[name]); }
  applySlots() {
    const se = this._se || {}, sh = this._sh || {};
    Object.keys(se).forEach(k => { const el = se[k]; const h = sh[k] || ""; if (el && el.isConnected && el._h !== h) { el.innerHTML = cleanHtml(h); el._h = h; this.afterSlot(k, el); } });
  }
  zoomWrapRef(k) {
    this._zwr = this._zwr || {};
    return this._zwr[k] || (this._zwr[k] = (el) => { this.watchZoom(k, el); if (el) requestAnimationFrame(() => this.layoutZoom(k)); });
  }
  zoneRef(z) {
    this._zr = this._zr || {};
    return this._zr[z] || (this._zr[z] = (el) => {
      this._ze = this._ze || {};
      if (!el) { delete this._ze[z]; return; }
      this._ze[z] = el;
      el.contentEditable = "true"; el.spellcheck = false; el.dataset.docEdit = "1";
      this.watchPages(el);
      el.innerHTML = cleanHtml(this._zh[z] || "");
      this.relabel(el);
      el.oninput = () => { this.syncZones(false, true); this.keepCaretVisible(); };
      el.onkeyup = (e) => { if (/^(Arrow|Page|Home|End|Enter)/.test(e.key)) this.keepCaretVisible(); };
      el.onfocus = () => { this._zone = z; try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (e) {} };
      el.onpointermove = (e) => { if (this._drag || e.pointerType === "touch") return; const h = this.tblHit(e, el), cu = h ? (h.kind === "col" ? "col-resize" : "row-resize") : ""; if (el.style.cursor !== cu) el.style.cursor = cu; };
      el.onpointerdown = (e) => { if (e.button !== 0) return; const h = this.tblHit(e, el); if (!h) return; e.preventDefault(); this.tblDrag(e, h, el); };
      // Dokunmatikte kenardan başlayan hareket sayfayı kaydırmasın, tabloyu boyutlandırsın.
      el.addEventListener("touchstart", (e) => { const t = e.touches[0]; if (t && this.tblHit({ target: t.target, clientX: t.clientX, clientY: t.clientY, pointerType: "touch" }, el)) e.preventDefault(); }, { passive: false });
      el.onclick = (e) => {
        const img = e.target && e.target.tagName === "IMG" ? e.target : null; this._img = img; if (!!img !== !!this.state.edImg) this.setState({ edImg: !!img });
        this.imgHandles();
        // Değişken çipine tıklamak onu seçer: boyut, renk, yazı tipi ve kalın/italik çipe uygulanır.
        const chip = e.target && e.target.closest ? e.target.closest("[data-v]") : null;
        if (chip && el.contains(chip)) { this._zone = z; this.selectChip(chip); this.onSel(); }
      };
      el.onkeydown = (e) => {
        if (!(e.metaKey || e.ctrlKey)) return;
        const k = (e.key || "").toLowerCase();
        if (k === "s") { e.preventDefault(); this.saveTpl(); }
        else if (k === "z" && !e.shiftKey) { e.preventDefault(); this.histGo(-1); }
        else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); this.histGo(1); }
      };
    });
  }
  /** Sayfa sınırları: düzenleyicide gövde, belge çıktısındaki gibi sayfalara bölünür ve her sınır
   *  kesikli çizgiyle gösterilir. Hesap paginate() ile aynı: sayfa başına gövde yüksekliği kağıt
   *  yüksekliğinden kenar boşlukları, üst bilgi ve alt bilgi (sayfa numarası dahil) düşülerek bulunur;
   *  sığmayan blok sonraki sayfaya geçer, uzun tablo satır satır bölünür, elle sayfa sonu sayacı
   *  sıfırlar. Son sayfa da tam boyda görünsün diye gövdeye en az yükseklik verilir (kaydedilmez). */
  marksRef() { return this._mr || (this._mr = (el) => { this._marks = el; if (el) this.schedPages(); }); }
  watchPages(el) {
    if (typeof ResizeObserver === "undefined") return;
    if (!this._pro) this._pro = new ResizeObserver(() => this.schedPages());
    this._pro.observe(el);
  }
  schedPages() {
    if (this._prf) return;
    this._prf = requestAnimationFrame(() => { this._prf = 0; try { this.pageMarks(); } catch (e) {} });
  }
  pageMarks() {
    const mk = this._marks, ze = this._ze || {}, body = ze.body, d = this.state.tplDraft;
    if (!mk || !d || !body || !body.isConnected || this.state.tplMode === "preview") return;
    const g = geom(d), px = (mm) => mm * 3.7795, has = (el) => !!el && !!el.textContent.trim() || !!(el && el.querySelector("img,table,[data-v]"));
    const hH = has(ze.header) ? ze.header.offsetHeight + 10 : 0;
    const fH = (has(ze.footer) ? ze.footer.offsetHeight : 0) + (d.pageNo ? 23 : 0);
    const cap = Math.max(60, px(g.h) - px(g.m.t) - px(g.m.b) - hH - (fH ? fH + 10 : 0));
    // marks: otomatik sınırlar (y, yeni sayfanın no'su); gaps: çerçevenin kesildiği aralıklar
    // (otomatik sınır çizgisi ya da elle eklenen sayfa sonu öğesi).
    const marks = [], gaps = [];
    let top = body.offsetTop, page = 1;
    const brk = (y) => { page++; marks.push({ y, n: page }); gaps.push([y - 9, y + 3]); top = y; };
    Array.from(body.children).forEach((el: any) => {
      if (el.hasAttribute("data-float")) return;
      const t = el.offsetTop, b = t + el.offsetHeight;
      if (el.hasAttribute("data-pb")) { top = b; page++; gaps.push([t, b]); return; }
      if (b - top <= cap) return;
      if (el.tagName === "TABLE") {
        Array.from(el.rows).forEach((r: any) => {
          const rt = t + r.offsetTop, rb = rt + r.offsetHeight;
          if (rb - top > cap && rt > top + 1) brk(rt);
        });
      } else if (t > top + 1) brk(t);
      while (b - top > cap + 1) brk(top + cap);
    });
    // Son sayfa tam boy: gövde en az son sayfanın sonuna kadar uzanır.
    const need = Math.round(top - body.offsetTop + cap);
    if (Math.abs((parseFloat(body.style.minHeight) || 0) - need) > 1) body.style.minHeight = need + "px";
    // Kenar boşlukları: kenar alanları hafifçe gölgelenir, her sayfanın yazı alanı noktalı
    // çerçeveyle gösterilir (Word'deki metin sınırları gibi). Sayfa sınırında bir sayfanın alt ve
    // sonrakinin üst boşluğu çıktıda araya girer; düzenleyicide yer kaplamaz, çerçeve orada kesilir.
    const paper = mk.parentElement, cs = getComputedStyle(paper), pd = (k) => Math.round(parseFloat(cs[k]) || 0);
    const pT = pd("paddingTop"), pR = pd("paddingRight"), pB = pd("paddingBottom"), pL = pd("paddingLeft"), H = paper.clientHeight;
    const tint = "position:absolute;background:rgba(98,110,170,.05)";
    let html = '<div style="' + tint + ';left:0;right:0;top:0;height:' + pT + 'px"></div>'
      + '<div style="' + tint + ';left:0;right:0;bottom:0;height:' + pB + 'px"></div>'
      + '<div style="' + tint + ';left:0;width:' + pL + 'px;top:' + pT + 'px;bottom:' + pB + 'px"></div>'
      + '<div style="' + tint + ';right:0;width:' + pR + 'px;top:' + pT + 'px;bottom:' + pB + 'px"></div>';
    let from = pT;
    gaps.sort((x, y) => x[0] - y[0]).concat([[H - pB, H]]).forEach(([ga, gb]) => {
      const a = Math.round(from), b = Math.round(ga); from = Math.max(from, gb);
      if (b - a > 4) html += '<div style="position:absolute;left:' + (pL - 1) + 'px;right:' + (pR - 1) + 'px;top:' + (a - 1) + 'px;height:' + (b - a + 2) + 'px;box-sizing:border-box;border:1px dotted #aab1d0"></div>';
    });
    html += marks.map(({ y, n }) => '<div style="position:absolute;left:0;right:0;top:' + Math.round(y - 3) + 'px;border-top:1.5px dashed #9aa3c7;height:0"><span style="position:absolute;right:8px;top:-8px;background:#fff;padding:0 6px;font-family:Arial,sans-serif;font-size:8.5px;font-weight:700;letter-spacing:.5px;line-height:16px;color:#8a90b0">' + tx("SAYFA") + " " + n + "</span></div>").join("");
    if (mk._h !== html) { mk.innerHTML = html; mk._h = html; }
    if (this.state.edPages !== page) this.setState({ edPages: page });
  }
  /** Yazarken imleç üstteki şeridin ve alttaki yakınlaştırma çubuğunun arkasında kalmasın:
   *  tarayıcı imleci pencere kenarına kadar kaydırır, yapışkan çubukları hesaba katmaz. */
  keepCaretVisible() {
    const sel = window.getSelection(); if (!sel || !sel.rangeCount) return;
    const r = sel.getRangeAt(0);
    let rect = r.getBoundingClientRect();
    if (!rect.height) { const n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode; if (n && n.getBoundingClientRect) rect = n.getBoundingClientRect(); }
    if (!rect.height) return;
    const bar = document.querySelector("[data-edbar]"), rib = document.querySelector("[data-stickbar]");
    const bottom = (bar ? bar.getBoundingClientRect().top : window.innerHeight) - 56;
    const top = (rib ? rib.getBoundingClientRect().bottom : 0) + 24;
    if (rect.bottom > bottom) window.scrollBy(0, rect.bottom - bottom);
    else if (rect.top < top) window.scrollBy(0, rect.top - top);
  }
  relabel(root) {
    // Çip çevresinin yazı tipini ve boyutunu alır (font:inherit). Rengi normalde marka rengidir;
    // kullanıcı çipe ya da çevresine renk verdiyse (data-ink) o renk görünür. Çıktıda çip düz
    // metne dönüşür ve aynı çevre biçimini taşır.
    root.querySelectorAll("[data-v]").forEach(n => {
      n.textContent = varLabel(n.getAttribute("data-v")); n.setAttribute("contenteditable", "false");
      this.liftChipStyle(n);
      const ink = this.inkedChip(n, root);
      n.setAttribute("style", CHIP_CSS + (ink ? ";color:inherit" : ""));
      if (ink) n.setAttribute("data-ink", "1"); else n.removeAttribute("data-ink");
      if (n !== this._chipOn) n.removeAttribute("data-on");
    });
    root.querySelectorAll("[data-pb]").forEach(n => n.setAttribute("contenteditable", "false"));
  }
  /** Tarayıcı biçimi doğrudan çipin kendisine yazmış olabilir (execCommand); çip stili her
   *  seferinde sıfırlandığından bu biçim saran bir <span>'a taşınır, kaybolmaz. */
  liftChipStyle(n) {
    const st = n.style, own = {};
    if (st.color && st.color !== "inherit" && st.color.replace(/\s/g, "") !== "rgb(42,49,128)") own.color = st.color;
    ["fontSize", "fontFamily", "fontWeight", "fontStyle"].forEach(k => { const x = st[k]; if (x && x !== "inherit" && x !== "initial") own[k] = x; });
    if (!Object.keys(own).length) return;
    const w = document.createElement("span"); Object.assign(w.style, own);
    n.parentNode.insertBefore(w, n); w.appendChild(n);
  }
  /** Çipin üstünde (bölge içinde) açık bir yazı rengi var mı? */
  inkedChip(n, root) {
    for (let p = n.parentNode; p && p !== root && p.nodeType === 1; p = p.parentNode) {
      if ((p.style && p.style.color) || (p.tagName === "FONT" && p.getAttribute("color"))) return true;
    }
    return false;
  }
  /** Seçim tam olarak tek bir değişken çipini kapsıyorsa o çip. */
  chipOf(r) {
    if (!r || r.collapsed || r.startContainer !== r.endContainer || r.endOffset - r.startOffset !== 1) return null;
    const n = r.startContainer.childNodes && r.startContainer.childNodes[r.startOffset];
    return n && n.nodeType === 1 && n.hasAttribute("data-v") ? n : null;
  }
  selectChip(chip) {
    const r = document.createRange(); r.selectNode(chip);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
    this._range = r.cloneRange();
    this.markChip(chip);
  }
  markChip(chip) {
    if (this._chipOn && this._chipOn !== chip) this._chipOn.removeAttribute("data-on");
    this._chipOn = chip || null;
    if (chip) chip.setAttribute("data-on", "1");
  }
  /** Seçili çipe biçim: çip, yalnızca onu saran bir <span> içine alınır ve stil oraya yazılır.
   *  Böylece sunucu temizleyicisinin zaten izin verdiği satır içi stil kullanılır; çıktıda
   *  çip metne dönüşünce biçim aynen kalır. Çip seçili değilse false döner. */
  chipFormat(apply) {
    const el = this.restoreSel(); if (!el) return false;
    const chip = this.chipOf(this._range); if (!chip) return false;
    this.wrapChip(chip, el, apply);
    this.relabel(el); this.selectChip(chip);
    this.syncZones(); this.onSel();
    return true;
  }
  /** Çipi yalnızca onu saran bir <span> içine alır (varsa onu kullanır) ve stili oraya yazar. */
  wrapChip(chip, el, apply) {
    const p = chip.parentNode;
    const lone = p && p !== el && p.tagName === "SPAN" && !p.hasAttribute("data-v")
      && Array.from(p.childNodes).every(x => x === chip || (x.nodeType === 3 && !x.nodeValue.replace(/\u200B/g, "").trim()));
    let w = lone ? p : null;
    if (!w) { w = document.createElement("span"); p.insertBefore(w, chip); w.appendChild(chip); }
    apply(w.style, getComputedStyle(w));
    if (!w.getAttribute("style")) w.replaceWith(chip);
  }
  /** Seçime giren çipler: tarayıcının biçim komutları düzenlenemez (contenteditable=false)
   *  çipleri atlar; aynı biçim bunlara ayrıca uygulanır. */
  chipsIn(el, r) { return r && !r.collapsed ? Array.from(el.querySelectorAll("[data-v]")).filter(ch => r.intersectsNode(ch)) : []; }
  syncZones(silent, typing) {
    const ze = this._ze || {};
    this.schedPages();
    Object.keys(ze).forEach(z => { this._zh[z] = ze[z].innerHTML.replace(/ data-on="1"/g, ""); });
    if (!silent && !this.state.tplDirty) this.setState({ tplDirty: true });
    if (!silent) this.histPush(typing);
  }
  histReset() { clearTimeout(this._ht); this._ht = null; this._hs = [JSON.stringify(this._zh || {})]; this._hi = 0; }
  histPush(typing) {
    clearTimeout(this._ht); this._ht = null;
    if (typing) { this._ht = setTimeout(() => { this._ht = null; this.histPush(false); }, 450); return; }
    if (!this._hs) this.histReset();
    const cur = JSON.stringify(this._zh || {});
    if (this._hs[this._hi] === cur) return;
    this._hs = this._hs.slice(0, this._hi + 1); this._hs.push(cur);
    if (this._hs.length > 150) this._hs.shift();
    this._hi = this._hs.length - 1;
    this.setState(st => ({ histTick: (st.histTick || 0) + 1 }));
  }
  histGo(d) {
    if (this._ht) { this.syncZones(true); this.histPush(false); }
    if (!this._hs) return;
    const ni = this._hi + d; if (ni < 0 || ni >= this._hs.length) return;
    this._hi = ni; this._zh = JSON.parse(this._hs[ni]);
    const ze = this._ze || {};
    Object.keys(ze).forEach(z => { ze[z].innerHTML = cleanHtml(this._zh[z] || ""); this.relabel(ze[z]); });
    this._range = null; this._img = null; this._blk = null;
    const el = ze[this._zone] || ze.body;
    if (el) { el.focus(); const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); this._range = r.cloneRange(); }
    this.setState(st => ({ tplDirty: true, edInTable: false, edInBox: false, edImg: false, histTick: (st.histTick || 0) + 1 }));
  }
  tblState(t) {
    const c0 = t.rows[0] && t.rows[0].cells[0];
    return { hdr: t.dataset.hdr ? t.dataset.hdr === "1" : !!(c0 && c0.tagName === "TH"), band: t.dataset.band === "1", fc: t.dataset.fc === "1", bc: t.dataset.bc || "#444444", bw: t.dataset.bw || "1px", bm: t.dataset.bm || "all" };
  }
  tblCtx() {
    const el = this.restoreSel(); if (!el || !this._range) return null;
    let n = this._range.startContainer; n = n.nodeType === 1 ? n : n.parentNode;
    const cell = n && n.closest ? n.closest("td,th") : null; if (!cell || !el.contains(cell)) return null;
    const table = cell.closest("table"), r = this._range;
    let cells = Array.from(table.querySelectorAll("td,th")).filter(c => c.closest("table") === table && r.intersectsNode(c));
    if (!cells.length) cells = [cell];
    return { el, cell, table, cells, tr: cell.parentNode };
  }
  tblBorders(t) {
    const st = this.tblState(t), b = st.bw + " solid " + st.bc, rows = Array.from(t.rows), last = rows.length - 1;
    rows.forEach((rw, ri) => { const cs = Array.from(rw.cells); cs.forEach((x, ci) => {
      if (st.bm === "all") { x.style.border = b; return; }
      x.style.border = "none";
      if (st.bm === "horiz") { x.style.borderTop = b; x.style.borderBottom = b; }
      if (st.bm === "outer") { if (ri === 0) x.style.borderTop = b; if (ri === last) x.style.borderBottom = b; if (ci === 0) x.style.borderLeft = b; if (ci === cs.length - 1) x.style.borderRight = b; }
    }); });
  }
  tblLook(t, op) {
    const st = this.tblState(t), rows = Array.from(t.rows);
    if (op === "hdr" && rows[0]) Array.from(rows[0].cells).forEach(c => { c.style.background = st.hdr ? "#efefef" : "transparent"; c.style.fontWeight = st.hdr ? "700" : "400"; });
    if (st.band || op === "band") rows.forEach((r, i) => { if (st.hdr && i === 0) return; const k = i - (st.hdr ? 1 : 0); Array.from(r.cells).forEach(c => { c.style.background = st.band && k % 2 === 1 ? "#f2f3f7" : ""; }); });
    if (op === "fc" || op === "hdr") rows.forEach((r, i) => { if (st.hdr && i === 0) return; const c = r.cells[0]; if (c) c.style.fontWeight = st.fc ? "700" : ""; });
  }
  tblN(t) { return Math.max(1, ...Array.from(t.rows).map(rw => Array.from(rw.cells).reduce((a, x) => a + (x.colSpan || 1), 0))); }
  cellCol(cell) { let k = 0; for (const x of Array.from(cell.parentNode.cells)) { if (x === cell) return k; k += x.colSpan || 1; } return k; }
  tblGrid(t) {
    const n = this.tblN(t), cg = t.querySelector(":scope > colgroup");
    let ws = null;
    if (cg && cg.children.length === n) { ws = Array.from(cg.children).map(x => parseFloat(x.style.width) || 0); if (ws.some(w => !(w > 0))) ws = null; }
    if (!ws) {
      const tw = t.getBoundingClientRect().width || 1, ref = Array.from(t.rows).find(rw => rw.cells.length === n);
      ws = ref ? Array.from(ref.cells).map(x => Math.max(0.5, x.getBoundingClientRect().width / tw * 100)) : Array(n).fill(100 / n);
    }
    const sm = ws.reduce((a, b) => a + b, 0) || 1;
    return ws.map(w => w * 100 / sm);
  }
  tblSetCols(t, ws) {
    const sm = ws.reduce((a, b) => a + b, 0) || 1; ws = ws.map(w => w * 100 / sm);
    t.style.tableLayout = "fixed";
    let cg = t.querySelector(":scope > colgroup");
    if (!cg) { cg = document.createElement("colgroup"); t.insertBefore(cg, t.firstChild); }
    cg.innerHTML = ws.map(w => '<col style="width:' + w.toFixed(2) + '%">').join("");
    Array.from(t.rows).forEach(rw => { let k = 0; Array.from(rw.cells).forEach(x => { const sp = x.colSpan || 1; x.style.width = ws.slice(k, k + sp).reduce((a, b) => a + b, 0).toFixed(2) + "%"; k += sp; }); });
  }
  rowMM(tr, measure) {
    const h = tr.style.height || "", MM = 96 / 25.4;
    if (/mm$/.test(h)) return parseFloat(h);
    if (/px$/.test(h)) return Math.round(parseFloat(h) / MM * 2) / 2;
    if (!measure) return 0;
    const t = tr.closest("table"), sc = (t.getBoundingClientRect().width / (t.offsetWidth || 1)) || 1;
    return Math.round(tr.getBoundingClientRect().height / sc / MM * 2) / 2;
  }
  tblHit(e, el) {
    const cell = e.target && e.target.closest ? e.target.closest("td,th") : null;
    if (!cell || !el.contains(cell)) return null;
    const r = cell.getBoundingClientRect(), T = e.pointerType === "touch" ? 12 : 4, x = e.clientX, y = e.clientY, tr = cell.parentNode, t = cell.closest("table");
    if (Math.abs(x - r.right) <= T) return { kind: "col", cell };
    if (Math.abs(x - r.left) <= T && cell.previousElementSibling) return { kind: "col", cell: cell.previousElementSibling };
    if (Math.abs(y - r.bottom) <= T) return { kind: "row", tr };
    const ri = Array.prototype.indexOf.call(t.rows, tr);
    if (Math.abs(y - r.top) <= T && ri > 0) return { kind: "row", tr: t.rows[ri - 1] };
    return null;
  }
  tblDrag(e, h, el) {
    const t = (h.cell || h.tr).closest("table"); if (!t) return;
    const sc = (t.getBoundingClientRect().width / (t.offsetWidth || 1)) || 1, x0 = e.clientX, y0 = e.clientY, MM = 96 / 25.4;
    let mv;
    if (h.kind === "col") {
      const ws = this.tblGrid(t), n = ws.length, k = Math.min(n - 1, this.cellCol(h.cell) + (h.cell.colSpan || 1) - 1), tw = t.offsetWidth || 1, mn = 12 / tw * 100;
      const p = t.parentNode, ps = getComputedStyle(p), pw = Math.max(tw, p.clientWidth - (parseFloat(ps.paddingLeft) || 0) - (parseFloat(ps.paddingRight) || 0));
      mv = (ev) => {
        const d = (ev.clientX - x0) / sc;
        if (k < n - 1) { const w2 = ws.slice(), dp = Math.max(mn - ws[k], Math.min(ws[k + 1] - mn, d / tw * 100)); w2[k] += dp; w2[k + 1] -= dp; this.tblSetCols(t, w2); }
        else { const nw = Math.max(Math.min(pw, 24 * n), Math.min(pw, tw + d)); t.style.width = (nw / pw * 100).toFixed(1) + "%"; if (!t.querySelector(":scope > colgroup")) this.tblSetCols(t, ws); }
      };
    } else {
      const tr = h.tr, hh = tr.getBoundingClientRect().height / sc;
      mv = (ev) => { const nh = Math.max(4 * MM, hh + (ev.clientY - y0) / sc); tr.style.height = (Math.round(nh / MM * 2) / 2) + "mm"; };
    }
    const bs = document.body.style, prevSel = bs.userSelect;
    bs.cursor = h.kind === "col" ? "col-resize" : "row-resize"; bs.userSelect = "none"; this._drag = true;
    const up = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); bs.cursor = ""; bs.userSelect = prevSel; this._drag = false; el.style.cursor = ""; this.syncZones(); this.onSel(); };
    window.addEventListener("pointermove", mv); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  }
  tblOp(op, v) {
    const c = this.tblCtx(); if (!c) return;
    const { table, cells, tr } = c, rows = Array.from(table.rows);
    const all = Array.from(table.querySelectorAll("td,th")).filter(x => x.closest("table") === table);
    if (op === "shade") cells.forEach(x => { x.style.background = v === "none" ? "" : v; });
    if (op === "valign") cells.forEach(x => { x.style.verticalAlign = v; });
    if (op === "pad") all.forEach(x => { x.style.padding = v; });
    if (op === "width") table.style.width = v;
    if (op === "dist") { const n = this.tblN(table); this.tblSetCols(table, Array(n).fill(100 / n)); }
    if (op === "colw") {
      const ws = this.tblGrid(table), n = ws.length; if (n < 2) return this.toast(tx("Tablonun tek sütunu var."));
      const c0 = this.cellCol(c.cell), c1 = Math.min(n - 1, c0 + (c.cell.colSpan || 1) - 1), nb = c1 + 1 < n ? c1 + 1 : c0 - 1; if (nb < 0) return;
      const d = Math.max(4 - ws[c1], Math.min(ws[nb] - 4, v)); ws[c1] += d; ws[nb] -= d; this.tblSetCols(table, ws);
    }
    if (op === "rowh") { const r0 = c.cell.parentNode; if (v === "auto") r0.style.height = ""; else r0.style.height = Math.max(4, Math.round((this.rowMM(r0, true) + v) * 2) / 2) + "mm"; }
    if (op === "split") {
      const x0 = c.cell, sp = x0.colSpan || 1; if (sp < 2) return this.toast(tx("Bu hücre birleştirilmiş değil."));
      const fixed = !!table.querySelector(":scope > colgroup"); const ws = fixed ? this.tblGrid(table) : null;
      x0.removeAttribute("colspan"); if (!fixed) x0.style.width = "";
      for (let i = 1; i < sp; i++) { const y = x0.cloneNode(false); y.innerHTML = "<br>"; x0.parentNode.insertBefore(y, x0.nextSibling); }
      if (fixed) this.tblSetCols(table, ws);
    }
    if (op === "bcolor" || op === "bwidth" || op === "bmode") { table.dataset[{ bcolor: "bc", bwidth: "bw", bmode: "bm" }[op]] = v; this.tblBorders(table); }
    if (op === "hdr" || op === "band" || op === "fc") { const st = this.tblState(table); table.dataset[op] = st[op] ? "0" : "1"; this.tblLook(table, op); }
    if (op === "merge") {
      const ord = Array.from(tr.cells).filter(x => cells.indexOf(x) > -1), ix = ord.map(x => x.cellIndex);
      if (ord.length < 2 || ord.length !== cells.length || ix[ix.length - 1] - ix[0] !== ix.length - 1) return this.toast(tx("Yalnızca aynı satırdaki yan yana hücreler birleştirilebilir."));
      const ws = table.querySelector(":scope > colgroup") ? this.tblGrid(table) : null;
      const first = ord[0];
      first.colSpan = ord.reduce((a, x) => a + (x.colSpan || 1), 0);
      ord.slice(1).forEach(x => { if (x.textContent.replace(/\u200B/g, "").trim() || x.querySelector("img,[data-v]")) first.insertAdjacentHTML("beforeend", " " + x.innerHTML); x.remove(); });
      if (ws) this.tblSetCols(table, ws);
    }
    this.syncZones(); this.onSel();
  }
  selBlocks(again) {
    const el = this.restoreSel(); if (!el) return [];
    const r = this._range;
    let bs = Array.from(el.querySelectorAll("p,h1,h2,h3,li,blockquote")).filter(b => r.intersectsNode(b) && !b.querySelector("p,h1,h2,h3,li"));
    if (!bs.length) { let n = r.startContainer; n = n.nodeType === 1 ? n : n.parentNode; const b = n && n.closest ? n.closest("p,h1,h2,h3,li,td,th,div") : null; if (b && b !== el && el.contains(b)) bs = [b]; }
    if (!bs.length && !again) { document.execCommand("formatBlock", false, "<p>"); const sel = window.getSelection(); if (sel.rangeCount) this._range = sel.getRangeAt(0).cloneRange(); return this.selBlocks(true); }
    return bs;
  }
  edPara(st) { const bs = this.selBlocks(); if (!bs.length) return; bs.forEach(b => Object.assign(b.style, st)); this.syncZones(); }
  edGrow(d) {
    const cur = parseFloat((this.state.fmt || {}).size) || (this.state.tplDraft || {}).fontSize || 12;
    const nx = d > 0 ? (SIZES.find(x => x > cur) || cur) : (SIZES.slice().reverse().find(x => x < cur) || cur);
    if (nx !== cur) this.edFontSize(nx);
  }
  onSel() {
    const sel = window.getSelection(); if (!sel || !sel.rangeCount) return;
    const r = sel.getRangeAt(0), ze = this._ze || {};
    const z = Object.keys(ze).find(k => ze[k].contains(r.startContainer));
    if (!z) return;
    this._range = r.cloneRange(); this._zone = z;
    const chip = this.chipOf(r);
    if (chip !== this._chipOn) this.markChip(chip);
    const n = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentNode;
    const cell = n && n.closest ? n.closest("td,th") : null;
    const inT = !!(cell && ze[z].contains(cell));
    const tbox = n && n.closest ? n.closest("[data-tb]") : null;
    const inB = !inT && !!(tbox && ze[z].contains(tbox));
    // Tablo ya da metin kutusu seçiliyken çevresinde tutamaçlı çerçeve görünür.
    this._blk = inT ? cell.closest("table") : inB ? tbox : null;
    this._blkCell = inT ? cell : null;
    if (this._blk) this.blockHandles();
    const q = (c) => { try { return !!document.queryCommandState(c); } catch (e) { return false; } };
    const cs = n && n.nodeType === 1 ? getComputedStyle(n) : null;
    const fam = cs ? cs.fontFamily.split(",")[0].replace(/["']/g, "").trim().toLowerCase() : "";
    const fo = FONTS.find(f => f[1].toLowerCase() === fam || f[0].split(",")[0].replace(/["']/g, "").trim().toLowerCase() === fam);
    const pt = cs ? Math.round(parseFloat(cs.fontSize) * 0.75 * 2) / 2 : 0;
    const hb = n && n.closest ? n.closest("h1,h2,h3") : null;
    const tb = inT ? this.tblState(cell.closest("table")) : {};
    const al = cs ? (n.closest("p,h1,h2,h3,li,td,th,div") || n) : null, ta = al ? getComputedStyle(al).textAlign : "";
    const f = { b: q("bold"), i: q("italic"), u: q("underline"), s: q("strikeThrough"), sub: q("subscript"), sup: q("superscript"), ul: q("insertUnorderedList"), ol: q("insertOrderedList"),
      ta: ta === "start" ? "left" : ta === "end" ? "right" : ta, font: fo ? fo[0] : "", size: pt ? String(pt) : "", block: hb && ze[z].contains(hb) ? hb.tagName.toLowerCase() : "p",
      pa: (() => { const pb = n && n.closest ? n.closest("p,h1,h2,h3,li") : null; const mb = pb && ze[z].contains(pb) ? pb.style.marginBottom : ""; return mb ? Math.round(parseFloat(mb) * (/px$/.test(mb) ? 0.75 : 1) * 2) / 2 : null; })(),
      va: inT ? getComputedStyle(cell).verticalAlign : "", chip: !!chip, ...tb, ...(inB ? this.boxState(tbox) : {}) };
    if (chip) { const w = getComputedStyle(chip); f.b = parseInt(w.fontWeight, 10) >= 600; f.i = w.fontStyle === "italic"; f.u = /underline/.test(getComputedStyle(chip.parentNode).textDecorationLine || ""); }
    if (inT) { try { const t = cell.closest("table"), ws = this.tblGrid(t), c0 = this.cellCol(cell); f.colW = Math.round(ws.slice(c0, c0 + (cell.colSpan || 1)).reduce((a, b) => a + b, 0)); f.rowH = this.rowMM(cell.parentNode); } catch (e) {} }
    const js = JSON.stringify(f), patch = {};
    if (inT !== !!this.state.edInTable) patch.edInTable = inT;
    if (inB !== !!this.state.edInBox) patch.edInBox = inB;
    if (js !== this._fmtJ) { this._fmtJ = js; patch.fmt = f; }
    if (Object.keys(patch).length) this.setState(patch);
  }
  restoreSel() {
    const ze = this._ze || {};
    const z = this._zone && ze[this._zone] ? this._zone : "body";
    const el = ze[z]; if (!el) return null;
    el.focus();
    try { document.execCommand("defaultParagraphSeparator", false, "p"); } catch (e) {}
    const sel = window.getSelection();
    if (this._range && el.contains(this._range.startContainer)) { sel.removeAllRanges(); sel.addRange(this._range); }
    else { const r = document.createRange(); r.selectNodeContents(el); r.collapse(false); sel.removeAllRanges(); sel.addRange(r); this._range = r.cloneRange(); }
    this._zone = z;
    return el;
  }
  edExec(cmd, val) {
    if (cmd === "undo" || cmd === "redo") return this.histGo(cmd === "undo" ? -1 : 1);
    const chipOps = {
      foreColor: (s) => { s.color = val; },
      fontName: (s) => { s.fontFamily = val; },
      bold: (s, c) => { s.fontWeight = parseInt(c.fontWeight, 10) >= 600 ? "400" : "700"; },
      italic: (s, c) => { s.fontStyle = c.fontStyle === "italic" ? "normal" : "italic"; },
      underline: (s, c) => { s.textDecoration = /underline/.test(c.textDecorationLine) ? "" : "underline"; },
      removeFormat: (s) => { s.cssText = ""; },
    };
    if (chipOps[cmd] && this.chipFormat(chipOps[cmd])) return;
    const el = this.restoreSel(); if (!el) return;
    const chips = chipOps[cmd] ? this.chipsIn(el, this._range) : [];
    const q = (c) => { try { return !!document.queryCommandState(c); } catch (e) { return false; } };
    // Aç/kapa komutlarında hedef durum seçimin şimdiki durumunun tersidir; çipler de ona uyar.
    const target = { bold: !q("bold"), italic: !q("italic"), underline: !q("underline") }[cmd];
    try { document.execCommand("styleWithCSS", false, ["foreColor", "hiliteColor", "fontName"].indexOf(cmd) > -1); } catch (e) {}
    document.execCommand(cmd, false, val);
    const set = {
      foreColor: (s) => { s.color = val; }, fontName: (s) => { s.fontFamily = val; },
      bold: (s) => { s.fontWeight = target ? "700" : "400"; }, italic: (s) => { s.fontStyle = target ? "italic" : "normal"; },
      underline: (s) => { s.textDecoration = target ? "underline" : ""; }, removeFormat: (s) => { s.cssText = ""; },
    }[cmd];
    if (set) chips.forEach(ch => { if (ch.isConnected) this.wrapChip(ch, el, set); });
    this.relabel(el);
    this.syncZones(); this.onSel();
  }
  edFontSize(pt) {
    if (this.chipFormat((s) => { s.fontSize = pt + "pt"; })) return;
    const el = this.restoreSel(); if (!el) return;
    const chips = this.chipsIn(el, this._range);
    const sel = window.getSelection();
    if (sel.isCollapsed) {
      const sp = document.createElement("span"); sp.style.fontSize = pt + "pt"; sp.textContent = "\u200B";
      sel.getRangeAt(0).insertNode(sp);
      const nr = document.createRange(); nr.setStart(sp.firstChild, 1); nr.collapse(true); sel.removeAllRanges(); sel.addRange(nr); this._range = nr.cloneRange();
      this.syncZones(); this.onSel(); return;
    }
    try { document.execCommand("styleWithCSS", false, false); } catch (e) {}
    document.execCommand("fontSize", false, "7");
    const made = [];
    el.querySelectorAll('font[size="7"]').forEach(f => {
      let sp = document.createElement("span"); sp.style.fontSize = pt + "pt";
      while (f.firstChild) sp.appendChild(f.firstChild);
      f.replaceWith(sp);
      sp.querySelectorAll("[style]").forEach(x => { if (x.style.fontSize && !x.hasAttribute("data-v")) x.style.fontSize = ""; });
      // Aynı metne art arda boyut verilince iç içe <span> birikmesin: tek çocuklu boyut sarmalayıcısı birleşir.
      const p = sp.parentNode;
      if (p && p !== el && p.tagName === "SPAN" && !p.hasAttribute("data-v") && p.childNodes.length === 1 && p.style.length === 1 && p.style.fontSize) { p.style.fontSize = pt + "pt"; while (sp.firstChild) p.appendChild(sp.firstChild); sp.remove(); sp = p; }
      made.push(sp);
    });
    chips.forEach(ch => { if (ch.isConnected && Math.abs(parseFloat(getComputedStyle(ch).fontSize) - pt * 4 / 3) > 0.2) this.wrapChip(ch, el, (s) => { s.fontSize = pt + "pt"; }); });
    this.relabel(el);
    // Seçimin bağlı olduğu <font> düğümleri silindi; seçim yeni boyut sarmalayıcılarının içeriğine geri konur.
    // Böylece büyüt/küçült art arda basılabilir ve metin seçili kalır.
    const live = made.filter(x => x.isConnected);
    if (live.length) {
      const nr = document.createRange();
      nr.setStart(live[0], 0); nr.setEnd(live[live.length - 1], live[live.length - 1].childNodes.length);
      sel.removeAllRanges(); sel.addRange(nr); this._range = nr.cloneRange();
    }
    this.syncZones(); this.onSel();
  }
  edInsert(html, block) {
    const el = this.restoreSel(); if (!el) return;
    const t = document.createElement("template"); t.innerHTML = cleanHtml(html);
    const frag = t.content, last = frag.lastChild;
    const sel = window.getSelection(), r = sel.getRangeAt(0);
    if (block) {
      let n = r.startContainer;
      if (n === el) n = el.childNodes[Math.max(0, r.startOffset - 1)] || null;
      else while (n && n.parentNode !== el) n = n.parentNode;
      if (n) el.insertBefore(frag, n.nextSibling); else el.appendChild(frag);
    } else { r.deleteContents(); r.insertNode(frag); }
    if (last) {
      const nr = document.createRange();
      if (block) {
        let nx = last.nextSibling;
        if (!nx || nx.nodeType !== 1) { nx = document.createElement("p"); nx.innerHTML = "<br>"; last.parentNode.insertBefore(nx, last.nextSibling); }
        nr.setStart(nx, 0);
      } else {
        if (!last.nextSibling) last.parentNode.appendChild(document.createTextNode("\u200B"));
        nr.setStartAfter(last.nextSibling && last.nextSibling.nodeType === 3 && last.nextSibling.nodeValue === "\u200B" ? last.nextSibling : last);
      }
      nr.collapse(true); sel.removeAllRanges(); sel.addRange(nr); this._range = nr.cloneRange();
    }
    this.syncZones();
  }
  insertVar(key) { this.edInsert(V(key), false); }
  /** Metin kutusu ekler ve imleci içindeki örnek metne koyar; yazmaya başlayınca metin değişir. */
  insertTextBox(html) {
    this.edInsert(html, true);
    const r = this._range; if (!r) return;
    let n = r.startContainer; n = n.nodeType === 1 ? n : n.parentNode;
    const box = n && n.previousElementSibling && n.previousElementSibling.hasAttribute("data-tb") ? n.previousElementSibling : null;
    const p = box && box.querySelector("p");
    if (!p) return;
    const nr = document.createRange(); nr.selectNodeContents(p);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(nr); this._range = nr.cloneRange();
    this.onSel();
  }
  edTable(op) {
    const el = this.restoreSel(); if (!el || !this._range) return;
    let n = this._range.startContainer; n = n.nodeType === 1 ? n : n.parentNode;
    const cell = n && n.closest ? n.closest("td,th") : null; if (!cell || !el.contains(cell)) return;
    const tr = cell.parentNode, table = cell.closest("table"), idx = Array.prototype.indexOf.call(tr.children, cell);
    const rows = Array.from(table.rows);
    const blank = (c) => { const x = c.cloneNode(false); x.innerHTML = "<br>"; return x; };
    const fx = !!table.querySelector(":scope > colgroup"), ws0 = fx ? this.tblGrid(table) : null, c0 = this.cellCol(cell);
    let gone = false;
    if (op === "row+") { const nr = tr.cloneNode(false); nr.removeAttribute("data-repeat"); nr.style.background = ""; Array.from(tr.children).forEach(c => nr.appendChild(blank(c))); tr.parentNode.insertBefore(nr, tr.nextSibling); }
    if (op === "rowA") { const nr = tr.cloneNode(false); nr.removeAttribute("data-repeat"); nr.style.background = ""; Array.from(tr.children).forEach(c => nr.appendChild(blank(c))); tr.parentNode.insertBefore(nr, tr); }
    if (op === "colL") rows.forEach(row => { const ref = row.children[Math.min(idx, row.children.length - 1)]; if (ref) row.insertBefore(blank(ref), ref); });
    if (op === "col+") rows.forEach(row => { const ref = row.children[Math.min(idx, row.children.length - 1)]; if (ref) row.insertBefore(blank(ref), ref.nextSibling); });
    if (op === "row-") { if (table.rows.length <= 1) { table.remove(); } else tr.remove(); gone = true; }
    if (op === "col-") { if (tr.children.length <= 1) table.remove(); else rows.forEach(row => { const c = row.children[idx]; if (c) c.remove(); }); gone = true; }
    if (op === "del") { table.remove(); gone = true; }
    if (fx && table.isConnected && (op === "col+" || op === "colL" || op === "col-")) {
      let ws = ws0.slice();
      if (op === "col-") ws.splice(c0, 1); else { const h2 = ws[c0] / 2; ws.splice(c0, 1, h2, h2); }
      const n = this.tblN(table); if (ws.length !== n) ws = Array(n).fill(100 / n);
      this.tblSetCols(table, ws);
    }
    if (gone) { this._range = null; this._blk = null; this.setState({ edInTable: false }); }
    this.syncZones();
  }
  edImgSet(st) {
    if (!this._img || !this._img.isConnected) return;
    // Yüzde boyut seçilince tutamaçla verilmiş sabit yükseklik kalksın, oran korunsun.
    if ("width" in st && !("height" in st)) st = { ...st, height: "" };
    Object.assign(this._img.style, st); this.syncZones();
  }
  /** Metin kutusunun biçim durumu (şerit düğmeleri için). */
  boxState(b) {
    const st = b.style, bw = parseFloat(st.borderTopWidth) || 0;
    const ml = st.marginLeft, mr = st.marginRight;
    const fl = b.hasAttribute("data-float");
    const cw = fl ? this.boxCw(b) : 0, bw0 = b.offsetWidth, l0 = parseFloat(getComputedStyle(b).marginLeft) || 0;
    const align = fl ? (Math.abs(l0) < 2 ? "left" : Math.abs(l0 - (cw - bw0)) < 2 ? "right" : Math.abs(l0 - (cw - bw0) / 2) < 2 ? "center" : "")
      : ml === "auto" && mr === "auto" ? "center" : ml === "auto" ? "right" : "left";
    const pct = fl ? Math.round(bw0 / Math.max(1, cw) * 100) : Math.round(parseFloat(st.width) || 100);
    return { boxBorder: st.borderTopStyle === "none" || !bw ? "none" : bw >= 2 ? "thick" : "thin", boxAlign: align, boxW: pct, boxFloat: fl };
  }
  /** Seçili metin kutusuna biçim uygular. */
  boxOp(op, v) {
    const b = this._blk && this._blk.hasAttribute && this._blk.hasAttribute("data-tb") && this._blk.isConnected ? this._blk : null; if (!b) return;
    const st = b.style;
    if (op === "border") { if (v === "none") st.border = "none"; else st.border = (v === "thick" ? "2.25pt" : "1px") + " solid " + (st.borderTopColor && st.borderTopStyle !== "none" ? st.borderTopColor : "#444444"); }
    if (op === "bcolor") { if (st.borderTopStyle === "none" || !parseFloat(st.borderTopWidth)) st.border = "1px solid " + v; else st.borderColor = v; }
    if (op === "shade") st.background = v === "none" ? "" : v;
    const fl = b.hasAttribute("data-float"), MM = 96 / 25.4;
    if (op === "float") { if (v && !fl) this.boxFloat(b); if (!v && fl) { b.removeAttribute("data-float"); st.margin = "6pt auto 6pt 0"; } }
    if (op === "align" && fl) { const cw = this.boxCw(b), w = b.offsetWidth; st.marginLeft = (Math.max(0, v === "left" ? 0 : v === "right" ? cw - w : (cw - w) / 2) / MM).toFixed(1) + "mm"; st.marginRight = "0"; }
    else if (op === "align") { st.marginLeft = v === "left" ? "0" : "auto"; st.marginRight = v === "right" ? "0" : "auto"; }
    if (op === "width") st.width = fl ? (this.boxCw(b) * parseFloat(v) / 100 / MM).toFixed(1) + "mm" : v;
    if (op === "del") { b.remove(); this._blk = null; this._range = null; this.setState({ edInBox: false }); }
    this.syncZones(); this.onSel();
  }
  /** Tablo ya da metin kutusu seçiliyken Word'deki gibi tutamaçlı çerçeve: sol üst tutamaç tamamını
   *  seçer; sağ alt köşe orantılı, sağ kenar yalnız genişlik, alt kenar yalnız yükseklik değiştirir.
   *  Tabloda bulunulan satırın altına ve sütunun sağına "+" ile ekleme yapılır. Sürüklerken ölçü
   *  gösterilir. Katman düzenlenebilir alanın dışında (body'de) durur, şablon HTML'ine girmez. */
  blockHandles() {
    if (this._bhLoop) return;
    const PRI = "var(--pri,#1E4FD8)";
    const box = document.createElement("div");
    box.setAttribute("data-blkbox", "1");
    box.style.cssText = "position:fixed;z-index:8;pointer-events:none;outline:1px dashed " + PRI + ";outline-offset:2px;display:none";
    const tip = document.createElement("div");
    tip.style.cssText = "position:absolute;left:50%;top:100%;transform:translate(-50%,10px);background:#111;color:#fff;font:700 11px/1 var(--sans,sans-serif);padding:4px 6px;border-radius:5px;white-space:nowrap;display:none";
    box.appendChild(tip);
    const mk = (css, title) => { const h = document.createElement("div"); h.title = title; h.style.cssText = "position:absolute;pointer-events:auto;touch-action:none;" + css; box.appendChild(h); return h; };
    const sq = "width:10px;height:10px;background:#fff;border:1.5px solid " + PRI + ";border-radius:2px;";
    const all = mk("left:-16px;top:-16px;width:14px;height:14px;background:" + PRI + ";border-radius:3px;cursor:move;display:flex;align-items:center;justify-content:center;color:#fff;font:700 11px/1 sans-serif", tx("Taşımak için sürükleyin, tamamını seçmek için tıklayın"));
    all.textContent = "✥";
    const se = mk(sq + "right:-7px;bottom:-7px;cursor:nwse-resize", tx("Boyutlandır"));
    const e = mk(sq + "right:-7px;top:50%;margin-top:-5px;cursor:ew-resize", tx("Genişlik"));
    const s = mk(sq + "left:50%;bottom:-7px;margin-left:-5px;cursor:ns-resize", tx("Yükseklik"));
    const plus = "width:16px;height:16px;border-radius:50%;background:" + PRI + ";color:#fff;font:800 13px/16px sans-serif;text-align:center;cursor:pointer;box-shadow:0 1px 3px rgba(0,0,0,.25);";
    const addRow = mk(plus + "left:-24px", tx("Altına satır ekle")); addRow.textContent = "+";
    const addCol = mk(plus + "top:-24px", tx("Sağına sütun ekle")); addCol.textContent = "+";
    const keep = (ev) => { ev.preventDefault(); ev.stopPropagation(); };
    all.addEventListener("pointerdown", (ev) => this.blockMove(ev, tip));
    addRow.addEventListener("pointerdown", (ev) => { keep(ev); this.edTable("row+"); this.onSel(); });
    addCol.addEventListener("pointerdown", (ev) => { keep(ev); this.edTable("col+"); this.onSel(); });
    se.addEventListener("pointerdown", (ev) => this.blockDrag(ev, "se", tip));
    e.addEventListener("pointerdown", (ev) => this.blockDrag(ev, "e", tip));
    s.addEventListener("pointerdown", (ev) => this.blockDrag(ev, "s", tip));
    document.body.appendChild(box);
    const tick = () => {
      const b = this._blk;
      const live = b && b.isConnected && this.state.tplDraft && this.state.tplMode !== "preview";
      if (!live) { box.remove(); this._bhLoop = null; return; }
      const r = b.getBoundingClientRect(), isT = b.tagName === "TABLE";
      Object.assign(box.style, { display: "block", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      const cell = isT && this._blkCell && this._blkCell.isConnected ? this._blkCell : null;
      addRow.style.display = addCol.style.display = cell ? "block" : "none";
      if (cell) {
        const cr = cell.getBoundingClientRect(), rr = cell.parentNode.getBoundingClientRect();
        addRow.style.top = (rr.bottom - r.top - 8) + "px";
        addCol.style.left = (cr.right - r.left - 8) + "px";
      }
      this._bhLoop = requestAnimationFrame(tick);
    };
    this._bhLoop = requestAnimationFrame(tick);
  }
  /** Kutunun bulunduğu alanın içerik genişliği (px, ölçeksiz). */
  boxCw(b) {
    const p = b.parentNode, ps = getComputedStyle(p);
    return Math.max(1, p.clientWidth - (parseFloat(ps.paddingLeft) || 0) - (parseFloat(ps.paddingRight) || 0));
  }
  /** Metin kutusunu "metnin önünde" yerleşime alır: akıştan çıkar (yer kaplamaz), konumu bulunduğu
   *  yerden (çapa) sol/üst boşlukla verilir. Genişlik mm'ye çevrilir ki sayfa ölçüsünden bağımsız kalsın.
   *  Konum stilini kullanıcı HTML'i taşımaz; data-float işaretine uygulama CSS'i bağlanır. */
  boxFloat(b) {
    const MM = 96 / 25.4, sc = (b.getBoundingClientRect().width / (b.offsetWidth || 1)) || 1;
    const r0 = b.getBoundingClientRect(), w = b.offsetWidth;
    b.setAttribute("data-float", "1");
    b.style.width = (w / MM).toFixed(1) + "mm"; b.style.margin = "0";
    const r1 = b.getBoundingClientRect();
    b.style.marginLeft = (Math.max(0, (r0.left - r1.left) / sc) / MM).toFixed(1) + "mm";
    b.style.marginTop = ((r0.top - r1.top) / sc / MM).toFixed(1) + "mm";
  }
  /** Sol üst tutamaç: tıklanınca tamamını seçer, sürüklenince taşır. Metin kutusu serbestçe (metnin
   *  önünde) hareket eder; bırakılınca çapası en yakın paragrafa geçer ki sayfalamada yanında kalsın.
   *  Tablo metin akışında kalır: bırakıldığı yerdeki paragrafların arasına taşınır. */
  blockMove(ev, tip) {
    const b = this._blk; if (!b || !b.isConnected) return;
    ev.preventDefault(); ev.stopPropagation();
    const target = ev.currentTarget; try { target.setPointerCapture(ev.pointerId); } catch (er) {}
    const MM = 96 / 25.4, isT = b.tagName === "TABLE", x0 = ev.clientX, y0 = ev.clientY;
    const zone = b.closest("[data-doc-edit]"), top = zone && b.parentNode === zone;
    const sc = (b.getBoundingClientRect().width / (b.offsetWidth || 1)) || 1;
    let moved = false, r0 = null, line = null, drop = null;
    const blocks = () => Array.from(zone.children).filter(c => c !== b && !c.hasAttribute("data-float"));
    const start = () => {
      moved = true;
      if (!isT) { if (!b.hasAttribute("data-float")) this.boxFloat(b); r0 = b.getBoundingClientRect(); }
      else if (top) {
        line = document.createElement("div");
        line.style.cssText = "position:fixed;z-index:9;height:0;border-top:2px solid var(--pri,#1E4FD8);pointer-events:none;display:none";
        document.body.appendChild(line);
        b.style.opacity = "0.55";
      }
      tip.style.display = "block";
    };
    const move = (e2) => {
      const dx = e2.clientX - x0, dy = e2.clientY - y0;
      if (!moved) { if (Math.abs(dx) + Math.abs(dy) < 4) return; start(); }
      if (!isT) {
        const cw = this.boxCw(b), w = b.offsetWidth;
        const ml = Math.max(0, Math.min(cw - w, (parseFloat(b.style.marginLeft) || 0) * MM + (r0.left + dx - b.getBoundingClientRect().left) / sc));
        const mt = (parseFloat(b.style.marginTop) || 0) * MM + (r0.top + dy - b.getBoundingClientRect().top) / sc;
        b.style.marginLeft = (ml / MM).toFixed(1) + "mm"; b.style.marginTop = (mt / MM).toFixed(1) + "mm";
        tip.textContent = tx("Taşı") + " · " + Math.round(ml / MM) + " × " + Math.round(mt / MM) + " mm";
      } else if (top) {
        const zr = zone.getBoundingClientRect(), list = blocks();
        drop = null;
        let y = zr.top;
        for (const c of list) { const cr = c.getBoundingClientRect(); if (e2.clientY < cr.top + cr.height / 2) { drop = c; y = cr.top; break; } y = cr.bottom; }
        Object.assign(line.style, { display: "block", left: zr.left + "px", width: zr.width + "px", top: (y - 1) + "px" });
        tip.textContent = tx("Taşı");
      }
    };
    const up = () => {
      target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up);
      tip.style.display = "none";
      if (!moved) { this.selectBlock(); return; }
      if (!isT && top) {
        // Çapayı kutunun üst kenarına en yakın bloğa taşı; görünen konum değişmesin.
        const want = b.getBoundingClientRect(), list = blocks();
        const anchor = list.find(c => c.getBoundingClientRect().bottom > want.top) || null;
        if (anchor !== b.nextElementSibling) {
          zone.insertBefore(b, anchor);
          const now = b.getBoundingClientRect();
          b.style.marginTop = (((parseFloat(b.style.marginTop) || 0) * MM + (want.top - now.top) / sc) / MM).toFixed(1) + "mm";
        }
      }
      if (isT && top) {
        line.remove(); b.style.opacity = "";
        if (drop !== b.nextElementSibling) zone.insertBefore(b, drop);
        // Tablo en sona gelirse ardından yazılabilecek bir paragraf kalsın.
        if (!b.nextElementSibling) { const p = document.createElement("p"); p.innerHTML = "<br>"; zone.appendChild(p); }
      }
      // Bırakılan öğe seçili kalsın (şerit ve tutamaçlar kaybolmasın): imleç içine konur.
      const cell = isT ? b.querySelector("td,th") : b;
      if (cell) { const r = document.createRange(); r.selectNodeContents(cell); r.collapse(false); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); this._range = r.cloneRange(); }
      this.syncZones(); this.onSel();
    };
    target.addEventListener("pointermove", move); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
  }
  /** Tablonun tüm hücrelerini (ya da metin kutusunun içeriğini) seçer; biçim komutları tamamına uygulanır. */
  selectBlock() {
    const b = this._blk; if (!b || !b.isConnected) return;
    const r = document.createRange();
    if (b.tagName === "TABLE") {
      const cells = Array.from(b.querySelectorAll("td,th")).filter(c => c.closest("table") === b);
      if (!cells.length) return;
      r.setStart(cells[0], 0); r.setEnd(cells[cells.length - 1], cells[cells.length - 1].childNodes.length);
    } else r.selectNodeContents(b);
    const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); this._range = r.cloneRange();
    this.onSel();
  }
  /** Tutamaçla boyutlandırma. Genişlik, kapsayan alanın yüzdesi olarak yazılır (sayfa boyutu
   *  değişince orantı korunur); yükseklik tabloda satır yüksekliklerine (mm), metin kutusunda
   *  en az yüksekliğe (mm) dağıtılır. */
  blockDrag(ev, k, tip) {
    const b = this._blk; if (!b) return;
    ev.preventDefault(); ev.stopPropagation();
    const target = ev.currentTarget; try { target.setPointerCapture(ev.pointerId); } catch (er) {}
    const isT = b.tagName === "TABLE", MM = 96 / 25.4;
    const sc = (b.getBoundingClientRect().width / (b.offsetWidth || 1)) || 1;
    const p = b.parentNode, ps = getComputedStyle(p);
    const pw = Math.max(1, p.clientWidth - (parseFloat(ps.paddingLeft) || 0) - (parseFloat(ps.paddingRight) || 0));
    const w0 = b.offsetWidth, h0 = b.offsetHeight, x0 = ev.clientX, y0 = ev.clientY;
    const rows = isT ? Array.from(b.rows).map(tr => ({ tr, mm: this.rowMM(tr, true) })) : [];
    const ws = isT ? this.tblGrid(b) : null;
    if (isT && !b.querySelector(":scope > colgroup")) this.tblSetCols(b, ws);
    tip.style.display = "block";
    const move = (e2) => {
      const dx = (e2.clientX - x0) / sc, dy = (e2.clientY - y0) / sc;
      const wantW = k === "s" ? null : Math.max(isT ? 24 * ws.length : 40, Math.min(pw, w0 + dx));
      const f = k === "e" ? 1 : Math.max(0.2, (h0 + (k === "se" && wantW !== null ? (wantW - w0) * h0 / w0 : dy)) / h0);
      if (wantW !== null) b.style.width = b.hasAttribute("data-float") ? (wantW / MM).toFixed(1) + "mm" : (wantW / pw * 100).toFixed(1) + "%";
      if (k !== "e") {
        if (isT) rows.forEach(r => { const mm = (r.mm || 6) * f; r.tr.style.height = Math.max(4, Math.round(mm * 2) / 2) + "mm"; });
        else b.style.minHeight = Math.max(6, Math.round(h0 * f / MM)) + "mm";
      }
      const pct = Math.round(b.offsetWidth / pw * 100), hmm = Math.round(b.offsetHeight / MM);
      tip.textContent = tx("Genişlik") + " %" + pct + " · " + tx("Yükseklik") + " " + hmm + " mm";
    };
    const up = () => {
      target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up);
      tip.style.display = "none";
      this.syncZones(); this.onSel();
    };
    target.addEventListener("pointermove", move); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
  }
  /** Seçili görselin (logo dahil) çevresine Word'deki gibi 8 tutamaçlı çerçeve çizer.
   *  Köşeler oranı koruyarak, kenarlar tek yönde boyutlandırır; sürüklerken boyut gösterilir.
   *  Çerçeve düzenlenebilir alanın dışında (body'de) durur, şablon HTML'ine girmez. */
  imgHandles() {
    if (this._ihLoop) return;
    const box = document.createElement("div");
    box.setAttribute("data-imgbox", "1");
    box.style.cssText = "position:fixed;z-index:8;pointer-events:none;outline:1.5px solid var(--pri,#1E4FD8);display:none";
    const tip = document.createElement("div");
    tip.style.cssText = "position:absolute;left:50%;top:100%;transform:translate(-50%,6px);background:#111;color:#fff;font:700 11px/1 var(--sans,sans-serif);padding:4px 6px;border-radius:5px;white-space:nowrap;display:none";
    box.appendChild(tip);
    const H = { nw: [0, 0], n: [50, 0], ne: [100, 0], e: [100, 50], se: [100, 100], s: [50, 100], sw: [0, 100], w: [0, 50] };
    const CUR = { nw: "nwse", se: "nwse", ne: "nesw", sw: "nesw", n: "ns", s: "ns", e: "ew", w: "ew" };
    Object.keys(H).forEach((k) => {
      const h = document.createElement("div");
      h.style.cssText = "position:absolute;width:10px;height:10px;margin:-5px 0 0 -5px;background:#fff;border:1.5px solid var(--pri,#1E4FD8);border-radius:2px;pointer-events:auto;touch-action:none;cursor:" + CUR[k] + "-resize;left:" + H[k][0] + "%;top:" + H[k][1] + "%";
      h.addEventListener("pointerdown", (e) => this.imgDrag(e, k, tip));
      box.appendChild(h);
    });
    document.body.appendChild(box);
    const tick = () => {
      const img = this._img;
      const live = img && img.isConnected && this.state.tplDraft && this.state.tplMode !== "preview";
      if (!live) { box.remove(); this._ihLoop = null; return; }
      const r = img.getBoundingClientRect();
      Object.assign(box.style, { display: "block", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      this._ihLoop = requestAnimationFrame(tick);
    };
    this._ihLoop = requestAnimationFrame(tick);
  }
  imgDrag(e, k, tip) {
    const img = this._img; if (!img) return;
    e.preventDefault(); e.stopPropagation();
    const target = e.currentTarget; try { target.setPointerCapture(e.pointerId); } catch (er) {}
    const r0 = img.getBoundingClientRect(), w0 = img.offsetWidth || 1, h0 = img.offsetHeight || 1;
    const z = r0.width / w0 || 1, x0 = e.clientX, y0 = e.clientY, ratio = h0 / w0;
    const block = img.closest("p,div,td,th,li,h1,h2,h3") || img.parentElement;
    const maxW = Math.max(16, (block ? block.clientWidth : w0 * 4) || w0 * 4);
    const fx = k.includes("e") ? 1 : k.includes("w") ? -1 : 0, fy = k.includes("s") ? 1 : k.includes("n") ? -1 : 0;
    const corner = fx !== 0 && fy !== 0;
    const clampW = (w) => Math.round(Math.max(16, Math.min(maxW, w)));
    tip.style.display = "block";
    const move = (ev) => {
      const dx = (ev.clientX - x0) / z * fx, dy = (ev.clientY - y0) / z * fy;
      let w = w0, h = h0;
      if (corner) { w = clampW(w0 + Math.max(dx, dy / ratio)); h = Math.round(w * ratio); }
      else if (fx) w = clampW(w0 + dx);
      else h = Math.round(Math.max(16, h0 + dy));
      img.style.maxWidth = "100%"; img.style.width = w + "px"; img.style.height = (corner || fy) ? h + "px" : h0 + "px";
      tip.textContent = Math.round(img.offsetWidth) + " × " + Math.round(img.offsetHeight) + " px";
    };
    const up = () => {
      target.removeEventListener("pointermove", move); target.removeEventListener("pointerup", up); target.removeEventListener("pointercancel", up);
      tip.style.display = "none";
      this.syncZones();
    };
    target.addEventListener("pointermove", move); target.addEventListener("pointerup", up); target.addEventListener("pointercancel", up);
  }
}
