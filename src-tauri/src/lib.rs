use chrono::{Datelike, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::sqlite::SqliteConnectOptions;
use sqlx::{Connection, Row, SqliteConnection};
use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};
use uuid::Uuid;

mod seeder;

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

#[derive(Deserialize)]
struct SqlStatement {
    sql: String,
    params: Vec<serde_json::Value>,
}

#[derive(Deserialize)]
struct ReceiveDeclarationInput {
    declarant_id: String,
    organization_id: String,
    declaration_type: String,
    form_serial_number: Option<String>,
    date_issued: Option<String>,
    date_submitted: String,
    date_sworn_to_court: Option<String>,
    copies: Option<i64>,
    notes: Option<String>,
    received_by_user_id: Option<String>,
    received_by_name: Option<String>,
    user_role: Option<String>,
    override_duplicate: Option<bool>,
    override_reason: Option<String>,
}

#[derive(Deserialize)]
struct VoidDeclarationInput {
    declaration_id: String,
    reason: String,
    voided_by_user_id: Option<String>,
    voided_by_name: Option<String>,
    user_role: Option<String>,
}

#[derive(Serialize)]
struct VoidDeclarationResult {
    declaration_id: String,
    reference_no: String,
    declarant_status: String,
}

#[derive(Deserialize)]
struct RecordVerificationInput {
    declarant_id: String,
    result: String,
    notes: Option<String>,
    verified_date: Option<String>,
    verified_by_user_id: Option<String>,
    verified_by_name: Option<String>,
    user_role: Option<String>,
}

#[derive(Serialize)]
struct RecordVerificationResult {
    verification_id: String,
    verified_date: String,
    next_verification_due: String,
    declaration_verification_status: String,
}

#[derive(Serialize)]
struct ReceiveDeclarationResult {
    declaration_id: String,
    reference_no: String,
    next_due_date: Option<String>,
    received_date: String,
    copies: i64,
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

pub(crate) async fn open_sqlite_conn(app: &tauri::AppHandle) -> Result<SqliteConnection, String> {
    let (db_path, _, _) = resolve_db_paths(app)?;
    let opts = SqliteConnectOptions::new()
        .filename(&db_path)
        .create_if_missing(false)
        .busy_timeout(Duration::from_secs(10));
    let mut conn = SqliteConnection::connect_with(&opts)
        .await
        .map_err(|e| format!("Failed to open SQLite connection: {e}"))?;
    sqlx::query("PRAGMA foreign_keys = ON;")
        .execute(&mut conn)
        .await
        .map_err(|e| format!("Failed to enable foreign keys: {e}"))?;
    Ok(conn)
}

pub(crate) fn now_iso() -> String {
    Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
}

pub(crate) fn state_code_from_name(state_name: &str) -> String {
    let n = state_name.trim().to_lowercase();
    let code = match n.as_str() {
        "abia" => "ABI",
        "adamawa" => "ADA",
        "akwa ibom" => "AKW",
        "anambra" => "ANA",
        "bauchi" => "BAU",
        "bayelsa" => "BAY",
        "benue" => "BEN",
        "borno" => "BOR",
        "cross river" => "CRS",
        "delta" => "DEL",
        "ebonyi" => "EBO",
        "edo" => "EDO",
        "ekiti" => "EKI",
        "enugu" => "ENU",
        "fct" | "fct abuja" | "abuja" => "FCT",
        "gombe" => "GOM",
        "imo" => "IMO",
        "jigawa" => "JIG",
        "kaduna" => "KAD",
        "kano" => "KAN",
        "katsina" => "KAT",
        "kebbi" => "KEB",
        "kogi" => "KOG",
        "kwara" => "KWA",
        "lagos" => "LAG",
        "nasarawa" => "NAS",
        "niger" => "NIG",
        "ogun" => "OGU",
        "ondo" => "OND",
        "osun" => "OSU",
        "oyo" => "OYO",
        "plateau" => "PLA",
        "rivers" => "RIV",
        "sokoto" => "SOK",
        "taraba" => "TAR",
        "yobe" => "YOB",
        "zamfara" => "ZAM",
        _ => "",
    };
    if !code.is_empty() {
        return code.to_string();
    }
    state_name
        .trim()
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .take(3)
        .collect::<String>()
        .to_uppercase()
}

pub(crate) fn sanitize_ref_segment(raw: &str) -> String {
    raw.chars()
        .filter(|c| !c.is_whitespace() && *c != '/')
        .collect::<String>()
        .to_uppercase()
}

pub(crate) fn add_years_iso(date_str: &str, years: i32) -> Result<String, String> {
    let parsed = NaiveDate::parse_from_str(date_str, "%Y-%m-%d")
        .map_err(|e| format!("Invalid date '{date_str}': {e}"))?;
    let target_year = parsed.year() + years;
    let next = NaiveDate::from_ymd_opt(target_year, parsed.month(), parsed.day())
        .or_else(|| NaiveDate::from_ymd_opt(target_year, parsed.month(), 28))
        .ok_or_else(|| format!("Failed to add {years} years to '{date_str}'"))?;
    Ok(next.format("%Y-%m-%d").to_string())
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
            if safety_path.exists() && !db_path.exists() {
                let _ = fs::rename(&safety_path, &db_path);
            }
        }
    }
}

