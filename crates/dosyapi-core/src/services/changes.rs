//! Kayıt değişikliklerinin tek uygulama noktası.
//!
//! Doğrudan düzenleme ve onaylı düzenleme aynı yolu izler: `ChangeGate` değişikliği
//! ya hemen `ChangeApplier` ile uygular ya da onay kuyruğuna yazar. Onaylanan talep
//! de yeniden doğrulanarak aynı uygulayıcıdan geçer.

use crate::error::{AppError, AppResult};
use crate::model::*;
use crate::policy;
use crate::ports::*;
use crate::services::audit::Auditor;
use crate::validate;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::{Map, Value};
use sha2::{Digest, Sha256};
use std::sync::Arc;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Submitted {
    Applied,
    Queued,
}

fn clean_person(
    name: &str,
    tc: &str,
    phone: &str,
    address: &str,
) -> AppResult<(String, String, String, String)> {
    Ok((
        validate::text(name, "Ad", 160)?,
        validate::tax_id(tc)?,
        validate::phone(phone)?,
        validate::text(address, "Adres", 300)?,
    ))
}

fn as_map<T: Serialize>(value: &T) -> AppResult<Map<String, Value>> {
    match serde_json::to_value(value).map_err(AppError::internal)? {
        Value::Object(map) => Ok(map),
        _ => Err(AppError::internal("nesne bekleniyordu")),
    }
}

