"""Sürüm yükseltme (göç) testi: önceki sürümün verisi yeni sürümde eksiksiz açılıyor mu?

Kullanım:
    git worktree add /tmp/eski v0.1.0 &&   # ya da v0.1.4: YİBF/firma bloğa taşınması da denenir (cd /tmp/eski/web && npm ci && npm run build) && (cd /tmp/eski && cargo build -p dosyapi)
    python3 security/goc_testi.py /tmp/eski/target/debug/dosyapi target/debug/dosyapi

Eski ikiliyle kurulum, örnek veri, onay bekleyen talep ve konsol yedeği oluşturulur; aynı veri
klasörü yeni ikiliyle açılır. Göçlerin uygulandığı, verinin (şifreli alanlar dahil) korunduğu,
eski talebin onaylanabildiği ve eski yedeğin doğrulanıp geri yüklenebildiği denetlenir.
"""
import glob
import os
import sqlite3
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pentest as P  # noqa: E402

OLD, NEW = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
ok = []


def check(name, cond, info=""):
    ok.append(bool(cond))
    print(("  ok  " if cond else " FAIL ") + name + ("" if cond else f"  -> {info}"))


lab = P.Lab(OLD)
try:
    creds = P.setup(lab)
    ctx = P.seed(lab, creds)
    admin, site, pm, master = ctx["admin"], ctx["site"], ctx["pm"], ctx["master"]
    pid = ctx["project"]
    # Yapı denetimi olan sürümde (v0.1.1+) projeye YİBF ve firma yaz; yeni sürümde tek bloğa taşınmalı.
    legacy = admin.post("/inspections", {"name": "Eski Denetim", "phone": "", "inspectors": []})
    old_fid = legacy.json()["id"] if legacy.status == 200 else None
    if old_fid:
        r = admin.put(f"/projects/{pid}", P.project_body(yibf="5555555", inspectionId=old_fid))
        check("eski sürüm: projeye YİBF ve firma yazıldı", r.status == 200, r.text)
    # Eski sürümde onay bekleyen bir proje düzenlemesi bırak.
    roles = {r["level"]: r for r in admin.refresh()["roles"]}
    legacy_edit = {"yibf": "6666666", "inspectionId": old_fid} if old_fid else {}
    r = site.put(f"/projects/{pid}", P.project_body(note="eski sürüm talebi", **legacy_edit))
    check("eski sürüm: onaylı düzenleme kuyruğa düştü", r.status == 200 and r.json()["result"] == "queued", r.text)
    before = admin.refresh()
    lab.halt()
    out = lab.cli("backup")
    check("eski sürüm: konsol yedeği alındı", out.returncode == 0, out.stderr + out.stdout)
    backup = sorted(glob.glob(os.path.join(lab.dir, "data", "backups", "*.dsyb")))[-1]

    # Aynı veri klasörünü yeni sürümle aç.
    lab.binary = NEW
    lab.start()
    db = sqlite3.connect(os.path.join(lab.dir, "data", "dosyapi.sqlite"))
    versions = [r[0] for r in db.execute("SELECT version FROM _sqlx_migrations ORDER BY version")]
    db.close()
    check("göçler uygulandı", versions == list(range(1, len(versions) + 1)) and len(versions) >= 2, versions)
    admin = lab.client().login("admin@sirket.test", creds["admin"])
    after = admin.refresh()
    p_old = next(p for p in before["projects"] if p["id"] == pid)
    p_new = next(p for p in after["projects"] if p["id"] == pid)
    same = all(p_new[k] == p_old[k] for k in ("name", "contractorId", "ada", "parsel", "mahalle", "street", "status", "owners", "proxy"))
    check("proje verisi (şifreli arsa sahipleri dahil) korundu", same, (p_old, p_new))
    if old_fid:
        got = [(b["name"], b["yibf"], b["inspectionId"]) for b in p_new.get("blocks", [])]
        check("eski YİBF ve firma tek bloğa taşındı", got == [("", "5555555", old_fid)] and p_new["yibf"] == "5555555" and p_new["inspection"] == "Eski Denetim", (got, p_new))
        check("bloğa taşınan firma silinemez", admin.delete(f"/inspections/{old_fid}").status == 409)
    else:
        check("eski projede YİBF, firma ve blok boş", p_new["yibf"] == "" and p_new["inspectionId"] == "" and p_new["inspection"] == "" and p_new.get("blocks") == [], p_new)
    check("eski projede özellikler boş, diğer hissedarlar kapalı", p_new.get("details") and all(v == "" for v in p_new["details"].values()) and p_new.get("ownersRest") is False, p_new)
    check("müellifler korundu", [a["tc"] for a in after["authors"]] == [a["tc"] for a in before["authors"]])
    c = after["contractors"][0]
    check("eski müteahhitte yetkili TC boş", c["ownerTc"] == "" and c["title"] == before["contractors"][0]["title"], c)
    check("eski müteahhitte telefon boş", c.get("phone") == "", c)
    check("eski projede il, ilçe, belediye boş", all(p_new.get(k) == "" for k in ("province", "district", "municipality")), p_new)
    check("eski şablonlar okunuyor, paragraf aralığı yok", len(after["templates"]) == len(before["templates"]) and all("paraAfter" not in t for t in after["templates"]), [t.get("name") for t in after["templates"]])
    check("yapı denetim listesi korundu", [i["name"] for i in after["inspections"]] == [i["name"] for i in before.get("inspections", [])], after.get("inspections"))
    pm = lab.client().login("pm@sirket.test", creds["pm"])
    queued = next((p for p in pm.refresh()["pendings"] if p["entity"] == "project"), None)
    check("eski sürümün onay talebi okunuyor", queued is not None, pm.refresh()["pendings"])
    if queued:
        r = pm.post(f"/approvals/{queued['id']}/approve", {})
        note = next(p for p in admin.refresh()["projects"] if p["id"] == pid)["note"]
        check("eski sürümün talebi onaylanıp uygulanıyor", r.status == 204 and note == "eski sürüm talebi", (r.status, note))
        if old_fid:
            p_ap = next(p for p in admin.refresh()["projects"] if p["id"] == pid)
            got = [(b["yibf"], b["inspectionId"]) for b in p_ap["blocks"]]
            check("eski talepteki YİBF değişikliği bloğa yansır", got == [("6666666", old_fid)] and p_ap["yibf"] == "6666666", (got, p_ap["yibf"]))
    r = admin.post("/inspections", {"name": "Göç Denetim", "phone": "", "inspectors": [{"name": "A B", "tc": "56789012390"}]})
    fid = r.json().get("id")
    r = admin.put(f"/projects/{pid}", P.project_body(note="eski sürüm talebi", yibf="7654321", inspectionId=fid))
    p_new = next(p for p in admin.refresh()["projects"] if p["id"] == pid)
    rc = admin.put(f"/contractors/{c['id']}", {"title": c["title"], "owner": c["owner"], "phone": "05321234567"})
    c2 = next(x for x in admin.refresh()["contractors"] if x["id"] == c["id"])
    check("göç sonrası müteahhit telefonu yazılabiliyor", rc.status == 200 and c2["phone"] == "05321234567", (rc.text, c2))
    r2 = admin.put(f"/projects/{pid}", P.project_body(note="eski sürüm talebi", yibf="7654321", inspectionId=fid, province="Ankara", district="Çankaya", municipality="Çankaya Belediyesi"))
    p_loc = next(p for p in admin.refresh()["projects"] if p["id"] == pid)
    check("göç sonrası il, ilçe, belediye yazılabiliyor", r2.status == 200 and p_loc["province"] == "Ankara" and p_loc["municipality"] == "Çankaya Belediyesi", (r2.text, p_loc))
    check("göç sonrası YİBF ve firma yazılabiliyor", r.status == 200 and p_new["yibf"] == "7654321" and p_new["inspection"] == "Göç Denetim", (r.text, p_new))

    # v0.1.0 yedeği yeni sürümle doğrulanıp geri yükleniyor (eski yedek kabul edilmeli).
    lab.halt()
    out = lab.cli("verify", backup)
    check("eski sürüm yedeği yeni sürümle doğrulanıyor", out.returncode == 0, out.stdout + out.stderr)
    out = lab.cli("restore", backup, "--yes")
    check("eski sürüm yedeği yeni sürüme geri yükleniyor", out.returncode == 0, out.stdout + out.stderr)
    lab.start()
    admin = lab.client().login("admin@sirket.test", creds["admin"])
    restored = admin.refresh()
    p_r = next(p for p in restored["projects"] if p["id"] == pid)
    check("geri yüklenen eski veri yeni şemayla açılıyor", p_r["note"] == p_old["note"] and p_r["yibf"] == p_old.get("yibf", "") and len(p_r["blocks"]) == (1 if old_fid else 0) and len(restored["inspections"]) == len(before.get("inspections", [])), p_r)
    log = open(os.path.join(lab.dir, "server.log")).read()
    check("günlükte panik yok", "panicked" not in log, log[-300:])
finally:
    lab.stop()
print(f"\n{sum(ok)}/{len(ok)} göç kontrolü geçti")
sys.exit(0 if all(ok) else 1)
