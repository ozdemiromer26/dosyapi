// Görünüm modeli: sheets
import { shareTotal } from "../domain/shares";
import type { Ctx, Vals } from "./types";
import { tx } from "../i18n";
import { esc } from "../documents/template";
import { uid } from "../domain/constants";
import { projectBlocks, EMPTY_DETAILS } from "../domain/project";
/*IMPORTS*/

/** Proje kaydına yazan pencereler (proje, arsa sahipleri, bloklar, özellikler). */
const PROJECT_SHEETS = ["project", "people", "blocks", "details"];

export function buildSheets(c: Ctx): () => Vals {
  const app = c.app;
  /*TOP*/

  return () => {
    const { directProjects, directRecords, s, sh, sheetTitles } = c; /*LATE*/
    return {
      sheetOpen: !!s.sheet, sheetTitle: sheetTitles[sh.type] || "",
      sheetIsProject: sh.type === "project", sheetIsPeople: sh.type === "people", sheetIsAuthor: sh.type === "author",
      sheetIsContractor: sh.type === "contractor", sheetIsInspection: sh.type === "inspection", sheetIsDoc: sh.type === "doc", sheetIsConfirm: sh.type === "confirm",
      sheetIsMenu: sh.type === "menu",
      sheetIsBlocks: sh.type === "blocks", sheetIsDetails: sh.type === "details",
      closeSheet: () => app.closeSheet(),
      // Doldurulmuş form çarpı ya da Esc ile sorulmadan kapanmaz.
      requestCloseSheet: () => app.requestCloseSheet(),
      leaveAsk: !!s.leaveAsk,
      leaveStay: () => app.setState({ leaveAsk: false }),
      leaveDiscard: () => app.closeSheet(),
      sheetReturnNote: app._parked && app._parked.sheet ? tx("Kaydedince ya da kapatınca yarım kalan forma dönersiniz; yazdıklarınız duruyor.") : "",
      // Bloklar ve proje özellikleri taslakta tutulur (yazdıkça güncellenir).
      blocksDraft: (s.draft || {}).blocks || [],
      onBlocks: (blocks) => app.setState(st => ({ draft: { ...st.draft, blocks } })),
      detailsDraft: (s.draft || {}).details || {},
      onDetails: (details) => app.setState(st => ({ draft: { ...st.draft, details } })),
      addInspectionRecord: (blockId) => app.goAddRecord("inspection", { blockId }),
      draft: s.draft || {},
      needsApproval: PROJECT_SHEETS.indexOf(sh.type) > -1 ? !directProjects : !directRecords,
      saveLabel: (PROJECT_SHEETS.indexOf(sh.type) > -1 ? directProjects : directRecords) ? tx("Kaydet") : tx("Onaya Gönder"),
      saveProject: () => {
        const d = s.draft || {}, f = app.fd;
        const payload: any = {
          id: d.id || "",
          name: f.prName !== undefined ? f.prName : (d.name || ""),
          contractorId: f.prContractor !== undefined ? f.prContractor : (d.contractorId || ""),
          ada: f.prAda !== undefined ? f.prAda : (d.ada || ""),
          parsel: f.prParsel !== undefined ? f.prParsel : (d.parsel || ""),
          pafta: f.prPafta !== undefined ? f.prPafta : (d.pafta || ""),
          mahalle: f.prMahalle !== undefined ? f.prMahalle : (d.mahalle || ""),
          street: f.prStreet !== undefined ? f.prStreet : (d.street || ""),
          province: f.prIl !== undefined ? f.prIl : (d.province || ""),
          district: f.prIlce !== undefined ? f.prIlce : (d.district || ""),
          municipality: f.prBelediye !== undefined ? f.prBelediye : (d.municipality || ""),
          status: f.prStatus !== undefined ? f.prStatus : (d.status || ""),
          note: f.prNote !== undefined ? f.prNote : (d.note || ""),
          // İlk blok eski alanlara da yazılır (şablonlar ve eski sürümler bunları okur).
          blocks: (d.blocks || projectBlocks(d)).map(b => ({ id: b.id, name: String(b.name || "").trim(), yibf: String(b.yibf || "").trim(), inspectionId: b.inspectionId || "" })),
          yibf: "", inspectionId: "",
          details: { ...EMPTY_DETAILS, ...(d.details || {}) },
          ownersRest: !!d.ownersRest,
          authorIds: d.authorIds || [], docs: d.docs || {}, files: d.files || [],
          owners: d.owners || [],
          proxy: {
            name: f.prxName !== undefined ? f.prxName : ((d.proxy || {}).name || ""), tc: f.prxTc !== undefined ? f.prxTc : ((d.proxy || {}).tc || ""),
            phone: f.prxPhone !== undefined ? f.prxPhone : ((d.proxy || {}).phone || ""), address: f.prxAddr !== undefined ? f.prxAddr : ((d.proxy || {}).address || ""),
          },
        };
        payload.done = payload.status === "iskan";
        payload.blocks = payload.blocks.filter((b, n, all) => all.length === 1 || b.name || b.yibf || b.inspectionId);
        if (payload.blocks[0]) { payload.yibf = payload.blocks[0].yibf; payload.inspectionId = payload.blocks[0].inspectionId; }
        const miss = [["name", tx("İnşaat adı")], ["contractorId", tx("Müteahhit")], ["mahalle", tx("Mahalle")], ["street", tx("Cadde / sokak")], ["ada", tx("Ada no")], ["parsel", tx("Parsel no")], ["status", tx("Proje durumu")]].filter(x => !String(payload[x[0]] || "").trim());
        if (miss.length) return app.toast(tx("Zorunlu alanlar eksik: ") + miss.map(x => x[1]).join(", ") + ".");
        const shares = shareTotal(payload.owners, payload.ownersRest);
        if (!shares.ok) return app.toast(shares.message);
        app.commit(d.id ? "update" : "create", "project", payload, (d.id ? tx("Proje düzenleme") : tx("Yeni proje")) + ": " + payload.name, app._sheetBase);
      },
      onAuJobs: (jobs) => { app.fd.auJobs = jobs; },
      saveAuthor: () => {
        const d = s.draft || {}, f = app.fd;
        const payload = {
          id: d.id || "",
          tc: f.auTc !== undefined ? f.auTc : (d.tc || ""), first: f.auFirst !== undefined ? f.auFirst : (d.first || ""),
          last: f.auLast !== undefined ? f.auLast : (d.last || ""), phone: f.auPhone !== undefined ? f.auPhone : (d.phone || ""),
          company: f.auCompany !== undefined ? f.auCompany : (d.company || ""), jobs: f.auJobs !== undefined ? f.auJobs : (d.jobs || []),
          sicil: f.auSicil !== undefined ? f.auSicil : (d.sicil || ""), address: f.auAddress !== undefined ? f.auAddress : (d.address || ""),
        };
        if (!payload.first.trim()) return app.toast(tx("İsim zorunlu."));
        if (!payload.jobs.length) return app.toast(tx("En az bir meslek seçin."));
        app.commit(d.id ? "update" : "create", "author", payload, (d.id ? tx("Müellif düzenleme") : tx("Yeni müellif")) + ": " + payload.first + " " + payload.last, app._sheetBase);
      },
      saveContractor: () => {
        const d = s.draft || {}, f = app.fd;
        const payload = {
          id: d.id || "",
          title: f.coTitle !== undefined ? f.coTitle : (d.title || ""), owner: f.coOwner !== undefined ? f.coOwner : (d.owner || ""),
          ownerTc: f.coOwnerTc !== undefined ? f.coOwnerTc : (d.ownerTc || ""),
          phone: f.coPhone !== undefined ? f.coPhone : (d.phone || ""),
          licence: f.coLicence !== undefined ? f.coLicence : (d.licence || ""), rank: f.coRank !== undefined ? f.coRank : (d.rank || ""),
          address: f.coAddress !== undefined ? f.coAddress : (d.address || ""),
        };
        if (!payload.title.trim()) return app.toast(tx("Firma unvanı zorunlu."));
        app.commit(d.id ? "update" : "create", "contractor", payload, (d.id ? tx("Müteahhit düzenleme") : tx("Yeni müteahhit")) + ": " + payload.title, app._sheetBase);
      },
      // Yapı denetim firması: denetçi satırları taslakta tutulur; alanlar yazıldıkça satıra işlenir.
      draftInspectors: ((s.draft || {}).inspectors || []).map((row, n) => {
        if (!row._k) row._k = uid();
        return {
          key: row._k, name: row.name || "", tc: row.tc || "", nameLabel: tx("Denetçi") + " " + (n + 1),
          onName: (e) => { row.name = e.target.value; }, onTc: (e) => { row.tc = e.target.value; },
          onRemove: () => app.setState(st => ({ draft: { ...st.draft, inspectors: (st.draft.inspectors || []).filter(x => x !== row) } })),
        };
      }),
      addInspector: () => app.setState(st => ({ draft: { ...st.draft, inspectors: [...((st.draft || {}).inspectors || []), { _k: uid(), name: "", tc: "" }] } })),
      saveInspection: () => {
        const d = s.draft || {}, f = app.fd;
        const payload = {
          id: d.id || "",
          name: f.ifName !== undefined ? f.ifName : (d.name || ""), phone: f.ifPhone !== undefined ? f.ifPhone : (d.phone || ""),
          inspectors: (d.inspectors || []).map(x => ({ name: String(x.name || "").trim(), tc: String(x.tc || "").trim() })).filter(x => x.name || x.tc),
        };
        if (!payload.name.trim()) return app.toast(tx("Firma adı zorunlu."));
        if (payload.inspectors.some(x => !x.name)) return app.toast(tx("Denetçinin adını girin."));
        app.commit(d.id ? "update" : "create", "inspection", payload, (d.id ? tx("Yapı denetim düzenleme") : tx("Yeni yapı denetim firması")) + ": " + payload.name, app._sheetBase);
      },
      confirmText: sh.action === "fileDelete" ? "“" + sh.obj.name + (directProjects ? tx("” dosyası kalıcı olarak silinecek. Bu işlem geri alınamaz.") : tx("” dosyasının kaldırılması üst kademe onayına gönderilecek; onaylanınca dosya kalıcı olarak silinir."))
        : sh.action === "fileReplace" ? "“" + sh.obj.name + tx("” yerine “") + sh.obj.file.name + (directProjects ? tx("” geçecek; eski dosya kalıcı olarak silinecek.") : tx("” onaya gönderilecek; onaylanınca eski dosya kalıcı olarak silinir."))
        : sh.action === "photoDelete" ? tx("Proje fotoğrafı kalıcı olarak silinecek. Bu işlem geri alınamaz.")
        : sh.action === "withdraw" && sh.obj ? "“" + sh.obj.title + tx("” talebi geri çekilecek; değişiklik uygulanmaz.") : sh.entity === "template" && sh.obj ? "“" + sh.obj.name + tx("” şablonu silinecek. Birkaç saniye içinde geri alabilirsiniz.") : sh.obj ? "“" + (sh.obj.name || sh.obj.title || (sh.obj.first + " " + sh.obj.last)) + tx("” kaydı silinecek.") + (sh.entity === "user" ? tx(" Kullanıcı erişimi kalıcı olarak kapanır.") : (sh.entity === "project" ? (directProjects ? tx(" Birkaç saniye içinde geri alabilirsiniz.") : tx(" Talep onaya gönderilecek.")) : (directRecords ? tx(" Birkaç saniye içinde geri alabilirsiniz.") : tx(" Talep onaya gönderilecek.")))) : "",
      confirmCta: sh.action === "fileDelete" || sh.action === "fileReplace" ? (!directProjects ? tx("Onaya gönder") : sh.action === "fileDelete" ? tx("Dosyayı sil") : tx("Dosyayı değiştir")) : sh.action === "photoDelete" ? tx("Fotoğrafı sil") : sh.action === "withdraw" ? tx("Talebi geri çek") : sh.entity === "template" ? tx("Şablonu sil") : sh.entity === "user" ? tx("Kullanıcıyı sil") : ((sh.entity === "project" ? directProjects : directRecords) ? tx("Sil") : tx("Onaya gönder")),
      confirmAction: () => {
        const o = sh.obj;
        if (sh.action === "fileDelete") { app.setState({ sheet: null }); return app.removeFile(o.id, o.name); }
        if (sh.action === "fileReplace") { app.setState({ sheet: null }); return app.uploadFiles(o.projectId, o.docTypeId, [o.file]); }
        if (sh.action === "photoDelete") { app.setState({ sheet: null }); return app.removePhoto(o.projectId); }
        if (sh.action === "withdraw") { app.setState({ sheet: null }); app.act(() => app.api.post("/approvals/" + o.id + "/withdraw", {}), tx("Talep geri çekildi.")); return; }
        if (sh.entity === "author" && s.projects.some(p => (p.authorIds || []).indexOf(o.id) > -1)) { app.setState({ sheet: null }); return app.toast(tx("Bu müellif projelere atanmış; önce projelerdeki atamasını kaldırın.")); }
        if (sh.entity === "contractor" && s.projects.some(p => p.contractorId === o.id)) { app.setState({ sheet: null }); return app.toast(tx("Bu müteahhit projelerde kullanılıyor; önce projelerden kaldırın.")); }
        if (sh.entity === "inspection" && s.projects.some(p => p.inspectionId === o.id || projectBlocks(p).some(b => b.inspectionId === o.id))) { app.setState({ sheet: null }); return app.toast(tx("Bu yapı denetim firması projelerde kullanılıyor; önce projelerden kaldırın.")); }
        const paths = { template: "/templates/", project: "/projects/", author: "/authors/", contractor: "/contractors/", inspection: "/inspections/" };
        const lists = { template: "templates", project: "projects", author: "authors", contractor: "contractors", inspection: "inspections" };
        if (sh.entity === "user") { app.setState({ sheet: null }); app.act(() => app.api.del("/users/" + o.id), o.name + tx(" silindi.")); return; }
        const label = o.name || o.title || (o.first + " " + o.last);
        const direct = sh.entity === "template" || (sh.entity === "project" ? directProjects : directRecords);
        app.setState({ sheet: null });
        if (direct) return app.scheduleDelete({ id: o.id, label: label + tx(" silindi."), list: lists[sh.entity], path: paths[sh.entity] + o.id });
        app.commit("delete", sh.entity, o, tx("Silme: ") + label);
      },

      docRows: sh.type === "doc" ? app.docRows(sh.docKind, sh.obj) : [],
      docKindLabel: sh.title || "",
      docNo: sh.obj ? "BLG-" + String(sh.obj.id).toUpperCase().slice(0, 6) : "",
      printDoc: () => {
        const rows = app.docRows(sh.docKind, sh.obj).map(r => '<tr><td style="padding:9px 0;border-bottom:1px dotted #d8d8d8;font-size:11px;letter-spacing:.4px;text-transform:uppercase;color:#646464;width:190px">' + esc(r.k) + '</td><td style="padding:9px 0;border-bottom:1px dotted #d8d8d8;font-size:14px">' + esc(r.v) + "</td></tr>").join("");
        app.printWindow(sh.title, '<table style="width:100%;border-collapse:collapse;margin-top:18px">' + rows + "</table>");
      },
      toast: s.toast,
    };
  };
}
