use chrono::Local;
use serde::Serialize;
use std::fs;
use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

#[derive(Serialize)]
struct DbInfo {
    db_path: String,
    backup_dir: String,
    size_bytes: u64,
}

#[derive(Serialize)]
struct BackupResult {
    filename: String,
    saved_path: String,
    bytes: Vec<u8>,
    size_bytes: u64,
}

#[derive(Serialize)]
struct RestoreResult {
    safety_backup_path: String,
    pending_path: String,
    restored_bytes: usize,
}

fn resolve_db_paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf, PathBuf), String> {
    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let db_path = app_dir.join("ccb.db");
    let pending_path = app_dir.join("restore-pending.db");
    let backup_dir = app_dir.join("backups");
    Ok((db_path, pending_path, backup_dir))
}

/// Applies a staged restore-pending.db BEFORE tauri-plugin-sql opens ccb.db or runs migrations.
fn apply_pending_restore(app: &tauri::AppHandle) {
    let Ok((db_path, pending_path, backup_dir)) = resolve_db_paths(app) else {
        eprintln!("[pending-restore] Failed to resolve app data directory");
        return;
    };

    if !pending_path.exists() {
        return;
    }

    eprintln!(
        "[pending-restore] Found staged restore at {}",
        pending_path.display()
    );

    if let Err(e) = fs::create_dir_all(&backup_dir) {
        eprintln!("[pending-restore] Failed to create backups dir: {e}");
        return;
    }

    // Remove stale WAL/SHM files before swapping
    let wal_path = db_path.with_file_name("ccb.db-wal");
    let shm_path = db_path.with_file_name("ccb.db-shm");
    let _ = fs::remove_file(&wal_path);
    let _ = fs::remove_file(&shm_path);

    let stamp = Local::now().format("%Y-%m-%d_%H%M%S");
    let safety_path = backup_dir.join(format!("safety_before_restore_{stamp}.db"));

    if db_path.exists() {
        if let Err(e) = fs::rename(&db_path, &safety_path) {
            eprintln!(
                "[pending-restore] Failed to rename existing ccb.db to {}: {e}",
                safety_path.display()
            );
            return;
        }
        eprintln!(
            "[pending-restore] Existing ccb.db archived to {}",
            safety_path.display()
        );
    }

    match fs::rename(&pending_path, &db_path) {
        Ok(()) => {
            eprintln!(
                "[pending-restore] Applied pending restore to {} successfully",
                db_path.display()
            );
        }
        Err(e) => {
            eprintln!(
                "[pending-restore] Failed to rename restore-pending.db to ccb.db: {e}"
            );
            // Roll back original DB if possible
            if safety_path.exists() && !db_path.exists() {
                let _ = fs::rename(&safety_path, &db_path);
            }
        }
    }
}

#[tauri::command]
fn get_db_info(app: tauri::AppHandle) -> Result<DbInfo, String> {
    let (db_path, _pending_path, backup_dir) = resolve_db_paths(&app)?;
    let size_bytes = fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
    Ok(DbInfo {
        db_path: db_path.to_string_lossy().to_string(),
        backup_dir: backup_dir.to_string_lossy().to_string(),
        size_bytes,
    })
}

#[tauri::command]
fn create_database_backup(app: tauri::AppHandle) -> Result<BackupResult, String> {
    let (db_path, _pending_path, backup_dir) = resolve_db_paths(&app)?;
    if !db_path.exists() {
        return Err(format!("Database file not found at {}", db_path.display()));
    }
    fs::create_dir_all(&backup_dir)
        .map_err(|e| format!("Failed to create backups directory: {e}"))?;

    let stamp = Local::now().format("%Y-%m-%d_%H%M%S");
    let filename = format!("ccb_backup_{stamp}.db");
    let saved_path = backup_dir.join(&filename);

    fs::copy(&db_path, &saved_path)
        .map_err(|e| format!("Failed to copy database file: {e}"))?;

    let bytes = fs::read(&saved_path)
        .map_err(|e| format!("Failed to read backup file: {e}"))?;
    let size_bytes = bytes.len() as u64;

    Ok(BackupResult {
        filename,
        saved_path: saved_path.to_string_lossy().to_string(),
        bytes,
        size_bytes,
    })
}

/// Stages a validated SQLite backup to restore-pending.db beside ccb.db without touching the live pool.
/// On restart, apply_pending_restore swaps restore-pending.db into ccb.db before tauri-plugin-sql opens it.
#[tauri::command]
fn restore_database_backup(app: tauri::AppHandle, bytes: Vec<u8>) -> Result<RestoreResult, String> {
    // Validate SQLite 3 file header
    if bytes.len() < 100 || &bytes[0..16] != b"SQLite format 3\0" {
        return Err("Selected file is not a valid SQLite 3 database backup.".to_string());
    }

    let (db_path, pending_path, backup_dir) = resolve_db_paths(&app)?;

    if pending_path.exists() {
        return Err(format!(
            "A restore is already pending at {}. Restart the application to apply it, or remove the file to cancel.",
            pending_path.display()
        ));
    }

    fs::create_dir_all(&backup_dir)
        .map_err(|e| format!("Failed to create backups directory: {e}"))?;

    // Safety backup of current database (read-only copy does not conflict with open SQLite pool)
    let stamp = Local::now().format("%Y-%m-%d_%H%M%S");
    let safety_path = backup_dir.join(format!("safety_before_restore_{stamp}.db"));
    if db_path.exists() {
        fs::copy(&db_path, &safety_path)
            .map_err(|e| format!("Failed to create safety backup before restore: {e}"))?;
    }

    // Write staged restore file beside ccb.db (never overwrite open ccb.db)
    fs::write(&pending_path, &bytes)
        .map_err(|e| format!("Failed to write staged restore file: {e}"))?;

    Ok(RestoreResult {
        safety_backup_path: safety_path.to_string_lossy().to_string(),
        pending_path: pending_path.to_string_lossy().to_string(),
        restored_bytes: bytes.len(),
    })
}

#[tauri::command]
fn restart_app(app: tauri::AppHandle) {
    app.restart();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "init_schema",
            sql: include_str!("../migrations/001_init.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "reference_sequences_and_categories",
            sql: include_str!("../migrations/002_reference.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "exact_slip_format_and_settings",
            sql: include_str!("../migrations/003_exact_slip.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "four_year_verification_and_visits",
            sql: include_str!("../migrations/004_verification_visits.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 5,
            description: "activities",
            sql: include_str!("../migrations/005_activities.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 6,
            description: "reports_indexes",
            sql: include_str!("../migrations/006_reports.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 7,
            description: "license_activation",
            sql: include_str!("../migrations/007_license.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 8,
            description: "users_must_change_password",
            sql: include_str!("../migrations/008_must_change_password.sql"),
            kind: MigrationKind::Up,
        },
    ];

    // Runs strictly BEFORE tauri-plugin-sql opens ccb.db or executes migrations
    let pending_restore_plugin = tauri::plugin::Builder::<tauri::Wry, ()>::new("pending-restore")
        .setup(|app, _api| {
            apply_pending_restore(app);
            Ok(())
        })
        .build();

    tauri::Builder::default()
        .plugin(pending_restore_plugin)
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:ccb.db", migrations)
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            get_db_info,
            create_database_backup,
            restore_database_backup,
            restart_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