/// Repairs declarants stuck in 'submitted' status with no declaration record (from previous pool-tx bug).
async fn repair_orphaned_submitted_declarants(app: &tauri::AppHandle) {
    let Ok((db_path, _, _)) = resolve_db_paths(app) else {
        return;
    };
    if !db_path.exists() {
        return;
    }
    let Ok(mut conn) = open_sqlite_conn(app).await else {
        return;
    };
    let now = now_iso();
    match sqlx::query(
        "UPDATE declarants
         SET status = 'not_submitted', updated_at = ?
         WHERE status = 'submitted'
           AND deleted_at IS NULL
           AND NOT EXISTS (
             SELECT 1 FROM declarations dec
             WHERE dec.declarant_id = declarants.id
               AND COALESCE(dec.is_void, 0) = 0
           )",
    )
    .bind(&now)
    .execute(&mut conn)
    .await
    {
        Ok(res) => {
            let count = res.rows_affected();
            if count > 0 {
                eprintln!(
                    "[data-repair] Reset {count} declarant(s) from 'submitted' to 'not_submitted' (no declaration record found)"
                );
            } else {
                eprintln!("[data-repair] Verified declarant statuses: 0 orphaned 'submitted' records found");
            }
        }
        Err(e) => {
            eprintln!("[data-repair] Failed to check orphaned declarant statuses: {e}");
        }
    }

    // Also sync any pending declarations whose declarant has a verification on/after declaration date
    match sqlx::query(
        "UPDATE declarations
         SET verification_status = COALESCE(
               (SELECT CASE WHEN v.result = 'queried' THEN 'queried' ELSE 'verified' END
                FROM verifications v
                WHERE v.declarant_id = declarations.declarant_id
                  AND v.verified_date >= declarations.date_submitted
                ORDER BY v.verified_date DESC, v.created_at DESC
                LIMIT 1),
               verification_status
             ),
             updated_at = ?
         WHERE COALESCE(is_void, 0) = 0
           AND verification_status = 'pending'
           AND EXISTS (
             SELECT 1 FROM verifications v
             WHERE v.declarant_id = declarations.declarant_id
               AND v.verified_date >= declarations.date_submitted
           )",
    )
    .bind(&now)
    .execute(&mut conn)
    .await
    {
        Ok(res) => {
            let count = res.rows_affected();
            if count > 0 {
                eprintln!(
                    "[data-repair] Synced {count} pending declaration(s) with existing verification records"
                );
            } else {
                eprintln!("[data-repair] Verified declaration statuses: 0 out-of-sync pending records found");
            }
        }
        Err(e) => {
            eprintln!("[data-repair] Failed to sync declaration verification statuses: {e}");
        }
    }
}

