use super::Db;
use crate::db::db_err;
use async_trait::async_trait;
use dosyapi_core::error::{AppError, AppResult};
use dosyapi_core::model::*;
use dosyapi_core::ports::*;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use sqlx::sqlite::SqliteRow;

/// Arsa sahibi ve vekil bilgileri tek şifreli blob olarak tutulur.
#[derive(Serialize, Deserialize, Default)]
struct People {
    owners: Vec<Owner>,
    proxy: Proxy,
    #[serde(default)]
    owners_rest: bool,
}

const PROJECT_SELECT_ALL: &str =
    "SELECT p.*, c.title AS contractor_title, i.name AS inspection_name
     FROM projects p JOIN contractors c ON c.id = p.contractor_id
     LEFT JOIN inspections i ON i.id = p.inspection_id ORDER BY p.created_at DESC";
const PROJECT_SELECT_ONE: &str =
    "SELECT p.*, c.title AS contractor_title, i.name AS inspection_name
     FROM projects p JOIN contractors c ON c.id = p.contractor_id
     LEFT JOIN inspections i ON i.id = p.inspection_id WHERE p.id = ?";

/// Projede yapı denetim firması seçilmemişse sütun NULL'dır.
fn optional_id(id: &str) -> Option<&str> {
    (!id.is_empty()).then_some(id)
}

fn people_ctx(id: &str) -> String {
    format!("projects.people:{id}")
}

fn block_from(r: &SqliteRow) -> AppResult<ProjectBlock> {
    Ok(ProjectBlock {
        id: r.try_get("id").map_err(db_err)?,
        name: r.try_get("name").map_err(db_err)?,
        yibf: r.try_get("yibf").map_err(db_err)?,
        inspection_id: r
            .try_get::<Option<String>, _>("inspection_id")
            .map_err(db_err)?
            .unwrap_or_default(),
    })
}

fn assignment_from(r: &SqliteRow) -> AppResult<AuthorAssignment> {
    Ok(AuthorAssignment {
        job: r.try_get("job").map_err(db_err)?,
        author_id: r.try_get("author_id").map_err(db_err)?,
    })
}

fn author_ctx(field: &str, id: &str) -> String {
    format!("authors.{field}:{id}")
}

impl Db {
    fn project_from(
        &self,
        r: &SqliteRow,
        assignments: Vec<AuthorAssignment>,
        blocks: Vec<ProjectBlock>,
    ) -> AppResult<Project> {
        let details: String = r.try_get("details").map_err(db_err)?;
        let details: ProjectDetails = serde_json::from_str(&details).map_err(AppError::internal)?;
        let id: String = r.try_get("id").map_err(db_err)?;
        let blob: Vec<u8> = r.try_get("people_enc").map_err(db_err)?;
        let plain = self.cipher.decrypt(&people_ctx(&id), &blob)?;
        let people: People = serde_json::from_slice(&plain).map_err(AppError::internal)?;
        let status: String = r.try_get("status").map_err(db_err)?;
        Ok(Project {
            name: r.try_get("name").map_err(db_err)?,
            contractor_id: r.try_get("contractor_id").map_err(db_err)?,
            contractor: r.try_get("contractor_title").map_err(db_err)?,
            yibf: r.try_get("yibf").map_err(db_err)?,
            inspection_id: r
                .try_get::<Option<String>, _>("inspection_id")
                .map_err(db_err)?
                .unwrap_or_default(),
            inspection: r
                .try_get::<Option<String>, _>("inspection_name")
                .map_err(db_err)?
                .unwrap_or_default(),
            ada: r.try_get("ada").map_err(db_err)?,
            parsel: r.try_get("parsel").map_err(db_err)?,
            pafta: r.try_get("pafta").map_err(db_err)?,
            mahalle: r.try_get("mahalle").map_err(db_err)?,
            street: r.try_get("street").map_err(db_err)?,
            province: r.try_get("province").map_err(db_err)?,
            district: r.try_get("district").map_err(db_err)?,
            municipality: r.try_get("municipality").map_err(db_err)?,
            status: ProjectStatus::parse(&status)
                .ok_or_else(|| AppError::internal("geçersiz proje durumu"))?,
            done: r.try_get("done").map_err(db_err)?,
            note: r.try_get("note").map_err(db_err)?,
            photo_at: r.try_get("photo_at").map_err(db_err)?,
            photo_mime: r.try_get("photo_mime").map_err(db_err)?,
            assignments,
            owners: people.owners,
            owners_rest: people.owners_rest,
            proxy: people.proxy,
            blocks,
            details,
            created_at: r.try_get("created_at").map_err(db_err)?,
            updated_at: r.try_get("updated_at").map_err(db_err)?,
            id,
        })
    }

