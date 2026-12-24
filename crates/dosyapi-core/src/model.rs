//! Alan modeli. `*Input` türleri dış dünyadan gelen veridir ve
//! `deny_unknown_fields` ile toplu atama (mass assignment) saldırılarını keser.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub type Id = String;
/// Unix zamanı (saniye).
pub type Timestamp = i64;

pub fn new_id() -> Id {
    uuid::Uuid::new_v4().to_string()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AccessMode {
    Edit,
    Approve,
    Read,
    None,
}

impl AccessMode {
    pub fn can_read(self) -> bool {
        self != Self::None
    }
    pub fn can_write(self) -> bool {
        matches!(self, Self::Edit | Self::Approve)
    }
    pub fn is_direct(self) -> bool {
        self == Self::Edit
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Permissions {
    pub projects: AccessMode,
    pub records: AccessMode,
    pub company: bool,
    pub users: bool,
    pub approve: bool,
    pub tasks: bool,
    pub files: bool,
    #[serde(default)]
    pub templates: bool,
    /// Bu rolün yönetebileceği alt rollerin kimlikleri.
    #[serde(default)]
    pub manage: Vec<Id>,
}

impl Permissions {
    pub fn top() -> Self {
        Self {
            projects: AccessMode::Edit,
            records: AccessMode::Edit,
            company: true,
            users: true,
            approve: true,
            tasks: true,
            files: true,
            templates: true,
            manage: vec![],
        }
    }
    pub fn minimal() -> Self {
        Self {
            projects: AccessMode::Read,
            records: AccessMode::None,
            company: false,
            users: false,
            approve: false,
            tasks: false,
            files: false,
            templates: false,
            manage: vec![],
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Role {
    pub id: Id,
    pub name: String,
    pub level: i64,
    pub perms: Permissions,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum UserStatus {
    Pending,
    Active,
}

impl UserStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pending => "pending",
            Self::Active => "active",
        }
    }
}

#[derive(Clone, Debug)]
pub struct User {
    pub id: Id,
    pub name: String,
    pub email: String,
    pub phone: String,
    pub password_hash: String,
    pub role_id: Option<Id>,
    pub status: UserStatus,
    pub must_change_password: bool,
    pub totp_secret: Option<String>,
    pub totp_enabled: bool,
    pub failed_logins: i64,
    pub lock_reason: LockReason,
    /// Kilidin bittiği an; kilit varken `None` süresiz demektir.
    pub locked_until: Option<Timestamp>,
    pub notice_accepted_at: Option<Timestamp>,
    pub created_at: Timestamp,
}

/// Hesap kilidinin kaynağı.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum LockReason {
    None,
    /// Art arda hatalı şifre girişi.
    Auto,
    /// Sistem panelinden verilen yasak.
    Master,
}

impl LockReason {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::None => "",
            Self::Auto => "auto",
            Self::Master => "master",
        }
    }
    pub fn parse(s: &str) -> Self {
        match s {
            "auto" => Self::Auto,
            "master" => Self::Master,
            _ => Self::None,
        }
    }
}

impl User {
    /// Kilit şu an geçerli mi? Süreli kilit süresi dolunca kendiliğinden kalkar.
    pub fn lock_active(&self, now: Timestamp) -> bool {
        self.lock_reason != LockReason::None && self.locked_until.is_none_or(|u| u > now)
    }
}

/// Kimliği doğrulanmış kullanıcı ve o anki rolü. Yetki kararlarının tek girdisi.
#[derive(Clone, Debug)]
pub struct Actor {
    pub user_id: Id,
    pub name: String,
    pub email: String,
    pub role: Role,
    pub must_change_password: bool,
    pub totp_enabled: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionKind {
    User,
    Master,
}

impl SessionKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::User => "user",
            Self::Master => "master",
        }
    }
}

#[derive(Clone, Debug)]
pub struct Session {
    pub token_hash: Vec<u8>,
    pub kind: SessionKind,
    pub user_id: Option<Id>,
    pub created_at: Timestamp,
    pub last_seen_at: Timestamp,
    pub expires_at: Timestamp,
    pub idle_seconds: i64,
    pub persistent: bool,
    pub ip: String,
    pub user_agent: String,
}

