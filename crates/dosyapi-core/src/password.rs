//! Parola politikası. Prototipteki 4 karakter sınırı üretimde yeterli değil.

use crate::error::{AppError, AppResult};

/// Kullanıcı hesapları için en kısa uzunluk. Kısa parolanın tahmin edilebilirliğini zxcvbn
/// denetimi ve kademeli hesap kilidi karşılar.
pub const MIN_LEN: usize = 8;
/// Sistem Paneli (master) şifresi tüm sistemi yönetir; daha uzun olmalı.
pub const MASTER_MIN_LEN: usize = 12;
pub const MAX_LEN: usize = 128;

/// Kullanıcı hesabı parolası: en az 8 karakter ve tahmin edilmesi zor. `context` parolada
/// kullanılmaması gereken kişisel bilgilerdir (e-posta, ad).
/// zxcvbn tam 8 karakteri en çok 2 puan sayar (≈10⁸ deneme); hesaplarda 2 yeter. Yaygın ve
/// kişisel bilgi içeren parolalar (0–1 puan) yine reddedilir; çevrimiçi denemeyi kademeli
/// hesap kilidi durdurur.
pub fn check(password: &str, context: &[&str]) -> AppResult<()> {
    check_min(password, context, MIN_LEN, 2)
}

/// Sistem Paneli (master) şifresi: en az 12 karakter.
pub fn check_master(password: &str, context: &[&str]) -> AppResult<()> {
    check_min(password, context, MASTER_MIN_LEN, 3)
}

fn check_min(password: &str, context: &[&str], min: usize, score: u8) -> AppResult<()> {
    let len = password.chars().count();
    if len < min {
        return Err(AppError::validation(format!(
            "Şifre en az {min} karakter olmalı."
        )));
    }
    if len > MAX_LEN {
        return Err(AppError::validation(format!(
            "Şifre en fazla {MAX_LEN} karakter olabilir."
        )));
    }
    let estimate = zxcvbn::zxcvbn(password, context);
    if (estimate.score() as u8) < score {
        return Err(AppError::validation(
            "Şifre kolay tahmin edilebilir. Daha uzun ve kişisel bilgi içermeyen bir şifre seçin.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{check, check_master};

    #[test]
    fn rejects_weak_and_personal() {
        assert!(check("1234", &[]).is_err());
        assert!(check("password1234", &[]).is_err());
        assert!(check("yonetici@yapi.com", &["yonetici@yapi.com"]).is_err());
        assert!(check("Kirmizi-Vinc-73-Sarp-Kaya", &[]).is_ok());
    }

    #[test]
    fn account_needs_eight_master_twelve() {
        assert!(check("Vx7#qLm2", &[]).is_ok());
        assert!(check("Vx7#qLm", &[]).is_err());
        assert!(check("12345678", &[]).is_err());
        assert!(check("password1", &[]).is_err());
        assert!(check("ahmet123", &["ahmet@yapi.com", "Ahmet"]).is_err());
        assert!(check_master("Vx7#qLm2", &[]).is_err());
        assert!(check_master("Vx7#qLm2-Pr9!", &[]).is_ok());
    }
}