/// Executes an arbitrary list of parameterized SQL statements inside ONE atomic SQLite transaction
/// on a single connection. Rolls back automatically if any statement fails.
#[tauri::command]
async fn execute_transaction(
    app: tauri::AppHandle,
    statements: Vec<SqlStatement>,
) -> Result<u64, String> {
    let mut conn = open_sqlite_conn(&app).await?;
    let mut tx = conn
        .begin()
        .await
        .map_err(|e| format!("Failed to begin SQLite transaction: {e}"))?;

    let mut total_affected: u64 = 0;

    for stmt in statements {
        let mut query = sqlx::query(sqlx::AssertSqlSafe(stmt.sql));
        for param in stmt.params {
            query = match param {
                serde_json::Value::Null => query.bind(Option::<String>::None),
                serde_json::Value::Bool(b) => query.bind(if b { 1_i64 } else { 0_i64 }),
                serde_json::Value::Number(n) => {
                    if let Some(i) = n.as_i64() {
                        query.bind(i)
                    } else if let Some(f) = n.as_f64() {
                        query.bind(f)
                    } else {
                        query.bind(n.to_string())
                    }
                }
                serde_json::Value::String(s) => query.bind(s),
                other => query.bind(other.to_string()),
            };
        }
        let res = query
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Transaction statement failed: {e}"))?;
        total_affected += res.rows_affected();
    }

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit SQLite transaction: {e}"))?;

    Ok(total_affected)
}