    fn seal_people(&self, project: &Project) -> AppResult<Vec<u8>> {
        let people = serde_json::to_vec(&People {
            owners: project.owners.clone(),
            proxy: project.proxy.clone(),
            owners_rest: project.owners_rest,
        })
        .map_err(AppError::internal)?;
        self.cipher.encrypt(&people_ctx(&project.id), &people)
    }

    async fn blocks(&self, project_id: &str) -> AppResult<Vec<ProjectBlock>> {
        let rows = sqlx::query(
            "SELECT id, name, yibf, inspection_id FROM project_blocks WHERE project_id = ? ORDER BY position",
        )
        .bind(project_id)
        .fetch_all(&self.pool)
        .await
        .map_err(db_err)?;
        rows.iter().map(block_from).collect()
    }

    /// Blokları baştan yazar (aynı işlem içinde, proje satırıyla birlikte).
    async fn write_blocks(
        tx: &mut sqlx::Transaction<'_, sqlx::Sqlite>,
        p: &Project,
    ) -> AppResult<()> {
        sqlx::query("DELETE FROM project_blocks WHERE project_id = ?")
            .bind(&p.id)
            .execute(&mut **tx)
            .await
            .map_err(db_err)?;
        for (position, b) in p.blocks.iter().enumerate() {
            sqlx::query(
                "INSERT INTO project_blocks (project_id, id, position, name, yibf, inspection_id) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(&p.id)
            .bind(&b.id)
            .bind(position as i64)
            .bind(&b.name)
            .bind(&b.yibf)
            .bind(optional_id(&b.inspection_id))
            .execute(&mut **tx)
            .await
            .map_err(db_err)?;
        }
        Ok(())
    }

    fn details_json(p: &Project) -> AppResult<String> {
        serde_json::to_string(&p.details).map_err(AppError::internal)
    }

    async fn assignments(&self, project_id: &str) -> AppResult<Vec<AuthorAssignment>> {
        let rows = sqlx::query(
            "SELECT job, author_id FROM project_authors WHERE project_id = ? ORDER BY position",
        )
        .bind(project_id)
        .fetch_all(&self.pool)
        .await
        .map_err(db_err)?;
        rows.iter().map(assignment_from).collect()
    }

    fn author_from(&self, r: &SqliteRow) -> AppResult<Author> {
        let id: String = r.try_get("id").map_err(db_err)?;
        let tc: Option<Vec<u8>> = r.try_get("tc_enc").map_err(db_err)?;
        let phone: Option<Vec<u8>> = r.try_get("phone_enc").map_err(db_err)?;
        let address: Option<Vec<u8>> = r.try_get("address_enc").map_err(db_err)?;
        Ok(Author {
            tc: self
                .cipher
                .decrypt_text(&author_ctx("tc", &id), tc.as_deref())?,
            first: r.try_get("first").map_err(db_err)?,
            last: r.try_get("last").map_err(db_err)?,
            phone: self
                .cipher
                .decrypt_text(&author_ctx("phone", &id), phone.as_deref())?,
            company: r.try_get("company").map_err(db_err)?,
            jobs: serde_json::from_str(&r.try_get::<String, _>("jobs").map_err(db_err)?)
                .map_err(AppError::internal)?,
            sicil: r.try_get("sicil").map_err(db_err)?,
            address: self
                .cipher
                .decrypt_text(&author_ctx("address", &id), address.as_deref())?,
            id,
        })
    }
}

#[async_trait]
impl ProjectRepo for Db {
    async fn list(&self) -> AppResult<Vec<Project>> {
        let rows = sqlx::query(PROJECT_SELECT_ALL)
            .fetch_all(&self.pool)
            .await
            .map_err(db_err)?;
        let links =
            sqlx::query("SELECT project_id, job, author_id FROM project_authors ORDER BY position")
                .fetch_all(&self.pool)
                .await
                .map_err(db_err)?;
        let block_rows = sqlx::query(
            "SELECT project_id, id, name, yibf, inspection_id FROM project_blocks ORDER BY position",
        )
        .fetch_all(&self.pool)
        .await
        .map_err(db_err)?;
        let mut out = Vec::with_capacity(rows.len());
        for row in &rows {
            let id: String = row.try_get("id").map_err(db_err)?;
            let of_project =
                |l: &&SqliteRow| l.try_get::<String, _>("project_id").is_ok_and(|p| p == id);
            let list = links
                .iter()
                .filter(of_project)
                .map(assignment_from)
                .collect::<AppResult<Vec<_>>>()?;
            let blocks = block_rows
                .iter()
                .filter(of_project)
                .map(block_from)
                .collect::<AppResult<Vec<_>>>()?;
            out.push(self.project_from(row, list, blocks)?);
        }
        Ok(out)
    }

