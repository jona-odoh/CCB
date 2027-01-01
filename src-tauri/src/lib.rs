// Learn more about Tauri commands at https://tauri.app/develop/calling-rust/
use tauri_plugin_sql::{Migration, MigrationKind};

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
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
        }
    ];

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_sql::Builder::default()
            .add_migrations("sqlite:ccb.db", migrations)
            .build())
        .invoke_handler(tauri::generate_handler![greet])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}