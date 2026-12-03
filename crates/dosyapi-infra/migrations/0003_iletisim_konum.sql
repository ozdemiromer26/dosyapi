-- v0.1.3: müteahhit telefonu (şifreli) ve projede il, ilçe, belediye.
-- Yayımlanmış göç dosyaları değiştirilmez; her şema değişikliği yeni bir dosyadır.

ALTER TABLE contractors ADD COLUMN phone_enc BLOB;

ALTER TABLE projects ADD COLUMN province TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN district TEXT NOT NULL DEFAULT '';
ALTER TABLE projects ADD COLUMN municipality TEXT NOT NULL DEFAULT '';
