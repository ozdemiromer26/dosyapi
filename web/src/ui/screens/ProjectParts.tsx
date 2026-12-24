// Proje formlarında ortak parçalar: il/ilçe seçimi, bloklar (YİBF ve yapı denetim), proje özellikleri,
// arsa sahibi penceresi. Hem yeni proje penceresi hem proje detayı bunları kullanır.
import React from "react";
import { css } from "../css";
import { tx } from "../../i18n";
import { IL_ILCE, ILLER } from "../../domain/locations";
import { DETAIL_GROUPS, newBlock, phoneInput, detailText } from "../../domain/project";

const FIELD = "width:100%;min-width:0;height:40px;border:1px solid var(--line);background:var(--soft);border-radius:9px;padding:0 11px;font-size:14px;font-weight:600;color:var(--ink)";
const SELECT = FIELD + ";padding:0 8px;cursor:pointer";
const LABEL = "display:block;font-size:11px;font-weight:700;color:var(--muted);letter-spacing:.5px;margin-bottom:4px";
const GROUP = "font-size:11px;font-weight:800;letter-spacing:.08em;color:var(--muted);text-transform:uppercase";
const ADD = "height:38px;border:1px dashed var(--pri,#2a3180);background:var(--tint);border-radius:9px;color:var(--brandink);font-size:13px;font-weight:700;cursor:pointer";
const ADD_OPTION = "__add__";

const fieldEvent = (name: string, value: string) => ({ target: { name, value, type: "text" } });
const autoMunicipality = (district: string) => (district ? district + " " + tx("Belediyesi") : "");

/** İl ve ilçe listeden seçilir; belediye ilçeye göre önerilir ve değiştirilebilir. Listede olmayan
 *  eski değer (elle yazılmış) seçenek olarak korunur. Değerler `onField` ile forma yazılır. */