/// Atomically receives a declaration on a single SQLite connection:
/// increments reference_sequences, inserts declaration with unique reference_no,
/// updates declarant status, writes audit log, and commits. Rolls back everything on any error.
#[tauri::command]
async fn receive_declaration(
    app: tauri::AppHandle,
    input: ReceiveDeclarationInput,
) -> Result<ReceiveDeclarationResult, String> {
    let mut conn = open_sqlite_conn(&app).await?;
    let mut tx = conn
        .begin()
        .await
        .map_err(|e| format!("Failed to begin receive_declaration transaction: {e}"))?;

    // 1. Load declarant
    let decl_row = sqlx::query(
        "SELECT id, full_name, category, lga FROM declarants WHERE id = ? AND deleted_at IS NULL",
    )
    .bind(&input.declarant_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| format!("Failed to load declarant: {e}"))?
    .ok_or_else(|| "Declarant not found".to_string())?;

    let declarant_name: String = decl_row.try_get("full_name").unwrap_or_default();
    let declarant_category: Option<String> = decl_row.try_get("category").ok().flatten();
    let declarant_lga: Option<String> = decl_row.try_get("lga").ok().flatten();

    // 2. Load organization
    let org_row = sqlx::query(
        "SELECT id, name, category, code, lga FROM organizations WHERE id = ? AND deleted_at IS NULL",
    )
    .bind(&input.organization_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| format!("Failed to load organization: {e}"))?
    .ok_or_else(|| "Organization not found".to_string())?;

    let org_category: Option<String> = org_row.try_get("category").ok().flatten();
    let org_code_raw: Option<String> = org_row.try_get("code").ok().flatten();
    let org_lga: Option<String> = org_row.try_get("lga").ok().flatten();

    // 2b. Duplicate declaration guard BEFORE incrementing reference_sequences
    let mut duplicate_override_prev_ref: Option<String> = None;
    let dup_row = match input.declaration_type.as_str() {
        "periodic" => sqlx::query(
            "SELECT COALESCE(reference_no, slip_number) as ref_no, date_submitted, next_due_date
             FROM declarations
             WHERE declarant_id = ?
               AND declaration_type = 'periodic'
               AND COALESCE(is_void, 0) = 0
               AND next_due_date IS NOT NULL
               AND (next_due_date > ? OR next_due_date > date('now'))
             ORDER BY date_submitted DESC
             LIMIT 1",
        )
        .bind(&input.declarant_id)
        .bind(&input.date_submitted)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| format!("Failed to check duplicate periodic declaration: {e}"))?,
        "entry" => sqlx::query(
            "SELECT COALESCE(reference_no, slip_number) as ref_no, date_submitted, next_due_date
             FROM declarations
             WHERE declarant_id = ?
               AND declaration_type = 'entry'
               AND COALESCE(is_void, 0) = 0
             ORDER BY date_submitted DESC
             LIMIT 1",
        )
        .bind(&input.declarant_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| format!("Failed to check duplicate entry declaration: {e}"))?,
        "exit" => sqlx::query(
            "SELECT COALESCE(reference_no, slip_number) as ref_no, date_submitted, next_due_date
             FROM declarations
             WHERE declarant_id = ?
               AND declaration_type = 'exit'
               AND COALESCE(is_void, 0) = 0
             ORDER BY date_submitted DESC
             LIMIT 1",
        )
        .bind(&input.declarant_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| format!("Failed to check duplicate exit declaration: {e}"))?,
        _ => None,
    };

    if let Some(existing) = dup_row {
        let existing_ref: String = existing.try_get("ref_no").unwrap_or_default();
        let existing_date: String = existing.try_get("date_submitted").unwrap_or_default();
        let existing_next: Option<String> = existing.try_get("next_due_date").ok().flatten();
        let can_override = input.override_duplicate.unwrap_or(false)
            && input.user_role.as_deref() == Some("director")
            && !input.override_reason.as_deref().unwrap_or("").trim().is_empty();

        if !can_override {
            let label = match input.declaration_type.as_str() {
                "entry" => "Entry",
                "exit" => "Exit",
                _ => "Periodic",
            };
            let due_note = existing_next
                .filter(|d| !d.is_empty())
                .map(|d| format!(" (next due {d})"))
                .unwrap_or_default();
            return Err(format!(
                "DUPLICATE_DECLARATION|An active {label} declaration already exists for this declarant: {existing_ref}, submitted on {existing_date}{due_note}."
            ));
        }
        duplicate_override_prev_ref = Some(existing_ref);
    }

    // 3. Resolve category
    let category = org_category
        .filter(|s| !s.trim().is_empty())
        .or_else(|| declarant_category.filter(|s| !s.trim().is_empty()))
        .ok_or_else(|| {
            "Organization or Declarant is missing a category (LGPO, SPO, or FPO)".to_string()
        })?
        .trim()
        .to_uppercase();

    if !matches!(category.as_str(), "LGPO" | "SPO" | "FPO") {
        return Err(format!("Invalid category '{category}' (expected LGPO, SPO, or FPO)"));
    }

    // 4. Resolve state_code from settings (derive from state_name if empty)
    let state_name: String = sqlx::query_scalar("SELECT value FROM settings WHERE key = 'state_name'")
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| format!("Failed to read state_name setting: {e}"))?
        .unwrap_or_default();

    let mut state_code: String =
        sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = 'state_code'")
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| format!("Failed to read state_code setting: {e}"))?
            .unwrap_or_default()
            .trim()
            .to_uppercase();

    if state_code.is_empty() && !state_name.trim().is_empty() {
        state_code = state_code_from_name(&state_name);
        sqlx::query(
            "INSERT INTO settings (key, value) VALUES ('state_code', ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )
        .bind(&state_code)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to persist derived state_code: {e}"))?;
    }

    if state_code.is_empty() {
        return Err("State code is not configured in Settings > Office Settings".to_string());
    }

    // 5. Resolve org_code segment
    let org_code = if category == "LGPO" {
        let raw = declarant_lga
            .filter(|s| !s.trim().is_empty())
            .or_else(|| org_lga.filter(|s| !s.trim().is_empty()))
            .or_else(|| org_code_raw.filter(|s| !s.trim().is_empty()))
            .ok_or_else(|| "LGA is required for LGPO category".to_string())?;
        sanitize_ref_segment(&raw)
    } else {
        let raw = org_code_raw
            .filter(|s| !s.trim().is_empty())
            .ok_or_else(|| "Organization code is required for SPO/FPO category".to_string())?;
        sanitize_ref_segment(&raw)
    };

    if org_code.is_empty() {
        return Err("Organization/LGA code cannot be empty".to_string());
    }

    // 6. Year2 & atomic sequence increment inside the same transaction
    let year_full = NaiveDate::parse_from_str(&input.date_submitted, "%Y-%m-%d")
        .map(|d| d.year())
        .unwrap_or_else(|_| Local::now().year());
    let year2: i64 = (year_full % 100) as i64;

    sqlx::query(
        "INSERT INTO reference_sequences (category, state_code, org_code, year2, last_number)
         VALUES (?, ?, ?, ?, 1)
         ON CONFLICT(category, state_code, org_code, year2)
         DO UPDATE SET last_number = last_number + 1",
    )
    .bind(&category)
    .bind(&state_code)
    .bind(&org_code)
    .bind(year2)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to increment reference sequence: {e}"))?;

    let last_number: i64 = sqlx::query_scalar(
        "SELECT last_number FROM reference_sequences
         WHERE category = ? AND state_code = ? AND org_code = ? AND year2 = ?",
    )
    .bind(&category)
    .bind(&state_code)
    .bind(&org_code)
    .bind(year2)
    .fetch_one(&mut *tx)
    .await
    .map_err(|e| format!("Failed to read incremented sequence number: {e}"))?;

    let reference_no = format!(
        "{}/{}/{}/{:02}/{:06}",
        category, state_code, org_code, year2, last_number
    );

    // 7. Insert declaration
    let declaration_id = Uuid::new_v4().to_string();
    let now = now_iso();
    let copies = input.copies.unwrap_or(1).clamp(1, 10);
    let next_due_date = if input.declaration_type != "exit" {
        Some(add_years_iso(&input.date_submitted, 4)?)
    } else {
        None
    };

    sqlx::query(
        "INSERT INTO declarations (
            id, declarant_id, organization_id, declaration_type, form_serial_number,
            slip_number, reference_no, copies, received_date, date_issued, date_submitted,
            date_sworn_to_court, received_by_user_id, received_by_name,
            verification_status, next_due_date, notes, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)",
    )
    .bind(&declaration_id)
    .bind(&input.declarant_id)
    .bind(&input.organization_id)
    .bind(&input.declaration_type)
    .bind(input.form_serial_number.as_deref().unwrap_or(""))
    .bind(&reference_no)
    .bind(&reference_no)
    .bind(copies)
    .bind(&input.date_submitted)
    .bind(input.date_issued.as_deref().unwrap_or(""))
    .bind(&input.date_submitted)
    .bind(
        input
            .date_sworn_to_court
            .as_deref()
            .map(|s| s.trim())
            .filter(|s| !s.is_empty()),
    )
    .bind(input.received_by_user_id.as_deref())
    .bind(input.received_by_name.as_deref().unwrap_or("System"))
    .bind(next_due_date.as_deref())
    .bind(input.notes.as_deref().unwrap_or(""))
    .bind(&now)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to insert declaration: {e}"))?;

    // 8. Update declarant status, next declaration due, and reset verification clock
    sqlx::query(
        "UPDATE declarants
         SET status = 'submitted',
             date_due_for_declaration = COALESCE(?, date_due_for_declaration),
             next_verification_due = COALESCE(?, next_verification_due),
             updated_at = ?
         WHERE id = ?",
    )
    .bind(next_due_date.as_deref())
    .bind(next_due_date.as_deref())
    .bind(&now)
    .bind(&input.declarant_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to update declarant status: {e}"))?;

    // 9. Audit log inside the same transaction
    let audit_id = Uuid::new_v4().to_string();
    let details = serde_json::json!({
        "reference_no": reference_no,
        "declarant_name": declarant_name,
        "declaration_type": input.declaration_type,
        "copies": copies,
        "director_override": duplicate_override_prev_ref.is_some(),
        "override_reason": input.override_reason.as_deref().map(|s| s.trim()).filter(|s| !s.is_empty()),
        "previous_reference_no": duplicate_override_prev_ref,
    })
    .to_string();

    sqlx::query(
        "INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
         VALUES (?, ?, ?, 'create', 'declaration', ?, ?, ?)",
    )
    .bind(&audit_id)
    .bind(input.received_by_user_id.as_deref())
    .bind(input.received_by_name.as_deref().unwrap_or("System"))
    .bind(&declaration_id)
    .bind(&details)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to write audit log: {e}"))?;

    // 10. Commit atomically
    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit receive_declaration transaction: {e}"))?;

    Ok(ReceiveDeclarationResult {
        declaration_id,
        reference_no,
        next_due_date,
        received_date: input.date_submitted,
        copies,
    })
}