/// İstek bağlamı: denetim kaydı ve hız sınırı için.
#[derive(Clone, Debug, Default)]
pub struct RequestMeta {
    pub ip: String,
    pub user_agent: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ProjectStatus {
    Etut,
    Uygulama,
    Denetim,
    Belediye,
    Mimari,
    Tumproje,
    Ruhsat,
    Iskan,
}

impl ProjectStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Etut => "etut",
            Self::Uygulama => "uygulama",
            Self::Denetim => "denetim",
            Self::Belediye => "belediye",
            Self::Mimari => "mimari",
            Self::Tumproje => "tumproje",
            Self::Ruhsat => "ruhsat",
            Self::Iskan => "iskan",
        }
    }
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "etut" => Self::Etut,
            "uygulama" => Self::Uygulama,
            "denetim" => Self::Denetim,
            "belediye" => Self::Belediye,
            "mimari" => Self::Mimari,
            "tumproje" => Self::Tumproje,
            "ruhsat" => Self::Ruhsat,
            "iskan" => Self::Iskan,
            _ => return None,
        })
    }
    pub fn is_done(self) -> bool {
        self == Self::Iskan
    }
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Owner {
    #[serde(default)]
    pub id: Id,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub tc: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub share: String,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Proxy {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub tc: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub address: String,
}

/// Küme yapılı projede bir blok: kendi YİBF numarası ve yapı denetim firması olur. Tek yapılı
/// projede tek satırdır (adı boş kalabilir). İkisi de sonradan girilebilir.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectBlock {
    #[serde(default)]
    pub id: Id,
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub yibf: String,
    #[serde(default)]
    pub inspection_id: Id,
}