export function LocationFields({ names, values, onField, layout = "row" }: {
  names: { il: string; ilce: string; belediye: string };
  values: { province: string; district: string; municipality: string };
  onField: (e: any) => void; layout?: "row" | "grid";
}) {
  const [il, setIl] = React.useState(values.province || "");
  const [ilce, setIlce] = React.useState(values.district || "");
  const [bel, setBel] = React.useState(values.municipality || "");
  const districts = IL_ILCE[il] || [];
  const ilOpts = il && !IL_ILCE[il] ? [il, ...ILLER] : ILLER;
  const ilceOpts = ilce && districts.indexOf(ilce) < 0 ? [ilce, ...districts] : districts;
  const pickIl = (e: any) => {
    const v = e.target.value; setIl(v); onField(fieldEvent(names.il, v));
    if (ilce && (IL_ILCE[v] || []).indexOf(ilce) < 0) {
      setIlce(""); onField(fieldEvent(names.ilce, ""));
      if (bel === autoMunicipality(ilce)) { setBel(""); onField(fieldEvent(names.belediye, "")); }
    }
  };
  const pickIlce = (e: any) => {
    const v = e.target.value, auto = !bel || bel === autoMunicipality(ilce);
    setIlce(v); onField(fieldEvent(names.ilce, v));
    if (auto) { const b = autoMunicipality(v); setBel(b); onField(fieldEvent(names.belediye, b)); }
  };
  const box = layout === "grid" ? "display:grid;gap:12px 14px;grid-template-columns:repeat(auto-fit,minmax(150px,1fr))" : "display:flex;gap:10px;flex-wrap:wrap";
  const cell = layout === "grid" ? "min-width:0" : "flex:1;min-width:130px";
  return (
    <div style={css(box)}>
      <div style={css(cell)}>
        {layout === "grid" ? <label htmlFor={names.il} style={css(LABEL)}>{tx("İl")}</label> : null}
        <select id={names.il} aria-label={tx("İl")} value={il} onChange={pickIl} style={css(SELECT)}>
          <option value="">{tx("İl seçin")}</option>
          {ilOpts.map(x => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
      <div style={css(cell)}>
        {layout === "grid" ? <label htmlFor={names.ilce} style={css(LABEL)}>{tx("İlçe")}</label> : null}
        <select id={names.ilce} aria-label={tx("İlçe")} value={ilce} onChange={pickIlce} disabled={!il} style={css(SELECT + (il ? "" : ";opacity:.6;cursor:default"))}>
          <option value="">{il ? tx("İlçe seçin") : tx("Önce il seçin")}</option>
          {ilceOpts.map(x => <option key={x} value={x}>{x}</option>)}
        </select>
      </div>
      <div style={css(layout === "grid" ? cell : "flex:2;min-width:170px")}>
        {layout === "grid" ? <label htmlFor={names.belediye} style={css(LABEL)}>{tx("Belediye")}</label> : null}
        <input id={names.belediye} aria-label={tx("Belediye")} value={bel} placeholder={tx("Belediye")}
          onChange={(e) => { setBel(e.target.value); onField(fieldEvent(names.belediye, e.target.value)); }} style={css(FIELD)} />
      </div>
    </div>
  );
}

/** Bloklar: her satırda blok adı, YİBF no ve yapı denetim firması. Hepsi isteğe bağlı; YİBF ve
 *  firma çoğu zaman sonraki aşamada girilir. */
export function BlocksEditor({ blocks, onChange, inspections, canAddInspection, onAddInspection }: {
  blocks: any[]; onChange: (list: any[]) => void; inspections: { id: string; name: string }[];
  canAddInspection?: boolean; onAddInspection?: (blockId: string) => void;
}) {
  const set = (id: string, patch: any) => onChange(blocks.map(b => (b.id === id ? { ...b, ...patch } : b)));
  const many = blocks.length > 1;
  return (
    <div style={css("display:flex;flex-direction:column;gap:8px")}>
      {blocks.map((b, n) => (
        <div key={b.id} style={css("display:grid;gap:8px;grid-template-columns:minmax(90px,1fr) minmax(100px,1.1fr) minmax(150px,1.6fr) auto;align-items:center")}>
          <input aria-label={tx("Blok adı")} value={b.name} placeholder={many ? tx("ör.") + " " + String.fromCharCode(65 + (n % 26)) + " " + tx("Blok") : tx("Blok adı (tek yapıda boş)")}
            onChange={(e) => set(b.id, { name: e.target.value })} style={css(FIELD + ";font-size:13px")} />
          <input aria-label={tx("YİBF no")} value={b.yibf} placeholder={tx("YİBF no (sonra)")} inputMode="numeric"
            onChange={(e) => set(b.id, { yibf: e.target.value })} style={css(FIELD + ";font-size:13px")} />
          <select aria-label={tx("Yapı denetim firması")} value={b.inspectionId || ""} style={css(SELECT + ";font-size:13px")}
            onChange={(e) => { if (e.target.value === ADD_OPTION) { if (onAddInspection) onAddInspection(b.id); } else set(b.id, { inspectionId: e.target.value }); }}>
            <option value="">{tx("Yapı denetim (sonra)")}</option>
            {inspections.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            {canAddInspection ? <><option disabled value="">──────────</option><option value={ADD_OPTION}>{tx("+ Yapı denetim firması ekle")}</option></> : null}
          </select>
          <button aria-label={tx("Bloğu kaldır")} title={tx("Bloğu kaldır")} disabled={!many} onClick={() => onChange(blocks.filter(x => x.id !== b.id))}
            style={css("width:34px;height:34px;border:1px solid var(--line);background:var(--card);border-radius:8px;color:var(--muted);font-size:13px;font-weight:800;cursor:pointer" + (many ? "" : ";visibility:hidden"))}>✕</button>
        </div>
      ))}
      <button onClick={() => onChange([...blocks, newBlock()])} style={css(ADD)}>{tx("+ Blok ekle")}</button>
      <div style={css("font-size:12px;color:var(--muted);line-height:1.5")}>{tx("Küme yapılarda her blok için ayrı YİBF ve yapı denetim firması girin. YİBF ve firma sonradan da eklenebilir.")}</div>
    </div>
  );
}

/** Proje özellikleri: gruplu, hepsi isteğe bağlı. */
export function DetailsEditor({ details, onChange }: { details: any; onChange: (d: any) => void }) {
  const d = details || {};
  const set = (k: string, value: string) => onChange({ ...d, [k]: value });
  return (
    <div style={css("display:flex;flex-direction:column;gap:14px")}>
      {DETAIL_GROUPS.map(g => (
        <fieldset key={g.title} style={css("border:none;margin:0;padding:0;min-width:0;display:flex;flex-direction:column;gap:9px")}>
          <legend style={css(GROUP + ";padding:0;margin-bottom:8px")}>{tx(g.title)}</legend>
          <div style={css("display:grid;gap:10px 12px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr))")}>
            {g.fields.map(([k, label, kind, opts]) => {
              const id = "pd-" + k, v = d[k] || "";
              let control;
              if (kind === "select") control = (
                <select id={id} value={v} onChange={(e) => set(k, e.target.value)} style={css(SELECT)}>
                  <option value="">—</option>
                  {(opts || []).map(o => <option key={o[0]} value={o[0]}>{tx(o[1])}</option>)}
                </select>
              );
              else if (kind === "seg") control = (
                <div role="radiogroup" aria-labelledby={id + "-l"} style={css("display:flex;gap:6px")}>
                  {(opts || []).map(o => (
                    <button key={o[0]} role="radio" aria-checked={v === o[0]} onClick={() => set(k, v === o[0] ? "" : o[0])}
                      style={css("flex:1;height:40px;border-radius:9px;font-size:13px;font-weight:700;cursor:pointer;" + (v === o[0] ? "border:1px solid var(--pri,#2a3180);background:var(--tint);color:var(--brandink)" : "border:1px solid var(--line);background:var(--soft);color:var(--ink)"))}>{tx(o[1])}</button>
                  ))}
                </div>
              );
              else if (kind === "text") control = (
                <textarea id={id} value={v} rows={2} onChange={(e) => set(k, e.target.value)} placeholder={tx("ör. Konut alanı, TAKS 0,30 / KAKS 1,50, 4 kat")}
                  style={css("width:100%;border:1px solid var(--line);background:var(--soft);border-radius:9px;padding:9px 11px;font-size:13px;font-weight:500;resize:vertical;line-height:1.5;color:var(--ink)")} />
              );
              else control = (
                <div style={css("position:relative")}>
                  <input id={id} value={v} inputMode={kind === "int" ? "numeric" : "decimal"} onChange={(e) => set(k, e.target.value)}
                    style={css(FIELD + (kind === "area" ? ";padding-right:38px" : ""))} />
                  {kind === "area" ? <span aria-hidden="true" style={css("position:absolute;right:11px;top:11px;font-size:13px;font-weight:700;color:var(--muted)")}>m²</span> : null}
                </div>
              );
              return (
                <div key={k} style={css("min-width:0" + (kind === "text" ? ";grid-column:1 / -1" : ""))}>
                  <label id={id + "-l"} htmlFor={id} style={css(LABEL)}>{tx(label)}</label>
                  {control}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/** Proje özellikleri kartta: girilenler gruplu gösterilir. */
export function DetailsView({ details }: { details: any }) {
  const t: any = detailText(details);
  const groups = DETAIL_GROUPS.map(g => ({ title: g.title, rows: g.fields.map(f => ({ key: f[0], label: f[1], value: t[f[0]] })).filter(r => r.value) })).filter(g => g.rows.length);
  if (!groups.length) return <p style={css("margin:0;font-size:13px;color:var(--muted);font-weight:500")}>{tx("Henüz özellik girilmedi.")}</p>;
  return (
    <div style={css("display:grid;gap:14px 24px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))")}>
      {groups.map(g => (
        <div key={g.title} style={css("min-width:0")}>
          <div style={css(GROUP + ";margin-bottom:6px")}>{tx(g.title)}</div>
          <dl style={css("margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:5px 12px")}>
            {g.rows.map(r => (
              <React.Fragment key={r.key}>
                <dt style={css("font-size:12px;font-weight:600;color:var(--muted)")}>{tx(r.label)}</dt>
                <dd style={css("margin:0;font-size:13px;font-weight:700;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere")}>{r.value}</dd>
              </React.Fragment>
            ))}
          </dl>
        </div>
      ))}
    </div>
  );
}

const OW = "min-width:0;height:40px;border:1px solid var(--line);background:var(--soft);border-radius:9px;padding:0 11px;font-size:14px;font-weight:600;color:var(--ink)";

/** Kaydedilmemiş form kapatılırken sorulur. Esc ya da "Düzenlemeye dön" formu olduğu gibi bırakır. */
export function LeaveAsk({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  const stay = React.useRef<HTMLButtonElement>(null), leave = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    if (stay.current) stay.current.focus();
    return () => { if (back && back.isConnected) back.focus(); };
  }, []);
  return (
    <div style={css("position:fixed;inset:0;z-index:64;background:rgba(10,14,30,.45);display:flex;align-items:center;justify-content:center;padding:16px")}>
      <div role="alertdialog" aria-modal="true" aria-labelledby="leaveT" aria-describedby="leaveD"
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Escape") onStay();
          if (e.key === "Tab") { e.preventDefault(); const next = document.activeElement === stay.current ? leave.current : stay.current; if (next) next.focus(); }
        }}
        style={css("width:100%;max-width:400px;background:var(--card);border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:12px;padding:18px")}>
        <div id="leaveT" style={css("font-size:15px;font-weight:800")}>{tx("Kaydedilmemiş değişiklikler")}</div>
        <div id="leaveD" style={css("font-size:13px;color:var(--muted);font-weight:600;line-height:1.55")}>{tx("Pencereyi kapatırsanız yazdıklarınız silinir.")}</div>
        <div style={css("display:flex;gap:8px;flex-wrap:wrap")}>
          <button ref={leave} onClick={onLeave} style={css("flex:1;min-width:140px;height:42px;border:1px solid var(--errline);background:var(--err);color:var(--errtext);border-radius:9px;font-size:13px;font-weight:700;cursor:pointer")}>{tx("Kaydetmeden kapat")}</button>
          <button ref={stay} onClick={onStay} style={css("flex:1;min-width:140px;height:42px;border:none;background:var(--pri,#2a3180);color:#fff;border-radius:9px;font-size:13px;font-weight:700;cursor:pointer")}>{tx("Düzenlemeye dön")}</button>
        </div>
      </div>
    </div>
  );
}

/** Arsa sahibi ekleme/düzeltme penceresi (arsa sahipleri penceresinin üstünde açılır). */
export function OwnerDialog({ owner, onSave, onClose: close, closer }: { owner: any; onSave: (o: any) => boolean; onClose: () => void; closer?: { current: (() => void) | null } }) {
  const [first] = React.useState({ name: owner.name || "", tc: owner.tc || "", phone: owner.phone || "", address: owner.address || "", share: owner.share || "" });
  const [f, setF] = React.useState(first);
  const [ask, setAsk] = React.useState(false);
  const onClose = () => { if (ask) setAsk(false); else if (JSON.stringify(f) !== JSON.stringify(first)) setAsk(true); else close(); };
  // Odak pencerenin dışındayken basılan Esc de (AppCore.closeTopLayer) aynı yoldan kapanır.
  React.useEffect(() => { if (closer) closer.current = onClose; return () => { if (closer) closer.current = null; }; });
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { const el = box.current && box.current.querySelector("input"); if (el) (el as HTMLInputElement).focus(); }, []);
  const set = (k: string) => (e: any) => setF({ ...f, [k]: k === "phone" ? phoneInput(e) : e.target.value });
  const save = () => { if (onSave(f)) close(); };
  return (<>
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={css("position:fixed;inset:0;z-index:62;background:rgba(10,14,30,.45);display:flex;align-items:center;justify-content:center;padding:16px")}>
      <div ref={box} role="dialog" aria-modal="true" aria-label={owner.id ? tx("Arsa sahibini düzenle") : tx("Arsa sahibi ekle")}
        onKeyDown={(e) => {
          if (e.key === "Escape") { e.stopPropagation(); onClose(); }
          if (e.key === "Tab") {
            // Odak bu pencerede döner; arkadaki arsa sahipleri penceresine geçmez.
            e.stopPropagation();
            const items = Array.from(e.currentTarget.querySelectorAll("button,input")) as HTMLElement[];
            const first = items[0], last = items[items.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
          }
          if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); e.stopPropagation(); save(); }
        }}
        style={css("width:100%;max-width:440px;background:var(--card);border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.35);display:flex;flex-direction:column;gap:12px;padding:16px 18px 18px")}>
        <div style={css("display:flex;align-items:center;gap:10px")}>
          <div style={css("flex:1;font-size:15px;font-weight:800")}>{owner.id ? tx("Arsa sahibini düzenle") : tx("Arsa sahibi ekle")}</div>
          <button onClick={onClose} aria-label={tx("Pencereyi kapat")} style={css("width:30px;height:30px;border-radius:50%;border:1px solid var(--line);background:var(--soft);color:var(--muted);font-size:14px;font-weight:700;cursor:pointer")}>✕</button>
        </div>
        <div style={css("display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px")}>
          <div style={css("grid-column:1 / -1;min-width:0")}><label htmlFor="odName" style={css(LABEL)}>{tx("Ad soyad / unvan")}</label><input id="odName" value={f.name} onChange={set("name")} style={css(OW + ";width:100%")} /></div>
          <div style={css("min-width:0")}><label htmlFor="odTc" style={css(LABEL)}>{tx("TC / vergi no")}</label><input id="odTc" value={f.tc} inputMode="numeric" onChange={set("tc")} style={css(OW + ";width:100%")} /></div>
          <div style={css("min-width:0")}><label htmlFor="odShare" style={css(LABEL)}>{tx("Hisse")}</label><input id="odShare" value={f.share} placeholder="1/2" onChange={set("share")} style={css(OW + ";width:100%")} /></div>
          <div style={css("grid-column:1 / -1;min-width:0")}><label htmlFor="odPhone" style={css(LABEL)}>{tx("Telefon")}</label><input id="odPhone" type="tel" value={f.phone} placeholder="0532 123 45 67" onChange={set("phone")} style={css(OW + ";width:100%")} /></div>
          <div style={css("grid-column:1 / -1;min-width:0")}><label htmlFor="odAddr" style={css(LABEL)}>{tx("Adres")}</label><input id="odAddr" value={f.address} onChange={set("address")} style={css(OW + ";width:100%")} /></div>
        </div>
        <div style={css("display:flex;gap:8px;justify-content:flex-end")}>
          <button onClick={onClose} style={css("height:40px;padding:0 16px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:9px;font-size:13px;font-weight:700;cursor:pointer")}>{tx("Vazgeç")}</button>
          <button onClick={save} style={css("height:40px;padding:0 18px;border:none;background:var(--pri,#2a3180);color:#fff;border-radius:9px;font-size:13px;font-weight:700;cursor:pointer")}>{owner.id ? tx("Tamam") : tx("Listeye ekle")}</button>
        </div>
      </div>
    </div>
    {ask ? <LeaveAsk onStay={() => setAsk(false)} onLeave={close} /> : null}
  </>);
}
