-- v0.1.5: küme yapılı projeler (blok başına YİBF ve yapı denetim firması) ve proje özellikleri.
-- Yayımlanmış göç dosyaları değiştirilmez; her şema değişikliği yeni bir dosyadır.

CREATE TABLE project_blocks (
    project_id    TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    id            TEXT NOT NULL,
    position      INTEGER NOT NULL DEFAULT 0,
    name          TEXT NOT NULL DEFAULT '',
    yibf          TEXT NOT NULL DEFAULT '',
    inspection_id TEXT REFERENCES inspections (id) ON DELETE RESTRICT,
    PRIMARY KEY (project_id, id)
);
CREATE INDEX project_blocks_inspection ON project_blocks (inspection_id);

-- Var olan tek YİBF / tek firma bilgisi projenin ilk bloğu olur. projects.yibf ve
-- projects.inspection_id ilk bloğun kopyası olarak kalır (eski sürüme dönüşte de okunur).
INSERT INTO project_blocks (project_id, id, position, name, yibf, inspection_id)
SELECT id, lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-'
           || substr('89ab', 1 + (abs(random()) % 4), 1) || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
       0, '', yibf, inspection_id
FROM projects
WHERE yibf <> '' OR inspection_id IS NOT NULL;

-- Kentsel dönüşüm, arsa/inşaat alanı, arsa ve yıkım durumu, yapı sınıfı, kat adedi, imar durumu, ısınma.
ALTER TABLE projects ADD COLUMN details TEXT NOT NULL DEFAULT '{}';