fn fingerprint(map: &Map<String, Value>, fields: &[String]) -> AppResult<String> {
    let mut hash = Sha256::new();
    for field in fields {
        hash.update(field.as_bytes());
        hash.update(serde_json::to_vec(&map.get(field)).map_err(AppError::internal)?);
    }
    Ok(hash.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// İki kayıt arasındaki farkı çıkarır; talepte tam kopya değil, yalnızca bu alanlar uygulanır.
pub fn diff<T: Serialize>(current: &T, next: &T) -> AppResult<FieldPatch> {
    let (old, new) = (as_map(current)?, as_map(next)?);
    let fields: Vec<String> = new
        .iter()
        .filter(|(k, v)| old.get(*k) != Some(*v))
        .map(|(k, _)| k.clone())
        .collect();
    let base = fingerprint(&old, &fields)?;
    Ok(FieldPatch { fields, base })
}

/// Değişen alanları güncel kayda uygular. Alanlar talepten sonra değiştiyse durur;
/// başka kimsenin yaptığı değişiklik sessizce ezilmez.
pub fn merge<T: Serialize + DeserializeOwned>(
    current: &T,
    next: &T,
    patch: &FieldPatch,
) -> AppResult<T> {
    let mut merged = as_map(current)?;
    if fingerprint(&merged, &patch.fields)? != patch.base {
        return Err(AppError::conflict(
            "Kayıt, talep açıldıktan sonra değişmiş. Talebi reddedip yeniden gönderin.",
        ));
    }
    let new = as_map(next)?;
    for field in &patch.fields {
        if let Some(value) = new.get(field) {
            merged.insert(field.clone(), value.clone());
        }
    }
    serde_json::from_value(Value::Object(merged)).map_err(AppError::internal)
}

/// Üç yönlü birleştirme: kullanıcının açtığı kayda (`base`) göre değiştirdiği alanlar güncel
/// kayda işlenir, dokunmadığı alanlarda başkasının kaydettiği güncel değer korunur. Aynı alan
/// bu arada başkasınca değiştirildiyse durur. `base` göndermeyen eski istemcide form olduğu
/// gibi kullanılır.
pub fn rebase<T: Serialize + DeserializeOwned>(
    current: &T,
    base: Option<&T>,
    next: T,
) -> AppResult<T> {
    let Some(base) = base else {
        return Ok(next);
    };
    let (mut merged, old, new) = (as_map(current)?, as_map(base)?, as_map(&next)?);
    let mut clash = Vec::new();
    for (field, value) in new {
        if old.get(&field) == Some(&value) || merged.get(&field) == Some(&value) {
            continue;
        }
        if merged.get(&field) == old.get(&field) {
            merged.insert(field, value);
        } else {
            clash.push(field);
        }
    }
    if !clash.is_empty() {
        return Err(AppError::conflict(format!(
            "Siz düzenlerken başka biri aynı alanı değiştirdi: {}. Formu kapatıp güncel kayıtla yeniden açın.",
            field_labels(&clash)
        )));
    }
    serde_json::from_value(Value::Object(merged)).map_err(AppError::internal)
}

/// Onay bekleyen düzenleme ya da silme talebi olan kayıt kilitlidir.
pub async fn ensure_unlocked(pendings: &dyn PendingRepo, id: &str) -> AppResult<()> {
    use PendingPayload::*;
    let locked = pendings
        .list()
        .await?
        .into_iter()
        .any(|p| match &p.payload {
            ProjectUpdate { id: target, .. }
            | ProjectDelete { id: target }
            | AuthorUpdate { id: target, .. }
            | AuthorDelete { id: target }
            | ContractorUpdate { id: target, .. }
            | ContractorDelete { id: target }
            | InspectionUpdate { id: target, .. }
            | InspectionDelete { id: target } => target == id,
            _ => false,
        });
    if locked {
        return Err(AppError::conflict(
            "Bu kayıtta onay bekleyen bir talep var.",
        ));
    }
    Ok(())
}

/// Projenin dosya ve müellif talepleri sonuçlanmadan proje silinmez; yoksa bu talepler
/// karşılıksız kalır ve onaylanamaz.
pub async fn ensure_no_open_requests(pendings: &dyn PendingRepo, id: &str) -> AppResult<()> {
    use PendingPayload::*;
    let open = pendings
        .list()
        .await?
        .into_iter()
        .any(|p| match &p.payload {
            FileAdd { id: target, .. }
            | FileRemove { id: target, .. }
            | ProjectAuthor { id: target, .. } => target == id,
            _ => false,
        });
    if open {
        return Err(AppError::conflict(
            "Bu projede onay bekleyen dosya ya da müellif talepleri var; önce onları sonuçlandırın.",
        ));
    }
    Ok(())
}

/// Atama kuralı: müellif kayıtlı olmalı ve satırdaki mesleği taşımalı.
pub async fn check_assignment(
    authors: &dyn AuthorRepo,
    job: &str,
    author_id: &str,
) -> AppResult<Option<Author>> {
    if author_id.is_empty() {
        return Ok(None);
    }
    let chosen = authors.get(author_id).await?.ok_or(AppError::NotFound)?;
    if !chosen.jobs.iter().any(|j| j == job) {
        return Err(AppError::validation(
            "Müellifin mesleği bu satırla uyuşmuyor.",
        ));
    }
    Ok(Some(chosen))
}

pub const AUTHOR_IN_USE: &str =
    "Bu müellif projelere atanmış; önce projelerdeki atamasını kaldırın.";

pub async fn uses_author(projects: &dyn ProjectRepo, author_id: &str) -> AppResult<bool> {
    Ok(projects
        .list()
        .await?
        .iter()
        .any(|p| p.assignments.iter().any(|a| a.author_id == author_id)))
}

/// Onay ekranında gösterilecek okunur alan adları.
pub fn field_labels(fields: &[String]) -> String {
    let label = |field: &String| match field.as_str() {
        "name" => "Ad",
        "contractorId" => "Müteahhit",
        "ada" => "Ada",
        "parsel" => "Parsel",
        "pafta" => "Pafta",
        "mahalle" => "Mahalle",
        "street" => "Cadde / sokak",
        "status" => "Durum",
        "note" => "Not",
        "owners" => "Arsa sahipleri",
        "proxy" => "Vekil",
        "tc" => "TC",
        "first" | "last" => "Ad soyad",
        "phone" => "Telefon",
        "company" => "Şirket",
        "jobs" => "Meslek",
        "sicil" => "Sicil",
        "address" => "Adres",
        "title" => "Unvan",
        "owner" => "Yetkili",
        "ownerTc" => "Yetkili TC",
        "yibf" => "YİBF no",
        "province" => "İl",
        "district" => "İlçe",
        "municipality" => "Belediye",
        "inspectionId" | "blocks" => "Bloklar, YİBF ve yapı denetim",
        "details" => "Proje özellikleri",
        "ownersRest" => "Arsa sahipleri",
        "inspectors" => "Denetçiler",
        "licence" => "Yetki belgesi",
        "rank" => "Sınıf",
        _ => "Diğer",
    };
    let mut names: Vec<&str> = fields.iter().map(label).collect();
    names.dedup();
    names.join(", ")
}

fn author_from(id: &str, input: AuthorInput) -> Author {
    Author {
        id: id.to_string(),
        tc: input.tc,
        first: input.first,
        last: input.last,
        phone: input.phone,
        company: input.company,
        jobs: input.jobs,
        sicil: input.sicil,
        address: input.address,
    }
}

fn contractor_from(id: &str, input: ContractorInput) -> Contractor {
    Contractor {
        id: id.to_string(),
        title: input.title,
        owner: input.owner,
        owner_tc: input.owner_tc,
        phone: input.phone,
        licence: input.licence,
        rank: input.rank,
        address: input.address,
    }
}

fn inspection_from(id: &str, input: InspectionInput) -> Inspection {
    Inspection {
        id: id.to_string(),
        name: input.name,
        phone: input.phone,
        inspectors: input.inspectors,
    }
}

/// Proje fotoğrafının şifreli depodaki anahtarı.
pub fn photo_key(project_id: &str) -> String {
    format!("photo-{project_id}")
}

const MAX_SHARE_DENOMINATOR: u128 = 1_000_000_000_000;

fn parse_share(text: &str) -> Option<(u128, u128)> {
    let compact: String = text.chars().filter(|c| !c.is_whitespace()).collect();
    let (p, q) = compact.split_once('/').unwrap_or((compact.as_str(), "1"));
    let p: u128 = p.parse().ok()?;
    let q: u128 = q.parse().ok()?;
    (p > 0 && q > 0 && p <= q && q <= MAX_SHARE_DENOMINATOR).then_some((p, q))
}

fn gcd(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a
}

/// Tapudaki hisseler kesirdir ve toplamı tam olarak 1/1 olmalıdır. `rest` işaretliyse girilenler
/// bir kısmıdır ve kalan pay diğer hissedarlarındır: toplam 1/1'den küçük olmalı, en az bir kişi
/// girilmelidir. Tek arsa sahibinin hissesi boşsa (kalan yoksa) 1/1 sayılır. Hisseler boşluksuz
/// `pay/payda` olarak saklanır.
pub fn check_shares(owners: &mut [Owner], rest: bool) -> AppResult<()> {
    if owners.is_empty() {
        if rest {
            return Err(AppError::validation(
                "Diğer hissedarlar seçiliyse en az bir arsa sahibini hissesiyle girin.",
            ));
        }
        return Ok(());
    }
    if !rest
        && let [only] = owners
        && only.share.trim().is_empty()
    {
        only.share = "1/1".into();
    }
    if owners.iter().any(|o| o.name.trim().is_empty()) {
        return Err(AppError::validation("Arsa sahibi adı zorunlu."));
    }
    let too_big = || AppError::validation("Hisse paydaları hesaplanamayacak kadar büyük.");
    let (mut num, mut den) = (0u128, 1u128);
    for owner in owners.iter_mut() {
        if owner.share.trim().is_empty() {
            return Err(AppError::validation(format!(
                "{} için hisse girin (ör. 1/2).",
                owner.name
            )));
        }
        let (p, q) = parse_share(&owner.share).ok_or_else(|| {
            AppError::validation(format!(
                "“{}” geçerli bir hisse değil; 1/2 gibi bir kesir yazın.",
                owner.share
            ))
        })?;
        owner.share = format!("{p}/{q}");
        let next_num = num
            .checked_mul(q)
            .and_then(|a| p.checked_mul(den).and_then(|b| a.checked_add(b)))
            .ok_or_else(too_big)?;
        let next_den = den.checked_mul(q).ok_or_else(too_big)?;
        let g = gcd(next_num, next_den);
        (num, den) = (next_num / g, next_den / g);
    }
    if rest {
        if num >= den {
            return Err(AppError::validation(format!(
                "Diğer hissedarlara pay kalmıyor; girilen hisselerin toplamı {num}/{den}."
            )));
        }
    } else if (num, den) != (1, 1) {
        return Err(AppError::validation(format!(
            "Hisselerin toplamı 1/1 olmalı; şu an {num}/{den}."
        )));
    }
    Ok(())
}

const MAX_BLOCKS: usize = 50;

/// Bloklar: ad, YİBF ve firma kimliği denetlenir; boş satırlar atılır. Blok listesi gelmeyip
/// eski alanlar (tek YİBF / firma) geldiyse tek bloğa çevrilir. İlk blok proje alanlarına yansır.
/// v0.1.4 ve öncesinde açılmış talep yalnız YİBF / firma alanını değiştirir; bloklar o sürümde
/// yoktu. Onaylanınca değişiklik ilk bloğa yazılır (blok yoksa oluşturulur, boşalırsa kalkar),
/// böylece ilk blok ile eski alanlar ayrışmaz.
fn legacy_block_patch(merged: &mut ProjectInput, fields: &[String]) -> AppResult<()> {
    let legacy = fields.iter().any(|f| f == "yibf" || f == "inspectionId");
    if !legacy || fields.iter().any(|f| f == "blocks") {
        return Ok(());
    }
    match merged.blocks.first_mut() {
        Some(first) => {
            first.yibf = merged.yibf.clone();
            first.inspection_id = merged.inspection_id.clone();
            if merged.blocks.len() == 1
                && merged.blocks[0].name.is_empty()
                && merged.yibf.is_empty()
                && merged.inspection_id.is_empty()
            {
                merged.blocks.clear();
            }
        }
        None => merged.blocks = normalize_blocks(merged)?,
    }
    Ok(())
}

fn normalize_blocks(input: &ProjectInput) -> AppResult<Vec<ProjectBlock>> {
    if input.blocks.len() > MAX_BLOCKS {
        return Err(AppError::validation(format!(
            "En fazla {MAX_BLOCKS} blok eklenebilir."
        )));
    }
    let source: Vec<ProjectBlock> = if input.blocks.is_empty()
        && (!input.yibf.trim().is_empty() || !input.inspection_id.trim().is_empty())
    {
        vec![ProjectBlock {
            id: String::new(),
            name: String::new(),
            yibf: input.yibf.clone(),
            inspection_id: input.inspection_id.clone(),
        }]
    } else {
        input.blocks.clone()
    };
    let mut out: Vec<ProjectBlock> = Vec::with_capacity(source.len());
    for block in &source {
        let name = validate::text(&block.name, "Blok adı", 60)?;
        let yibf = validate::text(&block.yibf, "YİBF no", 32)?;
        let inspection_id = if block.inspection_id.trim().is_empty() {
            String::new()
        } else {
            validate::uuid(&block.inspection_id)
                .map_err(|_| AppError::validation("Yapı denetim firması bulunamadı."))?
        };
        if name.is_empty() && yibf.is_empty() && inspection_id.is_empty() && source.len() > 1 {
            continue;
        }
        if !yibf.is_empty() && out.iter().any(|b| b.yibf == yibf) {
            return Err(AppError::validation(format!(
                "{yibf} YİBF numarası iki blokta yazılı."
            )));
        }
        let id = if block.id.is_empty() {
            new_id()
        } else {
            validate::text(&block.id, "Kimlik", 64)?
        };
        if out.iter().any(|b| b.id == id) {
            return Err(AppError::validation("Blok kimliği yinelenmiş."));
        }
        out.push(ProjectBlock {
            id,
            name,
            yibf,
            inspection_id,
        });
    }
    if out.len() == 1
        && out[0].name.is_empty()
        && out[0].yibf.is_empty()
        && out[0].inspection_id.is_empty()
    {
        out.clear();
    }
    Ok(out)
}

fn pick(value: &str, label: &str, allowed: &[&str]) -> AppResult<String> {
    let v = value.trim();
    if v.is_empty() || allowed.contains(&v) {
        Ok(v.to_string())
    } else {
        Err(AppError::validation(format!(
            "{label} için geçersiz seçim."
        )))
    }
}

/// Alan (m²): rakam, en çok iki ondalık; nokta ya da virgül kabul edilir, virgülle saklanır.
/// "1.250,5" gibi binlik noktalar atılır.
fn area(value: &str, label: &str) -> AppResult<String> {
    let mut v: String = value.chars().filter(|c| !c.is_whitespace()).collect();
    if v.is_empty() {
        return Ok(v);
    }
    // Virgül varsa ya da noktalar binlik ayraç gibiyse (1.250 / 12.500.000) noktalar atılır.
    let thousands = v.matches('.').count() > 1
        || v.split_once('.')
            .is_some_and(|(a, b)| b.len() == 3 && !a.is_empty() && a.len() <= 3);
    if v.contains(',') || thousands {
        v = v.replace('.', "");
    }
    let v = v.replace('.', ",");
    let (int, frac) = v.split_once(',').unwrap_or((v.as_str(), ""));
    let ok = !int.is_empty()
        && int.len() <= 9
        && int.bytes().all(|b| b.is_ascii_digit())
        && frac.len() <= 2
        && frac.bytes().all(|b| b.is_ascii_digit())
        && (frac.is_empty() == !v.contains(','));
    if !ok {
        return Err(AppError::validation(format!(
            "{label} için metrekare yazın (ör. 1250 ya da 1250,5)."
        )));
    }
    let int = int.trim_start_matches('0');
    let int = if int.is_empty() { "0" } else { int };
    let frac = frac.trim_end_matches('0');
    Ok(if frac.is_empty() {
        int.to_string()
    } else {
        format!("{int},{frac}")
    })
}

pub const BUILDING_CLASSES: [&str; 15] = [
    "I-A", "I-B", "II-A", "II-B", "II-C", "III-A", "III-B", "III-C", "IV-A", "IV-B", "IV-C", "V-A",
    "V-B", "V-C", "V-D",
];

fn normalize_details(d: &ProjectDetails) -> AppResult<ProjectDetails> {
    let floors = d.floors.trim();
    if !floors.is_empty()
        && !(floors.len() <= 3
            && floors.bytes().all(|b| b.is_ascii_digit())
            && floors.parse::<u32>().is_ok_and(|n| (1..=200).contains(&n)))
    {
        return Err(AppError::validation(
            "Kat adedi 1 ile 200 arasında bir sayı olmalı.",
        ));
    }
    Ok(ProjectDetails {
        urban_renewal: pick(&d.urban_renewal, "Kentsel dönüşüm", &["var", "yok"])?,
        land_area: area(&d.land_area, "Arsa alanı")?,
        building_area: area(&d.building_area, "Toplam inşaat alanı")?,
        land_status: pick(&d.land_status, "Arsa durumu", &["arsa", "bina", "tarla"])?,
        demolition: pick(
            &d.demolition,
            "Yıkım durumu",
            &["gerekmiyor", "yikilacak", "ruhsat", "yikildi"],
        )?,
        building_class: pick(&d.building_class, "Yapı sınıfı", &BUILDING_CLASSES)?,
        floors: floors.trim_start_matches('0').to_string(),
        zoning: validate::multiline(&d.zoning, "İmar durumu", 600)?,
        flat_heating: pick(&d.flat_heating, "Daire ısınma", &["petek", "yerden"])?,
        building_heating: pick(
            &d.building_heating,
            "Bina ısınma",
            &["kombi", "merkezi", "diger"],
        )?,
    })
}

pub fn normalize_project(input: &ProjectInput) -> AppResult<ProjectInput> {
    if input.owners.len() > 100 {
        return Err(AppError::validation(
            "En fazla 100 arsa sahibi eklenebilir.",
        ));
    }
    let mut owners = Vec::with_capacity(input.owners.len());
    for owner in &input.owners {
        let (name, tc, phone, address) =
            clean_person(&owner.name, &owner.tc, &owner.phone, &owner.address)?;
        owners.push(Owner {
            id: if owner.id.is_empty() {
                new_id()
            } else {
                validate::text(&owner.id, "Kimlik", 64)?
            },
            name,
            tc,
            phone,
            address,
            share: validate::text(&owner.share, "Hisse", 32)?,
        });
    }
    let blocks = normalize_blocks(input)?;
    let first = blocks.first().cloned().unwrap_or_default();
    let (name, tc, phone, address) = clean_person(
        &input.proxy.name,
        &input.proxy.tc,
        &input.proxy.phone,
        &input.proxy.address,
    )?;
    Ok(ProjectInput {
        name: validate::required(&input.name, "İnşaat adı", 200)?,
        contractor_id: validate::uuid(&input.contractor_id)
            .map_err(|_| AppError::validation("Müteahhit seçin."))?,
        ada: validate::required(&input.ada, "Ada no", 32)?,
        parsel: validate::required(&input.parsel, "Parsel no", 32)?,
        pafta: validate::text(&input.pafta, "Pafta", 32)?,
        mahalle: validate::required(&input.mahalle, "Mahalle", 160)?,
        street: validate::required(&input.street, "Cadde / sokak", 200)?,
        status: input.status,
        note: validate::multiline(&input.note, "Not", 4000)?,
        owners,
        proxy: Proxy {
            name,
            tc,
            phone,
            address,
        },
        yibf: first.yibf,
        inspection_id: first.inspection_id,
        province: validate::text(&input.province, "İl", 60)?,
        district: validate::text(&input.district, "İlçe", 80)?,
        municipality: validate::text(&input.municipality, "Belediye", 120)?,
        owners_rest: input.owners_rest,
        blocks,
        details: normalize_details(&input.details)?,
    })
}

/// Meslek listesi: boşluklar kırpılır, tekrarlar atılır; en az bir, en çok sekiz meslek.
pub fn normalize_jobs(jobs: &[String]) -> AppResult<Vec<String>> {
    let mut out: Vec<String> = Vec::new();
    for job in jobs {
        let job = validate::required(job, "Meslek", 100)?;
        if !out.contains(&job) {
            out.push(job);
        }
    }
    if out.is_empty() {
        return Err(AppError::validation("En az bir meslek seçin."));
    }
    if out.len() > 8 {
        return Err(AppError::validation(
            "Bir müellife en çok 8 meslek verilebilir.",
        ));
    }
    Ok(out)
}

pub fn normalize_author(input: &AuthorInput) -> AppResult<AuthorInput> {
    Ok(AuthorInput {
        tc: validate::tax_id(&input.tc)?,
        first: validate::required(&input.first, "İsim", 100)?,
        last: validate::text(&input.last, "Soyisim", 100)?,
        phone: validate::phone(&input.phone)?,
        company: validate::text(&input.company, "Şirket", 200)?,
        jobs: normalize_jobs(&input.jobs)?,
        sicil: validate::text(&input.sicil, "Sicil", 64)?,
        address: validate::text(&input.address, "Adres", 300)?,
    })
}

pub fn normalize_contractor(input: &ContractorInput) -> AppResult<ContractorInput> {
    Ok(ContractorInput {
        title: validate::required(&input.title, "Firma unvanı", 200)?,
        owner: validate::text(&input.owner, "Yetkili", 160)?,
        owner_tc: validate::tax_id(&input.owner_tc)?,
        licence: validate::text(&input.licence, "Yetki belge no", 64)?,
        rank: validate::text(&input.rank, "Sınıf", 16)?,
        address: validate::text(&input.address, "Adres", 300)?,
        phone: validate::phone(&input.phone)?,
    })
}

/// Bir firmada en çok bu kadar denetçi tutulur.
const MAX_INSPECTORS: usize = 50;

pub fn normalize_inspection(input: &InspectionInput) -> AppResult<InspectionInput> {
    if input.inspectors.len() > MAX_INSPECTORS {
        return Err(AppError::validation(format!(
            "Bir firmaya en çok {MAX_INSPECTORS} denetçi eklenebilir."
        )));
    }
    let mut inspectors = Vec::with_capacity(input.inspectors.len());
    for person in &input.inspectors {
        let name = validate::text(&person.name, "Denetçi adı", 160)?;
        let tc = validate::tax_id(&person.tc)?;
        // Boş bırakılan satır kaydedilmez; TC'si olan satırın adı zorunludur.
        if name.is_empty() && tc.is_empty() {
            continue;
        }
        if name.is_empty() {
            return Err(AppError::validation("Denetçinin adını girin."));
        }
        inspectors.push(Inspector { name, tc });
    }
    Ok(InspectionInput {
        name: validate::required(&input.name, "Firma adı", 200)?,
        phone: validate::phone(&input.phone)?,
        inspectors,
    })
}

#[derive(Clone)]
pub struct ChangeApplier {
    pub projects: Arc<dyn ProjectRepo>,
    pub authors: Arc<dyn AuthorRepo>,
    pub contractors: Arc<dyn ContractorRepo>,
    pub inspections: Arc<dyn InspectionRepo>,
    pub files: Arc<dyn FileRepo>,
    pub store: Arc<dyn FileStore>,
    pub pendings: Arc<dyn PendingRepo>,
    pub clock: Arc<dyn Clock>,
    /// Kayıt "oku, birleştir, yaz" adımlarıyla değişir; aynı anda gelen iki istek araya girmesin.
    pub lock: Arc<tokio::sync::Mutex<()>>,
}

impl ChangeApplier {
    fn build_project(
        id: &str,
        input: ProjectInput,
        existing: Option<&Project>,
        (title, inspection): (String, String),
        now: Timestamp,
    ) -> Project {
        Project {
            id: id.to_string(),
            name: input.name,
            contractor_id: input.contractor_id,
            contractor: title,
            yibf: input.yibf,
            inspection_id: input.inspection_id,
            inspection,
            ada: input.ada,
            parsel: input.parsel,
            pafta: input.pafta,
            mahalle: input.mahalle,
            street: input.street,
            province: input.province,
            district: input.district,
            municipality: input.municipality,
            status: input.status,
            done: input.status.is_done(),
            note: input.note,
            photo_at: existing.map_or(0, |p| p.photo_at),
            photo_mime: existing.map(|p| p.photo_mime.clone()).unwrap_or_default(),
            assignments: existing.map(|p| p.assignments.clone()).unwrap_or_default(),
            owners: input.owners,
            owners_rest: input.owners_rest,
            proxy: input.proxy,
            blocks: input.blocks,
            details: input.details,
            created_at: existing.map_or(now, |p| p.created_at),
            updated_at: now,
        }
    }

    async fn contractor_title(&self, id: &str) -> AppResult<String> {
        match self.contractors.get(id).await? {
            Some(contractor) => Ok(contractor.title),
            None => Err(AppError::validation("Seçilen müteahhit bulunamadı.")),
        }
    }

    /// Projeye yazılacak müteahhit unvanı ve ilk bloğun yapı denetim firması adı; her blokta
    /// seçilen firma var olmalı.
    async fn titles(&self, input: &ProjectInput) -> AppResult<(String, String)> {
        let contractor = self.contractor_title(&input.contractor_id).await?;
        let mut first = String::new();
        for (n, block) in input.blocks.iter().enumerate() {
            if block.inspection_id.is_empty() {
                continue;
            }
            match self.inspections.get(&block.inspection_id).await? {
                Some(firm) if n == 0 => first = firm.name,
                Some(_) => {}
                None => {
                    return Err(AppError::validation(
                        "Seçilen yapı denetim firması bulunamadı.",
                    ));
                }
            }
        }
        Ok((contractor, first))
    }

    async fn remove_file(&self, file: &StoredFile) -> AppResult<()> {
        self.files.delete(&file.id).await?;
        self.store.delete(&file.id).await
    }

    async fn delete_project(&self, id: &str) -> AppResult<()> {
        for file in self.files.in_project(id).await? {
            self.store.delete(&file.id).await?;
        }
        self.store.delete(&photo_key(id)).await?;
        self.projects.delete(id).await
    }

    async fn assign_author(&self, id: &str, job: &str, author_id: &str) -> AppResult<()> {
        let project = self.projects.get(id).await?.ok_or(AppError::NotFound)?;
        check_assignment(self.authors.as_ref(), job, author_id).await?;
        let mut list: Vec<AuthorAssignment> = project
            .assignments
            .into_iter()
            .filter(|a| a.job != job)
            .collect();
        if !author_id.is_empty() {
            list.push(AuthorAssignment {
                job: job.to_string(),
                author_id: author_id.to_string(),
            });
        }
        self.projects.set_authors(id, &list).await
    }

    /// Müellifin artık taşımadığı mesleklerdeki proje atamalarını kaldırır.
    async fn drop_stale_assignments(&self, author: &Author) -> AppResult<()> {
        for project in self.projects.list().await? {
            let keep: Vec<AuthorAssignment> = project
                .assignments
                .iter()
                .filter(|a| a.author_id != author.id || author.jobs.contains(&a.job))
                .cloned()
                .collect();
            if keep.len() != project.assignments.len() {
                self.projects.set_authors(&project.id, &keep).await?;
            }
        }
        Ok(())
    }

    pub async fn apply(&self, payload: &PendingPayload) -> AppResult<()> {
        use PendingPayload::*;
        let _guard = self.lock.lock().await;
        match payload {
            ProjectCreate { id, input } => {
                let mut input = normalize_project(input)?;
                check_shares(&mut input.owners, input.owners_rest)?;
                let titles = self.titles(&input).await?;
                let project = Self::build_project(id, input, None, titles, self.clock.now());
                self.projects.insert(&project).await
            }
            ProjectUpdate { id, input, patch } => {
                let current = self.projects.get(id).await?.ok_or(AppError::NotFound)?;
                let mut merged = merge(&current.input(), &normalize_project(input)?, patch)?;
                legacy_block_patch(&mut merged, &patch.fields)?;
                if patch
                    .fields
                    .iter()
                    .any(|f| f == "owners" || f == "ownersRest")
                {
                    check_shares(&mut merged.owners, merged.owners_rest)?;
                }
                let titles = self.titles(&merged).await?;
                let now = self.clock.now();
                let project = Self::build_project(id, merged, Some(&current), titles, now);
                self.projects.update(&project).await
            }
            ProjectDelete { id } => {
                ensure_no_open_requests(self.pendings.as_ref(), id).await?;
                self.delete_project(id).await
            }
            AuthorCreate { id, input } => {
                self.authors
                    .insert(&author_from(id, normalize_author(input)?))
                    .await
            }
            AuthorUpdate { id, input, patch } => {
                let current = self.authors.get(id).await?.ok_or(AppError::NotFound)?;
                let merged = merge(&current.input(), &normalize_author(input)?, patch)?;
                let author = author_from(id, merged);
                self.authors.update(&author).await?;
                self.drop_stale_assignments(&author).await
            }
            AuthorDelete { id } => {
                self.authors.get(id).await?.ok_or(AppError::NotFound)?;
                if uses_author(self.projects.as_ref(), id).await? {
                    return Err(AppError::conflict(AUTHOR_IN_USE));
                }
                self.authors.delete(id).await
            }
            ContractorCreate { id, input } => {
                self.contractors
                    .insert(&contractor_from(id, normalize_contractor(input)?))
                    .await
            }
            ContractorUpdate { id, input, patch } => {
                let current = self.contractors.get(id).await?.ok_or(AppError::NotFound)?;
                let merged = merge(&current.input(), &normalize_contractor(input)?, patch)?;
                self.contractors.update(&contractor_from(id, merged)).await
            }
            ContractorDelete { id } => {
                self.contractors.get(id).await?.ok_or(AppError::NotFound)?;
                if self.projects.uses_contractor(id).await? {
                    return Err(AppError::conflict(
                        "Bu müteahhit projelerde kullanılıyor; önce projelerden kaldırın.",
                    ));
                }
                self.contractors.delete(id).await
            }
            InspectionCreate { id, input } => {
                self.inspections
                    .insert(&inspection_from(id, normalize_inspection(input)?))
                    .await
            }
            InspectionUpdate { id, input, patch } => {
                let current = self.inspections.get(id).await?.ok_or(AppError::NotFound)?;
                let merged = merge(&current.input(), &normalize_inspection(input)?, patch)?;
                self.inspections.update(&inspection_from(id, merged)).await
            }
            InspectionDelete { id } => {
                self.inspections.get(id).await?.ok_or(AppError::NotFound)?;
                if self.projects.uses_inspection(id).await? {
                    return Err(AppError::conflict(
                        "Bu yapı denetim firması projelerde kullanılıyor; önce projelerden kaldırın.",
                    ));
                }
                self.inspections.delete(id).await
            }
            FileAdd {
                file_id, replace, ..
            } => {
                let file = self.files.get(file_id).await?.ok_or(AppError::NotFound)?;
                if *replace && let Some(slot) = &file.doc_type_id {
                    for old in self.files.in_doc_slot(&file.project_id, slot).await? {
                        if old.id != file.id && old.state == FileState::Active {
                            self.remove_file(&old).await?;
                        }
                    }
                }
                self.files.set_state(file_id, FileState::Active).await
            }
            // Dosya bu arada kaldırılmışsa talebin istediği sonuç zaten oluşmuştur.
            FileRemove { file_id, .. } => match self.files.get(file_id).await? {
                Some(file) => self.remove_file(&file).await,
                None => Ok(()),
            },
            ProjectAuthor { id, job, author_id } => self.assign_author(id, job, author_id).await,
            UserApprove { .. } | UserDelete { .. } => Err(AppError::internal(
                "kullanıcı talepleri ApprovalService içinde işlenir",
            )),
        }
    }
}

pub struct Change {
    pub kind: PendingKind,
    pub entity: Entity,
    pub payload: PendingPayload,
    pub title: String,
    pub detail: String,
    pub doc_key: Option<Id>,
    pub file_name: Option<String>,
}

#[derive(Clone)]
pub struct ChangeGate {
    pub applier: ChangeApplier,
    pub pendings: Arc<dyn PendingRepo>,
    pub clock: Arc<dyn Clock>,
    pub audit: Auditor,
}

impl ChangeGate {
    /// Yazma yetkisini doğrular; doğrudan modda uygular, onaylı modda kuyruğa alır.
    pub async fn submit(
        &self,
        actor: &Actor,
        mode: AccessMode,
        change: Change,
    ) -> AppResult<Submitted> {
        if !mode.can_write() {
            return Err(AppError::Forbidden);
        }
        let action = format!("{}.{}", change.entity.as_str(), change.kind.as_str());
        if mode.is_direct() {
            self.applier.apply(&change.payload).await?;
            self.audit
                .user(actor, &action, &change.title, "applied")
                .await?;
            return Ok(Submitted::Applied);
        }
        self.pendings
            .insert(&Pending {
                id: new_id(),
                kind: change.kind,
                entity: change.entity,
                payload: change.payload,
                title: change.title.clone(),
                detail: change.detail,
                by: actor.name.clone(),
                by_id: actor.user_id.clone(),
                when: self.clock.now(),
                min_level: policy::approver_level(actor),
                target_level: None,
                doc_key: change.doc_key,
                file_name: change.file_name,
            })
            .await?;
        self.audit
            .user(actor, &action, &change.title, "queued")
            .await?;
        Ok(Submitted::Queued)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn contractor(title: &str, owner: &str) -> ContractorInput {
        ContractorInput {
            title: title.into(),
            owner: owner.into(),
            owner_tc: String::new(),
            licence: "1".into(),
            rank: "B".into(),
            address: "X".into(),
            phone: String::new(),
        }
    }

    #[test]
    fn only_changed_fields_are_applied() {
        let base = contractor("Eski", "Ali");
        let edit = contractor("Yeni", "Ali");
        let patch = diff(&base, &edit).unwrap();
        assert_eq!(patch.fields, vec!["title".to_string()]);
        // Talepten sonra başka bir alan değişti: korunmalı, ezilmemeli.
        let later = contractor("Eski", "Veli");
        let merged = merge(&later, &edit, &patch).unwrap();
        assert_eq!(
            (merged.title.as_str(), merged.owner.as_str()),
            ("Yeni", "Veli")
        );
    }

    #[test]
    fn same_field_changed_meanwhile_is_a_conflict() {
        let base = contractor("Eski", "Ali");
        let edit = contractor("Yeni", "Ali");
        let patch = diff(&base, &edit).unwrap();
        let later = contractor("Baska", "Ali");
        assert!(matches!(
            merge(&later, &edit, &patch),
            Err(AppError::Conflict(_))
        ));
    }

    #[test]
    fn rebase_keeps_the_other_editors_fields() {
        let opened = contractor("Eski", "Ali");
        let saved_meanwhile = contractor("Eski", "Veli");
        let form = contractor("Yeni", "Ali");
        let merged = rebase(&saved_meanwhile, Some(&opened), form).unwrap();
        assert_eq!(
            (merged.title.as_str(), merged.owner.as_str()),
            ("Yeni", "Veli")
        );
    }

    #[test]
    fn rebase_stops_when_both_changed_the_same_field() {
        let opened = contractor("Eski", "Ali");
        let error = rebase(
            &contractor("Baska", "Ali"),
            Some(&opened),
            contractor("Yeni", "Ali"),
        )
        .unwrap_err();
        assert!(matches!(&error, AppError::Conflict(_)));
        assert!(error.to_string().contains("Unvan"), "{error}");
        // İkisi de aynı değeri yazdıysa çakışma yoktur.
        let same = rebase(
            &contractor("Yeni", "Ali"),
            Some(&opened),
            contractor("Yeni", "Ali"),
        );
        assert_eq!(same.unwrap().title, "Yeni");
    }

    #[test]
    fn rebase_without_base_uses_the_form() {
        let form = rebase(&contractor("A", "B"), None, contractor("C", "D")).unwrap();
        assert_eq!((form.title.as_str(), form.owner.as_str()), ("C", "D"));
    }

    #[test]
    fn owners_need_a_name() {
        let mut list = owners(&["1/1"]);
        list[0].name = "  ".into();
        assert!(check_shares(&mut list, false).is_err());
    }

    #[test]
    fn labels_are_readable() {
        let fields = ["first".to_string(), "last".to_string(), "phone".to_string()];
        assert_eq!(field_labels(&fields), "Ad soyad, Telefon");
    }

    fn owners(shares: &[&str]) -> Vec<Owner> {
        shares
            .iter()
            .enumerate()
            .map(|(i, share)| Owner {
                name: format!("Sahip {i}"),
                share: (*share).into(),
                ..Owner::default()
            })
            .collect()
    }

    #[test]
    fn shares_must_add_up_to_whole() {
        let mut list = owners(&["1/2", " 1 / 4 ", "2/8"]);
        check_shares(&mut list, false).unwrap();
        assert_eq!(
            list[1].share, "1/4",
            "boşluklar atılır, kesir sadeleştirilmez"
        );
        assert!(
            check_shares(&mut owners(&[]), false).is_ok(),
            "arsa sahibi yoksa denetim yok"
        );
        assert!(check_shares(&mut owners(&["120/480", "360/480"]), false).is_ok());
        assert!(check_shares(&mut owners(&["1"]), false).is_ok());

        let mut single = owners(&[""]);
        check_shares(&mut single, false).unwrap();
        assert_eq!(single[0].share, "1/1", "tek sahibin boş hissesi tamdır");

        let short = check_shares(&mut owners(&["1/2", "1/4"]), false).unwrap_err();
        assert!(short.to_string().contains("3/4"), "{short}");
        let over = check_shares(&mut owners(&["1/2", "2/3"]), false).unwrap_err();
        assert!(over.to_string().contains("7/6"), "{over}");
        for bad in [
            "",
            "0/1",
            "3/2",
            "1/0",
            "a/b",
            "-1/2",
            "1/2/3",
            "0.5",
            "1/2000000000000",
        ] {
            let mut list = owners(&[bad, "1/2"]);
            assert!(
                check_shares(&mut list, false).is_err(),
                "{bad:?} reddedilmeli"
            );
        }
        let huge: Vec<String> = (0..40)
            .map(|i| format!("1/{}", 999_999_999_989u128 - i))
            .collect();
        let refs: Vec<&str> = huge.iter().map(String::as_str).collect();
        assert!(
            check_shares(&mut owners(&refs), false).is_err(),
            "taşma panik değil hata vermeli"
        );
    }

    #[test]
    fn rest_shares_leave_room_for_others() {
        assert!(check_shares(&mut owners(&["1/2"]), true).is_ok());
        assert!(check_shares(&mut owners(&["1/4", "1/4"]), true).is_ok());
        assert!(check_shares(&mut owners(&["1/2", "1/2"]), true).is_err());
        assert!(check_shares(&mut owners(&[""]), true).is_err());
        assert!(check_shares(&mut owners(&[]), true).is_err());
    }

    #[test]
    fn legacy_patch_moves_yibf_into_first_block() {
        let input = |yibf: &str, block: Option<&str>| -> ProjectInput {
            let blocks: Vec<serde_json::Value> = block
                .map(|y| vec![serde_json::json!({ "id": "b1", "name": "", "yibf": y, "inspectionId": "" })])
                .unwrap_or_default();
            serde_json::from_value(serde_json::json!({
                "name": "P", "contractorId": "", "ada": "1", "parsel": "2", "mahalle": "M",
                "street": "S", "status": "uygulama", "yibf": yibf, "blocks": blocks,
            }))
            .unwrap()
        };
        let fields = |f: &[&str]| f.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        let mut p = input("222", Some("111"));
        legacy_block_patch(&mut p, &fields(&["yibf"])).unwrap();
        assert_eq!(
            (p.blocks[0].id.as_str(), p.blocks[0].yibf.as_str()),
            ("b1", "222")
        );
        // Yeni sürüm talebi bloklarla birlikte gelir; dokunulmaz.
        let mut p = input("333", Some("111"));
        legacy_block_patch(&mut p, &fields(&["yibf", "blocks"])).unwrap();
        assert_eq!(p.blocks[0].yibf, "111");
        // Blok yoksa oluşur, boşalan tek blok kalkar.
        let mut p = input("444", None);
        legacy_block_patch(&mut p, &fields(&["yibf"])).unwrap();
        assert_eq!(p.blocks.len(), 1);
        assert_eq!(p.blocks[0].yibf, "444");
        let mut p = input("", Some("111"));
        legacy_block_patch(&mut p, &fields(&["yibf", "inspectionId"])).unwrap();
        assert!(p.blocks.is_empty());
    }

    #[test]
    fn areas_are_normalised() {
        assert_eq!(area("1250", "A").unwrap(), "1250");
        assert_eq!(area("1250.5", "A").unwrap(), "1250,5");
        assert_eq!(area("1.250,75", "A").unwrap(), "1250,75");
        assert_eq!(area("1.250,50", "A").unwrap(), "1250,5");
        assert_eq!(area("80,00", "A").unwrap(), "80");
        assert_eq!(area("12.500", "A").unwrap(), "12500");
        assert_eq!(area(" 0350 ", "A").unwrap(), "350");
        assert_eq!(area("", "A").unwrap(), "");
        for bad in ["12a", "1,234", "1,", ",5", "-3", "1e5", "1234567890"] {
            assert!(area(bad, "A").is_err(), "{bad:?} reddedilmeli");
        }
    }

    #[test]
    fn details_accept_only_known_choices() {
        let ok = ProjectDetails {
            urban_renewal: "var".into(),
            land_status: "tarla".into(),
            building_class: "III-B".into(),
            floors: "08".into(),
            ..Default::default()
        };
        assert_eq!(normalize_details(&ok).unwrap().floors, "8");
        for bad in [
            ProjectDetails {
                urban_renewal: "belki".into(),
                ..Default::default()
            },
            ProjectDetails {
                building_class: "VI-A".into(),
                ..Default::default()
            },
            ProjectDetails {
                floors: "0".into(),
                ..Default::default()
            },
            ProjectDetails {
                floors: "201".into(),
                ..Default::default()
            },
            ProjectDetails {
                flat_heating: "soba".into(),
                ..Default::default()
            },
        ] {
            assert!(normalize_details(&bad).is_err(), "{bad:?} reddedilmeli");
        }
    }
}