/// Projenin isteğe bağlı nitelikleri. Seçmeli alanlar sabit değerlerden birini alır; boş değer
/// "girilmedi" demektir. Alanlar tek JSON olarak saklanır; yenisi eklenirse eski kayıtta boş gelir.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, default)]
pub struct ProjectDetails {
    /// "var" | "yok"
    pub urban_renewal: String,
    /// m², virgüllü ondalık (ör. 1250,5)
    pub land_area: String,
    pub building_area: String,
    /// "arsa" | "bina" (arsa üstü bina) | "tarla"
    pub land_status: String,
    /// "gerekmiyor" | "yikilacak" | "ruhsat" | "yikildi"
    pub demolition: String,
    /// I-A … V-D
    pub building_class: String,
    pub floors: String,
    pub zoning: String,
    /// "petek" | "yerden"
    pub flat_heating: String,
    /// "kombi" | "merkezi" | "diger"
    pub building_heating: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: Id,
    pub name: String,
    pub contractor_id: Id,
    /// Görüntüleme için müteahhidin güncel unvanı (kayıttan okunur, saklanmaz).
    pub contractor: String,
    /// Yapı İzin Bilgi Formu numarası.
    pub yibf: String,
    /// Yapı denetim firması; boşsa atanmamış.
    pub inspection_id: Id,
    /// Görüntüleme için firmanın güncel adı (kayıttan okunur, saklanmaz).
    pub inspection: String,
    pub ada: String,
    pub parsel: String,
    pub pafta: String,
    pub mahalle: String,
    pub street: String,
    /// İl, ilçe ve belediye (yapının bulunduğu yer).
    pub province: String,
    pub district: String,
    pub municipality: String,
    pub status: ProjectStatus,
    pub done: bool,
    pub note: String,
    /// Fotoğrafın yüklendiği an; 0 ise fotoğraf yok. İstemci adresi buna göre tazeler.
    pub photo_at: Timestamp,
    #[serde(skip)]
    pub photo_mime: String,
    /// Meslek bazlı müellif atamaları (meslek başına bir müellif).
    pub assignments: Vec<AuthorAssignment>,
    pub owners: Vec<Owner>,
    /// Arsa sahiplerinin hisseleri 1/1'e tamamlanmıyorsa kalan pay "diğer hissedarlar"ındır.
    pub owners_rest: bool,
    pub proxy: Proxy,
    /// Bloklar; ilk bloğun YİBF ve yapı denetim bilgisi yukarıdaki alanlara da yazılır.
    pub blocks: Vec<ProjectBlock>,
    pub details: ProjectDetails,
    pub created_at: Timestamp,
    pub updated_at: Timestamp,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ProjectInput {
    pub name: String,
    pub contractor_id: Id,
    pub ada: String,
    pub parsel: String,
    #[serde(default)]
    pub pafta: String,
    pub mahalle: String,
    pub street: String,
    pub status: ProjectStatus,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub owners: Vec<Owner>,
    #[serde(default)]
    pub proxy: Proxy,
    #[serde(default)]
    pub yibf: String,
    #[serde(default)]
    pub inspection_id: Id,
    #[serde(default)]
    pub province: String,
    #[serde(default)]
    pub district: String,
    #[serde(default)]
    pub municipality: String,
    #[serde(default)]
    pub owners_rest: bool,
    #[serde(default)]
    pub blocks: Vec<ProjectBlock>,
    #[serde(default)]
    pub details: ProjectDetails,
}

impl Project {
    pub fn input(&self) -> ProjectInput {
        ProjectInput {
            name: self.name.clone(),
            contractor_id: self.contractor_id.clone(),
            ada: self.ada.clone(),
            parsel: self.parsel.clone(),
            pafta: self.pafta.clone(),
            mahalle: self.mahalle.clone(),
            street: self.street.clone(),
            status: self.status,
            note: self.note.clone(),
            owners: self.owners.clone(),
            proxy: self.proxy.clone(),
            yibf: self.yibf.clone(),
            inspection_id: self.inspection_id.clone(),
            province: self.province.clone(),
            district: self.district.clone(),
            municipality: self.municipality.clone(),
            owners_rest: self.owners_rest,
            blocks: self.blocks.clone(),
            details: self.details.clone(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Author {
    pub id: Id,
    pub tc: String,
    pub first: String,
    pub last: String,
    pub phone: String,
    pub company: String,
    /// Bir müellifin birden çok mesleği olabilir (ör. mimar ve şehir plancısı).
    pub jobs: Vec<String>,
    pub sicil: String,
    pub address: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuthorInput {
    #[serde(default)]
    pub tc: String,
    pub first: String,
    #[serde(default)]
    pub last: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub company: String,
    pub jobs: Vec<String>,
    #[serde(default)]
    pub sicil: String,
    #[serde(default)]
    pub address: String,
}

/// Projede bir mesleğe atanmış müellif.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthorAssignment {
    pub job: String,
    pub author_id: Id,
}

impl Author {
    pub fn input(&self) -> AuthorInput {
        AuthorInput {
            tc: self.tc.clone(),
            first: self.first.clone(),
            last: self.last.clone(),
            phone: self.phone.clone(),
            company: self.company.clone(),
            jobs: self.jobs.clone(),
            sicil: self.sicil.clone(),
            address: self.address.clone(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Contractor {
    pub id: Id,
    pub title: String,
    pub owner: String,
    /// Yetkilinin TC kimlik no'su (diskte şifreli).
    pub owner_tc: String,
    /// Firma telefonu (diskte şifreli).
    pub phone: String,
    pub licence: String,
    pub rank: String,
    pub address: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ContractorInput {
    pub title: String,
    #[serde(default)]
    pub owner: String,
    #[serde(default)]
    pub owner_tc: String,
    #[serde(default)]
    pub licence: String,
    #[serde(default)]
    pub rank: String,
    #[serde(default)]
    pub address: String,
    #[serde(default)]
    pub phone: String,
}

impl Contractor {
    pub fn input(&self) -> ContractorInput {
        ContractorInput {
            title: self.title.clone(),
            owner: self.owner.clone(),
            owner_tc: self.owner_tc.clone(),
            phone: self.phone.clone(),
            licence: self.licence.clone(),
            rank: self.rank.clone(),
            address: self.address.clone(),
        }
    }
}

/// Yapı denetim firmasında görevli denetçi.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Inspector {
    #[serde(default)]
    pub name: String,
    #[serde(default)]
    pub tc: String,
}

/// Yapı denetim firması; projeye seçilir.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspection {
    pub id: Id,
    pub name: String,
    pub phone: String,
    pub inspectors: Vec<Inspector>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InspectionInput {
    pub name: String,
    #[serde(default)]
    pub phone: String,
    #[serde(default)]
    pub inspectors: Vec<Inspector>,
}

impl Inspection {
    pub fn input(&self) -> InspectionInput {
        InspectionInput {
            name: self.name.clone(),
            phone: self.phone.clone(),
            inspectors: self.inspectors.clone(),
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: Id,
    pub title: String,
    pub assignee: Id,
    pub by: Id,
    pub due: String,
    pub done: bool,
    pub project_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TaskInput {
    pub title: String,
    pub assignee: Id,
    #[serde(default)]
    pub due: String,
    #[serde(default)]
    pub project_id: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Todo {
    pub id: Id,
    pub user_id: Id,
    pub text: String,
    pub done: bool,
}

/// İki kullanıcı arasındaki konuşma; `user_a < user_b` sıralıdır.
#[derive(Clone, Debug)]
pub struct Conversation {
    pub id: Id,
    pub user_a: Id,
    pub user_b: Id,
    pub created_at: Timestamp,
    pub a_read_seq: i64,
    pub b_read_seq: i64,
}

impl Conversation {
    pub fn has(&self, user_id: &str) -> bool {
        self.user_a == user_id || self.user_b == user_id
    }
    pub fn other(&self, user_id: &str) -> &str {
        if self.user_a == user_id {
            &self.user_b
        } else {
            &self.user_a
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: Id,
    pub seq: i64,
    pub conversation_id: Id,
    pub sender_id: Id,
    pub body: String,
    pub created_at: Timestamp,
}

/// Konuşma listesindeki satır: karşı taraf, son mesaj ve okunmamış sayısı.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConversationView {
    pub id: Id,
    pub other_id: Id,
    pub last_at: Timestamp,
    pub last_body: String,
    pub last_from_me: bool,
    pub unread: i64,
}

/// Kullanıcının bir projeye düştüğü kişisel not. Yalnızca sahibi okur ve yazar.
#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ProjectNote {
    pub body: String,
    pub updated_at: Timestamp,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DocType {
    pub id: Id,
    pub name: String,
    pub required: bool,
    /// Kabul edilen uzantılar (küçük harf, noktasız). Boşsa tehlikeli olmayan her tür kabul edilir.
    pub extensions: Vec<String>,
    pub multi: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DocTypeInput {
    pub name: String,
    #[serde(default)]
    pub required: bool,
    #[serde(default)]
    pub extensions: Vec<String>,
    #[serde(default)]
    pub multi: bool,
}

/// Meslek. `required` kapalıysa proje için müellif ataması zorunlu değildir.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profession {
    pub name: String,
    pub required: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileState {
    Active,
    Pending,
}

impl FileState {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Active => "active",
            Self::Pending => "pending",
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredFile {
    pub id: Id,
    pub project_id: Id,
    pub doc_type_id: Option<Id>,
    pub name: String,
    pub size: i64,
    pub mime: String,
    pub sha256: String,
    pub by: String,
    pub by_id: Id,
    pub at: Timestamp,
    pub state: FileState,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum PendingKind {
    Create,
    Update,
    Delete,
    UserApprove,
    UserDelete,
}

impl PendingKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Create => "create",
            Self::Update => "update",
            Self::Delete => "delete",
            Self::UserApprove => "user-approve",
            Self::UserDelete => "user-delete",
        }
    }
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "create" => Self::Create,
            "update" => Self::Update,
            "delete" => Self::Delete,
            "user-approve" => Self::UserApprove,
            "user-delete" => Self::UserDelete,
            _ => return None,
        })
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Entity {
    Project,
    Author,
    Contractor,
    Inspection,
    User,
}

impl Entity {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Project => "project",
            Self::Author => "author",
            Self::Contractor => "contractor",
            Self::Inspection => "inspection",
            Self::User => "user",
        }
    }
    pub fn parse(value: &str) -> Option<Self> {
        Some(match value {
            "project" => Self::Project,
            "author" => Self::Author,
            "contractor" => Self::Contractor,
            "inspection" => Self::Inspection,
            "user" => Self::User,
            _ => return None,
        })
    }
}

/// Onay bekleyen düzenlemede yalnızca değişen alanlar uygulanır. `base`, bu alanların
/// talep açıldığı andaki özetidir: onay anında kayıt farklıysa talep çakışma verir.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FieldPatch {
    pub fields: Vec<String>,
    pub base: String,
}

/// Onay bekleyen değişikliğin içeriği. Onaylandığında yeniden doğrulanarak uygulanır.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum PendingPayload {
    ProjectCreate {
        id: Id,
        input: ProjectInput,
    },
    ProjectUpdate {
        id: Id,
        input: ProjectInput,
        patch: FieldPatch,
    },
    ProjectDelete {
        id: Id,
    },
    AuthorCreate {
        id: Id,
        input: AuthorInput,
    },
    AuthorUpdate {
        id: Id,
        input: AuthorInput,
        patch: FieldPatch,
    },
    AuthorDelete {
        id: Id,
    },
    ContractorCreate {
        id: Id,
        input: ContractorInput,
    },
    ContractorUpdate {
        id: Id,
        input: ContractorInput,
        patch: FieldPatch,
    },
    ContractorDelete {
        id: Id,
    },
    InspectionCreate {
        id: Id,
        input: InspectionInput,
    },
    InspectionUpdate {
        id: Id,
        input: InspectionInput,
        patch: FieldPatch,
    },
    InspectionDelete {
        id: Id,
    },
    FileAdd {
        id: Id,
        file_id: Id,
        replace: bool,
    },
    FileRemove {
        id: Id,
        file_id: Id,
    },
    ProjectAuthor {
        id: Id,
        job: String,
        author_id: String,
    },
    UserApprove {
        id: Id,
    },
    UserDelete {
        id: Id,
    },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pending {
    pub id: Id,
    pub kind: PendingKind,
    pub entity: Entity,
    pub payload: PendingPayload,
    pub title: String,
    pub detail: String,
    pub by: String,
    pub by_id: Id,
    pub when: Timestamp,
    pub min_level: i64,
    pub target_level: Option<i64>,
    pub doc_key: Option<Id>,
    pub file_name: Option<String>,
}

/// Sonuçlanmış talep: talep eden "Gönderilen onaylar"da durumunu ve karar vereni görür.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RequestOutcome {
    pub id: Id,
    #[serde(skip)]
    pub by_id: Id,
    pub kind: PendingKind,
    pub entity: Entity,
    pub title: String,
    pub detail: String,
    pub sent_at: Timestamp,
    pub decided_at: Timestamp,
    pub decider: String,
    pub approved: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: Id,
    pub text: String,
    pub when: Timestamp,
    pub ok: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Margins {
    pub t: f64,
    pub r: f64,
    pub b: f64,
    pub l: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Template {
    #[serde(default)]
    pub id: Id,
    pub name: String,
    pub contexts: Vec<String>,
    pub size: String,
    pub orient: String,
    pub margins: Margins,
    pub font: String,
    pub font_size: f64,
    pub page_no: bool,
    pub page_no_pos: String,
    /// Paragraftan sonraki boşluk (pt). Yoksa arayüz varsayılanı (6 pt) kullanılır;
    /// v0.1.3 öncesi kayıtlarda alan bulunmaz.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub para_after: Option<f64>,
    #[serde(default)]
    pub header: String,
    #[serde(default)]
    pub body: String,
    #[serde(default)]
    pub footer: String,
    #[serde(default)]
    pub updated: Timestamp,
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Company {
    pub name: String,
    pub desc: String,
    pub has_logo: bool,
}

/// Şirketin ana rengi.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Palette {
    pub pri: String,
}

impl Default for Palette {
    fn default() -> Self {
        Self {
            pri: "#1E4FD8".into(),
        }
    }
}

/// `docs` alanının istemcideki biçimi: belge türü kimliği → dosya listesi.
pub type ProjectDocs = BTreeMap<Id, Vec<StoredFile>>;

/// Denetim kaydı. Hassas içerik yazılmaz; yalnızca kimlik ve eylem.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditEvent {
    pub actor_kind: String,
    pub actor_id: String,
    pub action: String,
    pub target: String,
    pub ip: String,
    pub detail: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditRecord {
    pub seq: i64,
    pub at: Timestamp,
    pub actor_kind: String,
    pub actor_id: String,
    pub action: String,
    pub target: String,
    pub ip: String,
    pub detail: String,
    pub hash: String,
}

/// Kayıttaki TC / vergi numaraları; yeni yazılan numaranın denetiminde eskiyle karşılaştırılır.
impl ProjectInput {
    pub fn tcs(&self) -> Vec<&str> {
        let owners = self.owners.iter().map(|o| o.tc.as_str());
        owners.chain([self.proxy.tc.as_str()]).collect()
    }
}

impl AuthorInput {
    pub fn tcs(&self) -> Vec<&str> {
        vec![&self.tc]
    }
}

impl ContractorInput {
    pub fn tcs(&self) -> Vec<&str> {
        vec![&self.owner_tc]
    }
}

impl InspectionInput {
    pub fn tcs(&self) -> Vec<&str> {
        self.inspectors.iter().map(|p| p.tc.as_str()).collect()
    }
}