/// Voids an existing declaration (director/admin only) with reason.
/// Reference number stays permanently burned. Recalculates declarant status & next due from remaining active declarations.
#[tauri::command]
async fn void_declaration(
    app: tauri::AppHandle,
    input: VoidDeclarationInput,
) -> Result<VoidDeclarationResult, String> {
    let role = input.user_role.as_deref().unwrap_or("");
    if role != "director" && role != "admin" {
        return Err("Only Director or Admin can void a declaration.".to_string());
    }
    let reason = input.reason.trim();
    if reason.is_empty() {
        return Err("A reason is required to void a declaration.".to_string());
    }

    let mut conn = open_sqlite_conn(&app).await?;
    let mut tx = conn
        .begin()
        .await
        .map_err(|e| format!("Failed to begin void_declaration transaction: {e}"))?;

    let row = sqlx::query(
        "SELECT id, declarant_id, COALESCE(reference_no, slip_number) as ref_no, COALESCE(is_void, 0) as is_void
         FROM declarations
         WHERE id = ?",
    )
    .bind(&input.declaration_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| format!("Failed to load declaration: {e}"))?
    .ok_or_else(|| "Declaration not found".to_string())?;

    let already_void: i64 = row.try_get("is_void").unwrap_or(0);
    if already_void != 0 {
        return Err("This declaration is already voided.".to_string());
    }

    let declarant_id: String = row.try_get("declarant_id").unwrap_or_default();
    let reference_no: String = row.try_get("ref_no").unwrap_or_default();
    let now = now_iso();

    // Mark declaration void (reference_no remains burned)
    sqlx::query(
        "UPDATE declarations
         SET is_void = 1,
             void_reason = ?,
             voided_at = ?,
             voided_by_user_id = ?,
             voided_by_name = ?,
             updated_at = ?
         WHERE id = ?",
    )
    .bind(reason)
    .bind(&now)
    .bind(input.voided_by_user_id.as_deref())
    .bind(input.voided_by_name.as_deref().unwrap_or("System"))
    .bind(&now)
    .bind(&input.declaration_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to mark declaration void: {e}"))?;

    // Recalculate declarant status & next due from remaining active declarations
    let latest_active = sqlx::query(
        "SELECT next_due_date, verification_status
         FROM declarations
         WHERE declarant_id = ? AND COALESCE(is_void, 0) = 0
         ORDER BY date_submitted DESC
         LIMIT 1",
    )
    .bind(&declarant_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| format!("Failed to check remaining declarations: {e}"))?;

    let new_status: String;
    if let Some(active) = latest_active {
        let active_next_due: Option<String> = active.try_get("next_due_date").ok().flatten();
        let active_verif: String = active.try_get("verification_status").unwrap_or_default();
        new_status = if active_verif == "verified" {
            "verified".to_string()
        } else {
            "submitted".to_string()
        };
        sqlx::query(
            "UPDATE declarants
             SET status = ?,
                 date_due_for_declaration = COALESCE(?, date_due_for_declaration),
                 updated_at = ?
             WHERE id = ?",
        )
        .bind(&new_status)
        .bind(active_next_due.as_deref())
        .bind(&now)
        .bind(&declarant_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to recalculate declarant status: {e}"))?;
    } else {
        new_status = "not_submitted".to_string();
        sqlx::query(
            "UPDATE declarants
             SET status = 'not_submitted',
                 updated_at = ?
             WHERE id = ?",
        )
        .bind(&now)
        .bind(&declarant_id)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to reset declarant status: {e}"))?;
    }

    // Audit log
    let audit_id = Uuid::new_v4().to_string();
    let details = serde_json::json!({
        "reference_no": reference_no,
        "declarant_id": declarant_id,
        "reason": reason,
        "new_declarant_status": new_status,
    })
    .to_string();

    sqlx::query(
        "INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
         VALUES (?, ?, ?, 'void', 'declaration', ?, ?, ?)",
    )
    .bind(&audit_id)
    .bind(input.voided_by_user_id.as_deref())
    .bind(input.voided_by_name.as_deref().unwrap_or("System"))
    .bind(&input.declaration_id)
    .bind(&details)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to write void audit log: {e}"))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit void_declaration transaction: {e}"))?;

    Ok(VoidDeclarationResult {
        declaration_id: input.declaration_id,
        reference_no,
        declarant_status: new_status,
    })
}

