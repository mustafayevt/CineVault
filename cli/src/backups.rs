//! Local backup operations run with exclusive ownership and never start background services.
use std::io::Read;
use std::path::{Path, PathBuf};

use clap::{Subcommand, ValueEnum};
use cv_app::backups::recovery::{Recovery, Scope, Selection};
use serde_json::{Value, json};

#[derive(Debug, Subcommand)]
pub enum BackupCommand {
    /// List available copies, automatic backup settings and any pending restore.
    List,
    /// Save and verify a portable copy of the catalogue and portable preferences.
    Create,
    /// Run a restore drill and compare the recorded media paths with disk.
    Verify { name: String },
    /// Replace the selected data now. Review the digest printed by verify first.
    Restore {
        name: String,
        #[arg(long)]
        confirm_digest: String,
        #[arg(long, value_enum)]
        scope: RestoreScope,
    },
    /// Cancel a restore scheduled for the next app or server start.
    Cancel,
    /// Change the automatic schedule. An empty destination reverts to the default.
    Configure {
        #[arg(long)]
        interval_days: u32,
        #[arg(long)]
        keep: u32,
        #[arg(long)]
        destination: Option<PathBuf>,
    },
    /// Export an encrypted copy (maximum 256 MiB). Use a private file for the passphrase.
    Export {
        name: String,
        output: PathBuf,
        #[arg(long)]
        password_file: PathBuf,
    },
    /// Add a trusted local backup. Supply a password file for encrypted exports.
    Import {
        input: PathBuf,
        #[arg(long)]
        password_file: Option<PathBuf>,
    },
}

#[derive(Debug, Clone, Copy, ValueEnum)]
pub enum RestoreScope {
    Library,
    Settings,
    Profiles,
}

fn passphrase(path: &Path) -> anyhow::Result<Vec<u8>> {
    let mut password = Vec::new();
    let file = std::fs::File::open(path)?;
    if !file.metadata()?.is_file() {
        anyhow::bail!("Use a private passphrase file.");
    }
    file.take(4099).read_to_end(&mut password)?;
    if password.len() > 4098 {
        anyhow::bail!("Passphrase file is too large.");
    }
    if password.last() == Some(&b'\n') {
        password.pop();
        if password.last() == Some(&b'\r') {
            password.pop();
        }
    }
    Ok(password)
}

pub fn run(root: &Path, command: BackupCommand) -> anyhow::Result<Value> {
    let owner = cv_app::owner::acquire(root, "cli")?.ok_or_else(|| {
        anyhow::anyhow!("Stop the app or server before managing backups from the command line.")
    })?;
    let backups = Recovery::new(root);
    Ok(match command {
        BackupCommand::List => serde_json::to_value(backups.status()?)?,
        BackupCommand::Create => json!({"created":backups.create()?}),
        BackupCommand::Verify { name } => serde_json::to_value(backups.verify(&name)?)?,
        BackupCommand::Restore {
            name,
            confirm_digest,
            scope,
        } => {
            let scope = match scope {
                RestoreScope::Library => Scope::Library,
                RestoreScope::Settings => Scope::Settings,
                RestoreScope::Profiles => Scope::Profiles,
            };
            let rescue = backups.restore(
                &owner,
                &Selection {
                    name,
                    digest: confirm_digest,
                    scope,
                },
            )?;
            json!({"restored":scope,"safety_copy":rescue})
        }
        BackupCommand::Cancel => {
            backups.cancel()?;
            json!({"canceled":true})
        }
        BackupCommand::Configure {
            interval_days,
            keep,
            destination,
        } => {
            backups.configure(interval_days, keep, destination.as_deref())?;
            serde_json::to_value(backups.status()?)?
        }
        BackupCommand::Export {
            name,
            output,
            password_file,
        } => {
            backups.export(&name, &output, &passphrase(&password_file)?)?;
            json!({"exported":output})
        }
        BackupCommand::Import {
            input,
            password_file,
        } => {
            let password = password_file.as_deref().map(passphrase).transpose()?;
            json!({"imported":backups.import(&input,password.as_deref())?})
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn offline_commands_respect_ownership_and_require_the_reviewed_digest() {
        let root = tempfile::tempdir().unwrap();
        let lock = cv_app::owner::acquire(root.path(), "app").unwrap().unwrap();
        assert!(run(root.path(), BackupCommand::List).is_err());
        drop(lock);
        drop(cv_db::Database::open(root.path().join("library.db")).unwrap());
        let created = run(root.path(), BackupCommand::Create).unwrap();
        let name = created["created"].as_str().unwrap().to_string();
        let report = run(root.path(), BackupCommand::Verify { name: name.clone() }).unwrap();
        let restore = |digest: String| {
            run(
                root.path(),
                BackupCommand::Restore {
                    name: name.clone(),
                    scope: RestoreScope::Library,
                    confirm_digest: digest,
                },
            )
        };
        assert!(restore("wrong".into()).is_err());
        assert!(
            restore(report["digest"].as_str().unwrap().into()).unwrap()["safety_copy"].is_string()
        );
    }
}
