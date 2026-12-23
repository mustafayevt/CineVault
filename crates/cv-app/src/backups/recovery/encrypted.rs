//! Optional password-protected local transfers. A version fixes the KDF parameters. The
//! entire payload is authenticated before any plaintext is written. Cap memory explicitly.
use super::*;
use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::{
    XChaCha20Poly1305, XNonce,
    aead::{AeadInPlace, KeyInit},
};
use std::io::Write;

const MAGIC: &[u8; 8] = b"CVBACK01";
const HEADER: usize = MAGIC.len() + 16 + 24;
const MAX_ENCRYPTED: u64 = 256 * 1024 * 1024;
const TAG: u64 = 16;

fn cipher(password: &[u8], header: &[u8]) -> Result<XChaCha20Poly1305> {
    if !(12..=4096).contains(&password.len()) {
        return Err(Invalid("Use a passphrase of 12 to 4096 bytes."));
    }
    let params =
        Params::new(65536, 3, 1, Some(32)).map_err(|_| Invalid("Invalid backup parameters."))?;
    let mut key = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password, &header[8..24], &mut key)
        .map_err(|_| Invalid("Could not derive the backup key."))?;
    Ok(XChaCha20Poly1305::new((&key).into()))
}

fn read_payload(input: &mut File, max: u64) -> Result<Vec<u8>> {
    let mut data = Vec::new();
    input.take(max + 1).read_to_end(&mut data)?;
    if data.len() as u64 > max {
        return Err(Invalid(
            "Encrypted transfer supports backups up to 256 MiB.",
        ));
    }
    Ok(data)
}

impl Recovery<'_> {
    /// Exports one existing snapshot. Never overwrites another file.
    pub fn export(&self, name: &str, output: &Path, password: &[u8]) -> Result<()> {
        let path = self.selected(name)?;
        check_file(&path, MAX_ENCRYPTED)?;
        self.drill(&path, false)?;
        let mut bytes = read_payload(&mut File::open(path)?, MAX_ENCRYPTED)?;
        let mut header = [0u8; HEADER];
        header[..8].copy_from_slice(MAGIC);
        getrandom::fill(&mut header[8..])
            .map_err(|_| Invalid("Secure random generator unavailable."))?;
        cipher(password, &header)?
            .encrypt_in_place(XNonce::from_slice(&header[24..]), &header, &mut bytes)
            .map_err(|_| Invalid("Could not encrypt the snapshot."))?;
        let mut temp = tempfile::NamedTempFile::new_in(output.parent().unwrap_or(Path::new(".")))?;
        temp.write_all(&header)?;
        temp.write_all(&bytes)?;
        temp.as_file().sync_all()?;
        temp.persist_noclobber(output).map_err(|e| e.error)?;
        Ok(())
    }

    /// Imports to a new local name. An explicit verification and restore remain separate.
    pub fn import(&self, input: &Path, password: Option<&[u8]>) -> Result<String> {
        check_file(
            input,
            if password.is_some() {
                MAX_ENCRYPTED + TAG + HEADER as u64
            } else {
                MAX_COPY
            },
        )?;
        let mut source = File::open(input)?;
        let directory = self.directory(&self.policy()?)?;
        fs::create_dir_all(&directory)?;
        let temp = private_dir(&directory, ".import-")?;
        let path = temp.path().join("import.db");
        if let Some(password) = password {
            let mut header = [0u8; HEADER];
            source.read_exact(&mut header)?;
            if &header[..8] != MAGIC {
                return Err(Invalid("Unknown encrypted backup version."));
            }
            let mut bytes = read_payload(&mut source, MAX_ENCRYPTED + TAG)?;
            cipher(password, &header)?
                .decrypt_in_place(XNonce::from_slice(&header[24..]), &header, &mut bytes)
                .map_err(|_| Invalid("Incorrect passphrase or damaged backup."))?;
            private_file(&path)?.write_all(&bytes)?;
        } else {
            io::copy(&mut source.take(MAX_COPY + 1), &mut private_file(&path)?)?;
        }
        self.publish(&path, "import")
    }
}