/// Atomically records a 4-year verification on a single SQLite connection:
/// inserts into verifications, updates declarant verification dates/status (preserving declaration due date),
/// syncs the latest active declaration's verification_status, and writes an audit log.
#[tauri::command]
async fn record_verification(
    app: tauri::AppHandle,
    input: RecordVerificationInput,
) -> Result<RecordVerificationResult, String> {
    let role = input.user_role.as_deref().unwrap_or("");
    if !matches!(role, "director" | "admin" | "verification") {
        return Err("Only Director, Admin, or Verification Officer can record a verification.".to_string());
    }

    let result_val = input.result.trim().to_lowercase();
    if !matches!(result_val.as_str(), "verified" | "queried" | "cleared") {
        return Err(format!("Invalid verification result '{result_val}'"));
    }

    let verified_date = input
        .verified_date
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| Local::now().format("%Y-%m-%d").to_string());
    let next_verif_due = add_years_iso(&verified_date, 4)?;
    let now = now_iso();
    let verification_id = Uuid::new_v4().to_string();

    // Map verification result to declarations.verification_status CHECK ('pending','verified','queried')
    let decl_verif_status = if result_val == "queried" {
        "queried"
    } else {
        "verified"
    };

    let mut conn = open_sqlite_conn(&app).await?;
    let mut tx = conn
        .begin()
        .await
        .map_err(|e| format!("Failed to begin record_verification transaction: {e}"))?;

    // 1. Insert verification history row
    sqlx::query(
        "INSERT INTO verifications (
            id, declarant_id, verified_date, verified_by_user_id, verified_by_name,
            result, notes, next_due_date, is_dummy, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)",
    )
    .bind(&verification_id)
    .bind(&input.declarant_id)
    .bind(&verified_date)
    .bind(input.verified_by_user_id.as_deref())
    .bind(input.verified_by_name.as_deref().unwrap_or("System"))
    .bind(&result_val)
    .bind(input.notes.as_deref().unwrap_or(""))
    .bind(&next_verif_due)
    .bind(&now)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to insert verification record: {e}"))?;

    // 2. Update declarant verification tracking & status (does NOT overwrite date_due_for_declaration)
    sqlx::query(
        "UPDATE declarants
         SET last_verification_date = ?,
             next_verification_due = ?,
             verification_count = COALESCE(verification_count, 0) + 1,
             status = ?,
             updated_at = ?
         WHERE id = ?",
    )
    .bind(&verified_date)
    .bind(&next_verif_due)
    .bind(&result_val)
    .bind(&now)
    .bind(&input.declarant_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to update declarant verification status: {e}"))?;

    // 3. Sync latest active declaration's verification_status in the same transaction
    sqlx::query(
        "UPDATE declarations
         SET verification_status = ?,
             updated_at = ?
         WHERE id = (
           SELECT id FROM declarations
           WHERE declarant_id = ? AND COALESCE(is_void, 0) = 0
           ORDER BY date_submitted DESC, created_at DESC
           LIMIT 1
         )",
    )
    .bind(decl_verif_status)
    .bind(&now)
    .bind(&input.declarant_id)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to sync declaration verification_status: {e}"))?;

    // 4. Audit log
    let audit_id = Uuid::new_v4().to_string();
    let details = serde_json::json!({
        "verification_id": verification_id,
        "result": result_val,
        "declaration_verification_status": decl_verif_status,
        "verified_date": verified_date,
        "next_verification_due": next_verif_due,
        "notes": input.notes.as_deref().unwrap_or(""),
    })
    .to_string();

    sqlx::query(
        "INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
         VALUES (?, ?, ?, 'verify', 'declarant', ?, ?, ?)",
    )
    .bind(&audit_id)
    .bind(input.verified_by_user_id.as_deref())
    .bind(input.verified_by_name.as_deref().unwrap_or("System"))
    .bind(&input.declarant_id)
    .bind(&details)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to write verification audit log: {e}"))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit record_verification transaction: {e}"))?;

    Ok(RecordVerificationResult {
        verification_id,
        verified_date,
        next_verification_due: next_verif_due,
        declaration_verification_status: decl_verif_status.to_string(),
    })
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
#[tauri::command]
fn restore_database_backup(app: tauri::AppHandle, bytes: Vec<u8>) -> Result<RestoreResult, String> {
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

    let stamp = Local::now().format("%Y-%m-%d_%H%M%S");
    let safety_path = backup_dir.join(format!("safety_before_restore_{stamp}.db"));
    if db_path.exists() {
        fs::copy(&db_path, &safety_path)
            .map_err(|e| format!("Failed to create safety backup before restore: {e}"))?;
    }

    fs::write(&pending_path, &bytes)
        .map_err(|e| format!("Failed to write staged restore file: {e}"))?;

    Ok(RestoreResult {
        safety_backup_path: safety_path.to_string_lossy().to_string(),
        pending_path: pending_path.to_string_lossy().to_string(),
        restored_bytes: bytes.len(),
    })
}

