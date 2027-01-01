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
    restored_bytes: usize,
}

fn resolve_db_paths(app: &tauri::AppHandle) -> Result<(PathBuf, PathBuf), String> {
    let app_dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
    let db_path = app_dir.join("ccb.db");
    let backup_dir = app_dir.join("backups");
    Ok((db_path, backup_dir))
}

#[tauri::command]
fn get_db_info(app: tauri::AppHandle) -> Result<DbInfo, String> {
    let (db_path, backup_dir) = resolve_db_paths(&app)?;
    let size_bytes = fs::metadata(&db_path).map(|m| m.len()).unwrap_or(0);
    Ok(DbInfo {
        db_path: db_path.to_string_lossy().to_string(),
        backup_dir: backup_dir.to_string_lossy().to_string(),
        size_bytes,
    })
}

#[tauri::command]
fn create_database_backup(app: tauri::AppHandle) -> Result<BackupResult, String> {
    let (db_path, backup_dir) = resolve_db_paths(&app)?;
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

#[tauri::command]
fn restore_database_backup(app: tauri::AppHandle, bytes: Vec<u8>) -> Result<RestoreResult, String> {
    // Validate SQLite 3 file header
    if bytes.len() < 100 || &bytes[0..16] != b"SQLite format 3\0" {
        return Err("Selected file is not a valid SQLite 3 database backup.".to_string());
    }

    let (db_path, backup_dir) = resolve_db_paths(&app)?;
    fs::create_dir_all(&backup_dir)
        .map_err(|e| format!("Failed to create backups directory: {e}"))?;

    // Automatic safety backup before overwriting current DB
    let stamp = Local::now().format("%Y-%m-%d_%H%M%S");
    let safety_path = backup_dir.join(format!("safety_before_restore_{stamp}.db"));
    if db_path.exists() {
        fs::copy(&db_path, &safety_path)
            .map_err(|e| format!("Failed to create safety backup before restore: {e}"))?;
    }

    // Write restored database and remove stale WAL/SHM files if any
    fs::write(&db_path, &bytes)
        .map_err(|e| format!("Failed to write restored database: {e}"))?;

    let wal_path = db_path.with_file_name("ccb.db-wal");
    let shm_path = db_path.with_file_name("ccb.db-shm");
    let _ = fs::remove_file(wal_path);
    let _ = fs::remove_file(shm_path);

    Ok(RestoreResult {
        safety_backup_path: safety_path.to_string_lossy().to_string(),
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

    tauri::Builder::default()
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