    async fn get(&self, id: &str) -> AppResult<Option<Project>> {
        let row = sqlx::query(PROJECT_SELECT_ONE)
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_err)?;
        match row {
            Some(r) => {
                let list = self.assignments(id).await?;
                let blocks = self.blocks(id).await?;
                Ok(Some(self.project_from(&r, list, blocks)?))
            }
            None => Ok(None),
        }
    }

    async fn insert(&self, p: &Project) -> AppResult<()> {
        let mut tx = self.pool.begin().await.map_err(db_err)?;
        sqlx::query(
            "INSERT INTO projects (id, name, contractor_id, ada, parsel, pafta, mahalle, street, status, done, note, people_enc, created_at, updated_at, yibf, inspection_id, province, district, municipality, details)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&p.id)
        .bind(&p.name)
        .bind(&p.contractor_id)
        .bind(&p.ada)
        .bind(&p.parsel)
        .bind(&p.pafta)
        .bind(&p.mahalle)
        .bind(&p.street)
        .bind(p.status.as_str())
        .bind(p.done)
        .bind(&p.note)
        .bind(self.seal_people(p)?)
        .bind(p.created_at)
        .bind(p.updated_at)
        .bind(&p.yibf)
        .bind(optional_id(&p.inspection_id))
        .bind(&p.province)
        .bind(&p.district)
        .bind(&p.municipality)
        .bind(Self::details_json(p)?)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
        Self::write_blocks(&mut tx, p).await?;
        tx.commit().await.map_err(db_err)
    }

    async fn update(&self, p: &Project) -> AppResult<()> {
        let mut tx = self.pool.begin().await.map_err(db_err)?;
        sqlx::query(
            "UPDATE projects SET name = ?, contractor_id = ?, ada = ?, parsel = ?, pafta = ?, mahalle = ?, street = ?, status = ?,
             done = ?, note = ?, people_enc = ?, updated_at = ?, yibf = ?, inspection_id = ?, province = ?, district = ?,
             municipality = ?, details = ? WHERE id = ?",
        )
        .bind(&p.name)
        .bind(&p.contractor_id)
        .bind(&p.ada)
        .bind(&p.parsel)
        .bind(&p.pafta)
        .bind(&p.mahalle)
        .bind(&p.street)
        .bind(p.status.as_str())
        .bind(p.done)
        .bind(&p.note)
        .bind(self.seal_people(p)?)
        .bind(p.updated_at)
        .bind(&p.yibf)
        .bind(optional_id(&p.inspection_id))
        .bind(&p.province)
        .bind(&p.district)
        .bind(&p.municipality)
        .bind(Self::details_json(p)?)
        .bind(&p.id)
        .execute(&mut *tx)
        .await
        .map_err(db_err)?;
        Self::write_blocks(&mut tx, p).await?;
        tx.commit().await.map_err(db_err)
    }

    async fn set_photo(&self, id: &str, mime: &str, at: Timestamp) -> AppResult<()> {
        sqlx::query("UPDATE projects SET photo_mime = ?, photo_at = ? WHERE id = ?")
            .bind(mime)
            .bind(at)
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    async fn delete(&self, id: &str) -> AppResult<()> {
        sqlx::query("DELETE FROM projects WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    async fn set_authors(&self, id: &str, assignments: &[AuthorAssignment]) -> AppResult<()> {
        let mut tx = self.pool.begin().await.map_err(db_err)?;
        sqlx::query("DELETE FROM project_authors WHERE project_id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(db_err)?;
        for (position, a) in assignments.iter().enumerate() {
            sqlx::query(
                "INSERT INTO project_authors (project_id, job, author_id, position) VALUES (?, ?, ?, ?)",
            )
            .bind(id)
            .bind(&a.job)
            .bind(&a.author_id)
            .bind(position as i64)
            .execute(&mut *tx)
            .await
            .map_err(db_err)?;
        }
        tx.commit().await.map_err(db_err)
    }

    async fn uses_contractor(&self, contractor_id: &str) -> AppResult<bool> {
        let count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM projects WHERE contractor_id = ?")
                .bind(contractor_id)
                .fetch_one(&self.pool)
                .await
                .map_err(db_err)?;
        Ok(count > 0)
    }

    async fn uses_inspection(&self, inspection_id: &str) -> AppResult<bool> {
        let count: i64 = sqlx::query_scalar(
            "SELECT (SELECT COUNT(*) FROM projects WHERE inspection_id = ?1)
                      + (SELECT COUNT(*) FROM project_blocks WHERE inspection_id = ?1)",
        )
        .bind(inspection_id)
        .fetch_one(&self.pool)
        .await
        .map_err(db_err)?;
        Ok(count > 0)
    }
}

#[async_trait]
impl AuthorRepo for Db {
    async fn list(&self) -> AppResult<Vec<Author>> {
        let rows = sqlx::query("SELECT * FROM authors ORDER BY first, last")
            .fetch_all(&self.pool)
            .await
            .map_err(db_err)?;
        rows.iter().map(|r| self.author_from(r)).collect()
    }

    async fn get(&self, id: &str) -> AppResult<Option<Author>> {
        let row = sqlx::query("SELECT * FROM authors WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_err)?;
        row.as_ref().map(|r| self.author_from(r)).transpose()
    }

    async fn insert(&self, a: &Author) -> AppResult<()> {
        sqlx::query(
            "INSERT INTO authors (id, tc_enc, first, last, phone_enc, company, jobs, sicil, address_enc)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&a.id)
        .bind(self.cipher.encrypt_text(&author_ctx("tc", &a.id), &a.tc)?)
        .bind(&a.first)
        .bind(&a.last)
        .bind(self.cipher.encrypt_text(&author_ctx("phone", &a.id), &a.phone)?)
        .bind(&a.company)
        .bind(serde_json::to_string(&a.jobs).map_err(AppError::internal)?)
        .bind(&a.sicil)
        .bind(self.cipher.encrypt_text(&author_ctx("address", &a.id), &a.address)?)
        .execute(&self.pool)
        .await
        .map_err(db_err)?;
        Ok(())
    }

    async fn update(&self, a: &Author) -> AppResult<()> {
        sqlx::query(
            "UPDATE authors SET tc_enc = ?, first = ?, last = ?, phone_enc = ?, company = ?, jobs = ?, sicil = ?, address_enc = ?
             WHERE id = ?",
        )
        .bind(self.cipher.encrypt_text(&author_ctx("tc", &a.id), &a.tc)?)
        .bind(&a.first)
        .bind(&a.last)
        .bind(self.cipher.encrypt_text(&author_ctx("phone", &a.id), &a.phone)?)
        .bind(&a.company)
        .bind(serde_json::to_string(&a.jobs).map_err(AppError::internal)?)
        .bind(&a.sicil)
        .bind(self.cipher.encrypt_text(&author_ctx("address", &a.id), &a.address)?)
        .bind(&a.id)
        .execute(&self.pool)
        .await
        .map_err(db_err)?;
        Ok(())
    }

    async fn delete(&self, id: &str) -> AppResult<()> {
        sqlx::query("DELETE FROM authors WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }
}

fn contractor_ctx(id: &str) -> String {
    format!("contractors.owner_tc:{id}")
}

fn contractor_phone_ctx(id: &str) -> String {
    format!("contractors.phone:{id}")
}

fn inspection_ctx(id: &str) -> String {
    format!("inspections.people:{id}")
}

impl Db {
    fn contractor_from(&self, r: &SqliteRow) -> AppResult<Contractor> {
        let id: String = r.try_get("id").map_err(db_err)?;
        let owner_tc: Option<Vec<u8>> = r.try_get("owner_tc_enc").map_err(db_err)?;
        let phone: Option<Vec<u8>> = r.try_get("phone_enc").map_err(db_err)?;
        Ok(Contractor {
            title: r.try_get("title").map_err(db_err)?,
            owner: r.try_get("owner").map_err(db_err)?,
            owner_tc: self
                .cipher
                .decrypt_text(&contractor_ctx(&id), owner_tc.as_deref())?,
            phone: self
                .cipher
                .decrypt_text(&contractor_phone_ctx(&id), phone.as_deref())?,
            licence: r.try_get("licence").map_err(db_err)?,
            rank: r.try_get("rank").map_err(db_err)?,
            address: r.try_get("address").map_err(db_err)?,
            id,
        })
    }

    fn inspection_from(&self, r: &SqliteRow) -> AppResult<Inspection> {
        let id: String = r.try_get("id").map_err(db_err)?;
        let blob: Vec<u8> = r.try_get("people_enc").map_err(db_err)?;
        let plain = self.cipher.decrypt(&inspection_ctx(&id), &blob)?;
        Ok(Inspection {
            name: r.try_get("name").map_err(db_err)?,
            phone: r.try_get("phone").map_err(db_err)?,
            inspectors: serde_json::from_slice(&plain).map_err(AppError::internal)?,
            id,
        })
    }

    fn seal_inspectors(&self, i: &Inspection) -> AppResult<Vec<u8>> {
        let plain = serde_json::to_vec(&i.inspectors).map_err(AppError::internal)?;
        self.cipher.encrypt(&inspection_ctx(&i.id), &plain)
    }
}

#[async_trait]
impl ContractorRepo for Db {
    async fn list(&self) -> AppResult<Vec<Contractor>> {
        let rows = sqlx::query("SELECT * FROM contractors ORDER BY title")
            .fetch_all(&self.pool)
            .await
            .map_err(db_err)?;
        rows.iter().map(|r| self.contractor_from(r)).collect()
    }

    async fn get(&self, id: &str) -> AppResult<Option<Contractor>> {
        let row = sqlx::query("SELECT * FROM contractors WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_err)?;
        row.as_ref().map(|r| self.contractor_from(r)).transpose()
    }

    async fn insert(&self, c: &Contractor) -> AppResult<()> {
        sqlx::query("INSERT INTO contractors (id, title, owner, owner_tc_enc, licence, rank, address, phone_enc) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&c.id)
            .bind(&c.title)
            .bind(&c.owner)
            .bind(self.cipher.encrypt_text(&contractor_ctx(&c.id), &c.owner_tc)?)
            .bind(&c.licence)
            .bind(&c.rank)
            .bind(&c.address)
            .bind(self.cipher.encrypt_text(&contractor_phone_ctx(&c.id), &c.phone)?)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    async fn update(&self, c: &Contractor) -> AppResult<()> {
        sqlx::query("UPDATE contractors SET title = ?, owner = ?, owner_tc_enc = ?, licence = ?, rank = ?, address = ?, phone_enc = ? WHERE id = ?")
            .bind(&c.title)
            .bind(&c.owner)
            .bind(self.cipher.encrypt_text(&contractor_ctx(&c.id), &c.owner_tc)?)
            .bind(&c.licence)
            .bind(&c.rank)
            .bind(&c.address)
            .bind(self.cipher.encrypt_text(&contractor_phone_ctx(&c.id), &c.phone)?)
            .bind(&c.id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    async fn delete(&self, id: &str) -> AppResult<()> {
        sqlx::query("DELETE FROM contractors WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }
}

#[async_trait]
impl InspectionRepo for Db {
    async fn list(&self) -> AppResult<Vec<Inspection>> {
        let rows = sqlx::query("SELECT * FROM inspections ORDER BY name")
            .fetch_all(&self.pool)
            .await
            .map_err(db_err)?;
        rows.iter().map(|r| self.inspection_from(r)).collect()
    }

    async fn get(&self, id: &str) -> AppResult<Option<Inspection>> {
        let row = sqlx::query("SELECT * FROM inspections WHERE id = ?")
            .bind(id)
            .fetch_optional(&self.pool)
            .await
            .map_err(db_err)?;
        row.as_ref().map(|r| self.inspection_from(r)).transpose()
    }

    async fn insert(&self, i: &Inspection) -> AppResult<()> {
        sqlx::query("INSERT INTO inspections (id, name, phone, people_enc) VALUES (?, ?, ?, ?)")
            .bind(&i.id)
            .bind(&i.name)
            .bind(&i.phone)
            .bind(self.seal_inspectors(i)?)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    async fn update(&self, i: &Inspection) -> AppResult<()> {
        sqlx::query("UPDATE inspections SET name = ?, phone = ?, people_enc = ? WHERE id = ?")
            .bind(&i.name)
            .bind(&i.phone)
            .bind(self.seal_inspectors(i)?)
            .bind(&i.id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }

    async fn delete(&self, id: &str) -> AppResult<()> {
        sqlx::query("DELETE FROM inspections WHERE id = ?")
            .bind(id)
            .execute(&self.pool)
            .await
            .map_err(db_err)?;
        Ok(())
    }
}