#[derive(Serialize)]
struct SaveFileResult {
    saved_path: String,
    folder_path: String,
    size_bytes: usize,
}

#[tauri::command]
fn save_file(
    app: tauri::AppHandle,
    filename: String,
    bytes: Vec<u8>,
) -> Result<SaveFileResult, String> {
    let clean_name = PathBuf::from(&filename)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| "Invalid filename".to_string())?;

    let downloads_dir = app
        .path()
        .download_dir()
        .or_else(|_| {
            std::env::var("USERPROFILE")
                .map(|p| PathBuf::from(p).join("Downloads"))
                .map_err(|_| tauri::Error::AssetNotFound("Downloads".into()))
        })
        .map_err(|e| format!("Failed to locate Downloads folder: {e}"))?;

    fs::create_dir_all(&downloads_dir)
        .map_err(|e| format!("Failed to access Downloads folder: {e}"))?;

    let target = downloads_dir.join(&clean_name);
    fs::write(&target, &bytes)
        .map_err(|e| format!("Failed to write file to {}: {e}", target.display()))?;

    Ok(SaveFileResult {
        saved_path: target.to_string_lossy().to_string(),
        folder_path: downloads_dir.to_string_lossy().to_string(),
        size_bytes: bytes.len(),
    })
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err(format!("Path does not exist: {path}"));
    }
    #[cfg(target_os = "windows")]
    {
        let mut cmd = std::process::Command::new("explorer");
        if p.is_file() {
            cmd.arg(format!("/select,{}", p.to_string_lossy()));
        } else {
            cmd.arg(&p);
        }
        cmd.spawn()
            .map_err(|e| format!("Failed to open Explorer: {e}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Err("open_folder is only implemented on Windows".to_string())
    }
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
        Migration {
            version: 9,
            description: "void_declarations",
            sql: include_str!("../migrations/009_void_declarations.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 10,
            description: "dummy_data_tracking",
            sql: include_str!("../migrations/010_dummy_data.sql"),
            kind: MigrationKind::Up,
        },
        Migration {
            version: 11,
            description: "declarant_registration_remarks_and_sworn_date",
            sql: include_str!("../migrations/011_declarant_columns.sql"),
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
        .setup(|app| {
            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                repair_orphaned_submitted_declarants(&handle).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            execute_transaction,
            receive_declaration,
            void_declaration,
            record_verification,
            seeder::get_dummy_data_status,
            seeder::seed_dummy_data,
            seeder::clear_dummy_data,
            get_db_info,
            create_database_backup,
            restore_database_backup,
            save_file,
            open_folder,
            restart_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
