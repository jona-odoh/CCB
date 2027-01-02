use chrono::{Datelike, Duration, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use sqlx::{Connection, Row};
use uuid::Uuid;

use crate::{add_years_iso, now_iso, open_sqlite_conn, sanitize_ref_segment, state_code_from_name};

// SHA-256 hex digest of "Test1234" (matches frontend crypto-js SHA256)
const TEST_PASSWORD_SHA256: &str =
    "07480fb9e85b9396af06f006cf1c95024af2531c65fb505cfbd0add1e2f31573";

#[derive(Deserialize)]
pub struct DummyActionInput {
    pub user_id: Option<String>,
    pub user_name: Option<String>,
    pub user_role: Option<String>,
}

#[derive(Serialize, Default, Clone)]
pub struct DummyCounts {
    pub organizations: i64,
    pub declarants: i64,
    pub declarations: i64,
    pub verifications: i64,
    pub visits: i64,
    pub activities: i64,
    pub users: i64,
}

#[derive(Serialize)]
pub struct DummyStatusResult {
    pub seeded: bool,
    pub counts: DummyCounts,
}

#[derive(Serialize)]
pub struct TestUserCredential {
    pub username: String,
    pub role: String,
    pub full_name: String,
    pub password: String,
}

#[derive(Serialize)]
pub struct SeedDummyResult {
    pub counts: DummyCounts,
    pub state_code_used: String,
    pub test_users: Vec<TestUserCredential>,
}

#[derive(Serialize)]
pub struct ClearDummyResult {
    pub deleted: DummyCounts,
}

async fn query_dummy_counts(conn: &mut sqlx::SqliteConnection) -> Result<DummyCounts, String> {
    let organizations: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM organizations WHERE COALESCE(is_dummy, 0) = 1")
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| format!("Failed to count dummy organizations: {e}"))?;
    let declarants: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM declarants WHERE COALESCE(is_dummy, 0) = 1")
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| format!("Failed to count dummy declarants: {e}"))?;
    let declarations: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM declarations WHERE COALESCE(is_dummy, 0) = 1")
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| format!("Failed to count dummy declarations: {e}"))?;
    let verifications: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM verifications WHERE COALESCE(is_dummy, 0) = 1")
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| format!("Failed to count dummy verifications: {e}"))?;
    let visits: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM visits WHERE COALESCE(is_dummy, 0) = 1")
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| format!("Failed to count dummy visits: {e}"))?;
    let activities: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM activities WHERE COALESCE(is_dummy, 0) = 1")
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| format!("Failed to count dummy activities: {e}"))?;
    let users: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE COALESCE(is_dummy, 0) = 1")
            .fetch_one(&mut *conn)
            .await
            .map_err(|e| format!("Failed to count dummy users: {e}"))?;

    Ok(DummyCounts {
        organizations,
        declarants,
        declarations,
        verifications,
        visits,
        activities,
        users,
    })
}

fn fmt_date(d: NaiveDate) -> String {
    d.format("%Y-%m-%d").to_string()
}

#[tauri::command]
pub async fn get_dummy_data_status(app: tauri::AppHandle) -> Result<DummyStatusResult, String> {
    let mut conn = open_sqlite_conn(&app).await?;
    let counts = query_dummy_counts(&mut conn).await?;
    let total = counts.organizations
        + counts.declarants
        + counts.declarations
        + counts.verifications
        + counts.visits
        + counts.activities
        + counts.users;
    Ok(DummyStatusResult {
        seeded: total > 0,
        counts,
    })
}

#[tauri::command]
pub async fn seed_dummy_data(
    app: tauri::AppHandle,
    input: DummyActionInput,
) -> Result<SeedDummyResult, String> {
    if input.user_role.as_deref() != Some("director") {
        return Err("Only Director can seed dummy test data.".to_string());
    }

    let mut conn = open_sqlite_conn(&app).await?;
    let existing = query_dummy_counts(&mut conn).await?;
    if existing.organizations > 0 || existing.declarants > 0 || existing.users > 0 {
        return Err(
            "Dummy test data already exists. Please clear existing dummy data first before seeding again."
                .to_string(),
        );
    }

    let mut tx = conn
        .begin()
        .await
        .map_err(|e| format!("Failed to begin seed_dummy_data transaction: {e}"))?;

    let now = now_iso();
    let today = Local::now().date_naive();

    // Read state_code from settings without modifying settings/license; fallback to NAS
    let state_name: String =
        sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = 'state_name'")
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| format!("Failed to read state_name: {e}"))?
            .unwrap_or_default();
    let mut state_code: String =
        sqlx::query_scalar::<_, String>("SELECT value FROM settings WHERE key = 'state_code'")
            .fetch_optional(&mut *tx)
            .await
            .map_err(|e| format!("Failed to read state_code: {e}"))?
            .unwrap_or_default()
            .trim()
            .to_uppercase();
    if state_code.is_empty() && !state_name.trim().is_empty() {
        state_code = state_code_from_name(&state_name);
    }
    if state_code.is_empty() {
        state_code = "NAS".to_string();
    }

    // Resolve admin receiver ID/name for declarations
    let admin_row = sqlx::query(
        "SELECT id, full_name FROM users WHERE username = 'admin' LIMIT 1",
    )
    .fetch_optional(&mut *tx)
    .await
    .map_err(|e| format!("Failed to lookup admin user: {e}"))?;
    let admin_id: Option<String> = admin_row.as_ref().and_then(|r| r.try_get("id").ok());
    let admin_name: String = admin_row
        .as_ref()
        .and_then(|r| r.try_get("full_name").ok())
        .unwrap_or_else(|| "System Administrator".to_string());

    // 1. Seed 5 test users (one per role)
    let user_specs = [
        ("dummy-user-director", "director.test", "Test Director", "director", "08030001001"),
        ("dummy-user-admin", "admin.test", "Test Admin Officer", "admin", "08030001002"),
        ("dummy-user-registry", "registry.test", "Test Registry Officer", "registry", "08030001003"),
        ("dummy-user-verification", "verification.test", "Test Verification Officer", "verification", "08030001004"),
        ("dummy-user-viewer", "viewer.test", "Test Viewer", "viewer", "08030001005"),
    ];
    let mut test_users = Vec::new();
    for (uid, uname, fname, role, phone) in user_specs {
        sqlx::query(
            "INSERT INTO users (id, full_name, username, password_hash, role, phone, is_active, must_change_password, is_dummy, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, 1, 0, 1, ?, ?)",
        )
        .bind(uid)
        .bind(fname)
        .bind(uname)
        .bind(TEST_PASSWORD_SHA256)
        .bind(role)
        .bind(phone)
        .bind(&now)
        .bind(&now)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to seed user {uname}: {e}"))?;

        test_users.push(TestUserCredential {
            username: uname.to_string(),
            role: role.to_string(),
            full_name: fname.to_string(),
            password: "Test1234".to_string(),
        });
    }

    // 2. Seed 18 organizations (6 FPO, 6 SPO, 6 LGPO)
    struct OrgSpec {
        id: &'static str,
        name: &'static str,
        short_name: &'static str,
        org_type: &'static str,
        level: &'static str,
        category: &'static str,
        code: &'static str,
        lga: &'static str,
        staff_strength: i64,
    }
    let org_specs = [
        // 6 FPO
        OrgSpec { id: "dummy-org-01", name: "National Youth Service Corps", short_name: "NYSC", org_type: "Agency", level: "Federal", category: "FPO", code: "NYSC", lga: "Lafia", staff_strength: 180 },
        OrgSpec { id: "dummy-org-02", name: "Federal Road Safety Corps", short_name: "FRSC", org_type: "Agency", level: "Federal", category: "FPO", code: "FRSC", lga: "Lafia", staff_strength: 220 },
        OrgSpec { id: "dummy-org-03", name: "Nigeria Police Force", short_name: "NPF", org_type: "Agency", level: "Federal", category: "FPO", code: "NPF", lga: "Lafia", staff_strength: 450 },
        OrgSpec { id: "dummy-org-04", name: "Nigeria Immigration Service", short_name: "NIS", org_type: "Agency", level: "Federal", category: "FPO", code: "NIS", lga: "Keffi", staff_strength: 140 },
        OrgSpec { id: "dummy-org-05", name: "Nigeria Customs Service", short_name: "NCS", org_type: "Agency", level: "Federal", category: "FPO", code: "NCS", lga: "Karu", staff_strength: 160 },
        OrgSpec { id: "dummy-org-06", name: "Federal Medical Centre", short_name: "FMC", org_type: "Parastatal", level: "Federal", category: "FPO", code: "FMC", lga: "Keffi", staff_strength: 380 },
        // 6 SPO
        OrgSpec { id: "dummy-org-07", name: "Ministry of Health", short_name: "MoH", org_type: "Ministry", level: "State", category: "SPO", code: "MOH", lga: "Lafia", staff_strength: 310 },
        OrgSpec { id: "dummy-org-08", name: "Ministry of Education", short_name: "MoE", org_type: "Ministry", level: "State", category: "SPO", code: "MOE", lga: "Lafia", staff_strength: 420 },
        OrgSpec { id: "dummy-org-09", name: "Ministry of Finance", short_name: "MoF", org_type: "Ministry", level: "State", category: "SPO", code: "MOF", lga: "Lafia", staff_strength: 195 },
        OrgSpec { id: "dummy-org-10", name: "Ministry of Justice", short_name: "MoJ", org_type: "Ministry", level: "State", category: "SPO", code: "MOJ", lga: "Lafia", staff_strength: 130 },
        OrgSpec { id: "dummy-org-11", name: "State Universal Basic Education Board", short_name: "SUBEB", org_type: "Parastatal", level: "State", category: "SPO", code: "SUBEB", lga: "Lafia", staff_strength: 290 },
        OrgSpec { id: "dummy-org-12", name: "Hospitals Management Board", short_name: "HMB", org_type: "Parastatal", level: "State", category: "SPO", code: "HMB", lga: "Lafia", staff_strength: 260 },
        // 6 LGPO
        OrgSpec { id: "dummy-org-13", name: "Lafia Local Government Council", short_name: "Lafia LGA", org_type: "LGA", level: "LGA", category: "LGPO", code: "LAFIA", lga: "Lafia", staff_strength: 240 },
        OrgSpec { id: "dummy-org-14", name: "Keffi Local Government Council", short_name: "Keffi LGA", org_type: "LGA", level: "LGA", category: "LGPO", code: "KEFFI", lga: "Keffi", staff_strength: 190 },
        OrgSpec { id: "dummy-org-15", name: "Karu Local Government Council", short_name: "Karu LGA", org_type: "LGA", level: "LGA", category: "LGPO", code: "KARU", lga: "Karu", staff_strength: 210 },
        OrgSpec { id: "dummy-org-16", name: "Akwanga Local Government Council", short_name: "Akwanga LGA", org_type: "LGA", level: "LGA", category: "LGPO", code: "AKWANGA", lga: "Akwanga", staff_strength: 165 },
        OrgSpec { id: "dummy-org-17", name: "Nasarawa Local Government Council", short_name: "Nasarawa LGA", org_type: "LGA", level: "LGA", category: "LGPO", code: "NASARAWA", lga: "Nasarawa", staff_strength: 175 },
        OrgSpec { id: "dummy-org-18", name: "Doma Local Government Council", short_name: "Doma LGA", org_type: "LGA", level: "LGA", category: "LGPO", code: "DOMA", lga: "Doma", staff_strength: 150 },
    ];

    for (idx, org) in org_specs.iter().enumerate() {
        let desk_phone = format!("0803{:07}", 2000000 + idx);
        let head_phone = format!("0805{:07}", 3000000 + idx);
        let desk_email = format!("desk.{}@ccb-demo.gov.ng", org.code.to_lowercase());
        let address = format!("Secretariat Complex, {}, State Office", org.lga);
        sqlx::query(
            "INSERT INTO organizations (
                id, name, short_name, type, level, lga, address,
                head_name, head_phone, desk_officer_name, desk_officer_phone,
                desk_officer_email, staff_strength, notes, category, code, is_dummy, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        )
        .bind(org.id)
        .bind(org.name)
        .bind(org.short_name)
        .bind(org.org_type)
        .bind(org.level)
        .bind(org.lga)
        .bind(&address)
        .bind(format!("Director General, {}", org.short_name))
        .bind(&head_phone)
        .bind(format!("Desk Officer {}", org.short_name))
        .bind(&desk_phone)
        .bind(&desk_email)
        .bind(org.staff_strength)
        .bind("Seeded test organization")
        .bind(org.category)
        .bind(org.code)
        .bind(&now)
        .bind(&now)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to seed organization {}: {e}", org.code))?;
    }

    // 3. Seed 120 declarants + 90 declarations + 25 verifications
    let first_names = [
        "Amina", "Ibrahim", "Chinedu", "Fatima", "Oluwaseun", "Musa", "Ngozi", "Yusuf",
        "Blessing", "Abdullahi", "Tunde", "Zainab", "Emeka", "Hauwa", "Samuel", "Aisha",
        "Kelechi", "Sadiq", "Funke", "Usman",
    ];
    let last_names = [
        "Bello", "Okafor", "Adeyemi", "Mohammed", "Eze", "Danladi", "Ogunleye", "Suleiman",
        "Nwosu", "Garba", "Akinwumi", "Abubakar", "Okonkwo", "Yakubu", "Balogun", "Shehu",
        "Nnamdi", "Aliyu", "Oladipo", "Hassan",
    ];
    let ranks = [
        ("Director", "GL 17"),
        ("Deputy Director", "GL 16"),
        ("Assistant Director", "GL 15"),
        ("Chief Administrative Officer", "GL 14"),
        ("Principal Accountant", "GL 12"),
        ("Senior Executive Officer", "GL 10"),
        ("Chief Superintendent", "GL 13"),
        ("Assistant Chief Officer", "GL 13"),
        ("Principal Medical Officer", "GL 14"),
        ("Senior Legal Officer", "GL 12"),
    ];
    let departments = [
        "Administration", "Finance & Accounts", "Operations", "Planning & Research",
        "Human Resources", "Legal Services", "Internal Audit", "Procurement",
    ];

    let mut decl_count: i64 = 0;
    let mut verif_count: i64 = 0;

    for i in 0..120usize {
        let org = &org_specs[i % org_specs.len()];
        let decl_id = format!("dummy-decl-{:04}", i + 1);
        let staff_id = format!("DUMMY-{:04}", i + 1);
        let fn_idx = (i * 7 + 3) % first_names.len();
        let ln_idx = (i * 11 + 5) % last_names.len();
        let full_name = format!("{} {}", first_names[fn_idx], last_names[ln_idx]);
        let (rank, gl) = ranks[i % ranks.len()];
        let dept = departments[i % departments.len()];
        let phone = format!("080{:08}", 60000000 + i);
        let email = format!(
            "{}.{}{}@demo.gov.ng",
            first_names[fn_idx].to_lowercase(),
            last_names[ln_idx].to_lowercase(),
            i + 1
        );
        let assumption_date = today - Duration::days(365 * ((i % 12) as i64 + 1) + (i as i64 * 13 % 200));

        // Determine bucket:
        // 0..70   : submitted periodic within last 4 years (0..15 overdue verification; 15..20 recently verified)
        // 70..90  : not_submitted overdue (due date in past)
        // 90..100 : not_submitted due soon (next 30 days)
        // 100..110: entry declaration recent
        // 110..115: exit declaration recent
        // 115..120: verified recently (with recent periodic declaration + verification)
        let (status, due_date, cycle_year, last_verif_date, next_verif_due, v_count): (
            &str,
            String,
            i32,
            Option<String>,
            Option<String>,
            i64,
        );

        let mut decl_to_insert: Option<(&str, NaiveDate, Option<String>, &str)> = None;
        let mut verif_to_insert: Option<(NaiveDate, &str, String, &str)> = None;

        if i < 70 {
            let days_ago = 15 + ((i as i64 * 17) % 1050);
            let sub_date = today - Duration::days(days_ago);
            let sub_str = fmt_date(sub_date);
            let next_due = add_years_iso(&sub_str, 4)?;
            cycle_year = sub_date.year();

            if i < 15 {
                // 15 declarants due/overdue for 4-year verification
                let last_v = today - Duration::days(365 * 4 + 30 + (i as i64 * 14));
                let next_v = today - Duration::days(30 + (i as i64 * 14));
                status = "submitted";
                due_date = next_due.clone();
                last_verif_date = Some(fmt_date(last_v));
                next_verif_due = Some(fmt_date(next_v));
                v_count = 1;
                decl_to_insert = Some(("periodic", sub_date, Some(next_due), "pending"));
                verif_to_insert = Some((
                    last_v,
                    "verified",
                    fmt_date(next_v),
                    "Previous 4-year cycle verification completed; now due for next cycle",
                ));
            } else if i < 20 {
                // 5 of the 10 recently verified declarants
                let last_v = today - Duration::days(20 + ((i - 15) as i64 * 35));
                let next_v = add_years_iso(&fmt_date(last_v), 4)?;
                status = "verified";
                due_date = next_due.clone();
                last_verif_date = Some(fmt_date(last_v));
                next_verif_due = Some(next_v.clone());
                v_count = 1;
                decl_to_insert = Some(("periodic", sub_date, Some(next_due), "verified"));
                verif_to_insert = Some((
                    last_v,
                    "verified",
                    next_v,
                    "Assets verified and cleared during routine review",
                ));
            } else {
                status = "submitted";
                due_date = next_due.clone();
                last_verif_date = None;
                next_verif_due = None;
                v_count = 0;
                decl_to_insert = Some(("periodic", sub_date, Some(next_due), "pending"));
            }
        } else if i < 90 {
            // 20 not submitted overdue
            let overdue_days = 12 + ((i - 70) as i64 * 17);
            let due = today - Duration::days(overdue_days);
            status = "not_submitted";
            due_date = fmt_date(due);
            cycle_year = due.year();
            last_verif_date = None;
            next_verif_due = None;
            v_count = 0;
        } else if i < 100 {
            // 10 not submitted due soon (next 5..28 days)
            let soon_days = 5 + ((i - 90) as i64 * 2);
            let due = today + Duration::days(soon_days);
            status = "not_submitted";
            due_date = fmt_date(due);
            cycle_year = due.year();
            last_verif_date = None;
            next_verif_due = None;
            v_count = 0;
        } else if i < 110 {
            // 10 entry declarations recent
            let days_ago = 5 + ((i - 100) as i64 * 9);
            let sub_date = today - Duration::days(days_ago);
            let sub_str = fmt_date(sub_date);
            let next_due = add_years_iso(&sub_str, 4)?;
            status = "submitted";
            due_date = next_due.clone();
            cycle_year = sub_date.year();
            last_verif_date = None;
            next_verif_due = None;
            v_count = 0;
            decl_to_insert = Some(("entry", sub_date, Some(next_due), "pending"));
        } else if i < 115 {
            // 5 exit declarations recent
            let days_ago = 15 + ((i - 110) as i64 * 20);
            let sub_date = today - Duration::days(days_ago);
            status = "submitted";
            due_date = fmt_date(sub_date);
            cycle_year = sub_date.year();
            last_verif_date = None;
            next_verif_due = None;
            v_count = 0;
            decl_to_insert = Some(("exit", sub_date, None, "pending"));
        } else {
            // 5 verified recently (with recent periodic declaration + verification)
            let days_ago = 60 + ((i - 115) as i64 * 40);
            let sub_date = today - Duration::days(days_ago);
            let sub_str = fmt_date(sub_date);
            let next_due = add_years_iso(&sub_str, 4)?;
            let last_v = today - Duration::days(15 + ((i - 115) as i64 * 30));
            let next_v = add_years_iso(&fmt_date(last_v), 4)?;
            status = "verified";
            due_date = next_due.clone();
            cycle_year = sub_date.year();
            last_verif_date = Some(fmt_date(last_v));
            next_verif_due = Some(next_v.clone());
            v_count = 1;
            decl_to_insert = Some(("periodic", sub_date, Some(next_due), "verified"));
            verif_to_insert = Some((
                last_v,
                if i == 119 { "cleared" } else { "verified" },
                next_v,
                "Physical and documentary verification completed",
            ));
        }

        let reg_no = format!("CCB/{}/{:04}", state_code, i + 1);
        let remarks_pool = [
            "Original sworn affidavit sighted and filed",
            "Submitted within statutory period",
            "Follow-up reminder issued via MDA desk officer",
            "Promoted recently; updated rank verified",
            "Cleared during routine compliance check",
        ];
        let remark: Option<&str> = if i % 3 == 0 {
            Some(remarks_pool[(i / 3) % remarks_pool.len()])
        } else {
            None
        };

        sqlx::query(
            "INSERT INTO declarants (
                id, organization_id, full_name, staff_id, registration_no, rank, grade_level,
                department, phone, email, date_of_assumption, date_due_for_declaration,
                declaration_cycle_year, status, notes, remarks, category, lga,
                last_verification_date, next_verification_due, verification_count,
                is_dummy, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        )
        .bind(&decl_id)
        .bind(org.id)
        .bind(&full_name)
        .bind(&staff_id)
        .bind(&reg_no)
        .bind(rank)
        .bind(gl)
        .bind(dept)
        .bind(&phone)
        .bind(&email)
        .bind(fmt_date(assumption_date))
        .bind(&due_date)
        .bind(cycle_year)
        .bind(status)
        .bind("Seeded test declarant")
        .bind(remark)
        .bind(org.category)
        .bind(org.lga)
        .bind(last_verif_date.as_deref())
        .bind(next_verif_due.as_deref())
        .bind(v_count)
        .bind(&now)
        .bind(&now)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to seed declarant {staff_id}: {e}"))?;

        if let Some((dtype, sub_date, next_due, verif_status)) = decl_to_insert {
            let org_seg = if org.category == "LGPO" {
                sanitize_ref_segment(org.lga)
            } else {
                sanitize_ref_segment(org.code)
            };
            let year2: i64 = (sub_date.year() % 100) as i64;

            sqlx::query(
                "INSERT INTO reference_sequences (category, state_code, org_code, year2, last_number)
                 VALUES (?, ?, ?, ?, 1)
                 ON CONFLICT(category, state_code, org_code, year2)
                 DO UPDATE SET last_number = last_number + 1",
            )
            .bind(org.category)
            .bind(&state_code)
            .bind(&org_seg)
            .bind(year2)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to increment sequence for {staff_id}: {e}"))?;

            let seq_num: i64 = sqlx::query_scalar(
                "SELECT last_number FROM reference_sequences
                 WHERE category = ? AND state_code = ? AND org_code = ? AND year2 = ?",
            )
            .bind(org.category)
            .bind(&state_code)
            .bind(&org_seg)
            .bind(year2)
            .fetch_one(&mut *tx)
            .await
            .map_err(|e| format!("Failed to read sequence for {staff_id}: {e}"))?;

            let ref_no = format!(
                "{}/{}/{}/{:02}/{:06}",
                org.category, state_code, org_seg, year2, seq_num
            );
            let sub_str = fmt_date(sub_date);
            let sworn_str = fmt_date(sub_date - Duration::days(2 + (i as i64 % 4)));
            let dec_id = format!("dummy-dec-{:04}", decl_count + 1);

            sqlx::query(
                "INSERT INTO declarations (
                    id, declarant_id, organization_id, declaration_type, form_serial_number,
                    slip_number, reference_no, copies, received_date, date_issued, date_submitted,
                    date_sworn_to_court, received_by_user_id, received_by_name, verification_status, next_due_date,
                    notes, is_void, is_dummy, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)",
            )
            .bind(&dec_id)
            .bind(&decl_id)
            .bind(org.id)
            .bind(dtype)
            .bind(format!("CCB1-{:05}", i + 1001))
            .bind(&ref_no)
            .bind(&ref_no)
            .bind(&sub_str)
            .bind(&sub_str)
            .bind(&sub_str)
            .bind(&sworn_str)
            .bind(admin_id.as_deref())
            .bind(&admin_name)
            .bind(verif_status)
            .bind(next_due.as_deref())
            .bind("Seeded test declaration")
            .bind(&now)
            .bind(&now)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to seed declaration {ref_no}: {e}"))?;

            decl_count += 1;
        }

        if let Some((v_date, v_result, v_next, v_notes)) = verif_to_insert {
            let vid = format!("dummy-verif-{:04}", verif_count + 1);
            sqlx::query(
                "INSERT INTO verifications (
                    id, declarant_id, verified_date, verified_by_user_id, verified_by_name,
                    result, notes, next_due_date, is_dummy, created_at, updated_at
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
            )
            .bind(&vid)
            .bind(&decl_id)
            .bind(fmt_date(v_date))
            .bind("dummy-user-verification")
            .bind("Test Verification Officer")
            .bind(v_result)
            .bind(v_notes)
            .bind(&v_next)
            .bind(&now)
            .bind(&now)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to seed verification {vid}: {e}"))?;

            verif_count += 1;
        }
    }

    // 4. Seed 12 visits (upcoming planned, overdue planned, in_progress, completed, cancelled)
    let visit_specs: [(usize, i64, &str, &str, i64, i64, Option<&str>, Option<&str>); 12] = [
        (0, 7, "verification", "planned", 0, 0, None, None),
        (6, 18, "sensitization", "planned", 0, 0, None, None),
        (12, 32, "follow_up", "planned", 0, 0, None, None),
        (1, -14, "verification", "planned", 0, 0, None, None),
        (7, -35, "investigation", "planned", 0, 0, None, None),
        (2, 0, "verification", "in_progress", 6, 2, Some("Ongoing verification exercise"), Some("Staff records under review")),
        (8, -2, "follow_up", "in_progress", 4, 1, Some("Follow-up on pending officers"), Some("Desk officer submitting updated nominal roll")),
        (3, -22, "verification", "completed", 18, 3, Some("Completed 4-year verification"), Some("3 officers issued compliance notices")),
        (9, -45, "sensitization", "completed", 25, 0, Some("High turnout across departments"), Some("Desk officer trained on Form CCB 1")),
        (13, -68, "verification", "completed", 14, 4, Some("Council verification completed"), Some("4 overdue staff scheduled for follow-up")),
        (14, -105, "follow_up", "completed", 11, 1, Some("Follow-up compliance improved to 92%"), Some("1 officer transferred out of state")),
        (4, -28, "investigation", "cancelled", 0, 0, Some("Rescheduled due to official engagement"), None),
    ];
    for (idx, (org_i, day_offset, purpose, vstatus, v_cnt, d_cnt, outcome, findings)) in
        visit_specs.iter().enumerate()
    {
        let vid = format!("dummy-visit-{:02}", idx + 1);
        let vdate = today + Duration::days(*day_offset);
        let follow_up = if *vstatus == "completed" {
            Some(add_years_iso(&fmt_date(vdate), 4)?)
        } else {
            None
        };
        let team_json = serde_json::json!([
            "Test Verification Officer",
            "Test Registry Officer",
            "State Desk Lead"
        ])
        .to_string();

        sqlx::query(
            "INSERT INTO visits (
                id, organization_id, visit_date, team_members, purpose, status,
                outcome, findings, verified_count, defaulted_count, follow_up_date,
                notes, created_by_user_id, created_by_name, is_dummy, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        )
        .bind(&vid)
        .bind(org_specs[*org_i].id)
        .bind(fmt_date(vdate))
        .bind(&team_json)
        .bind(*purpose)
        .bind(*vstatus)
        .bind(*outcome)
        .bind(*findings)
        .bind(*v_cnt)
        .bind(*d_cnt)
        .bind(follow_up.as_deref())
        .bind("Seeded test compliance visit")
        .bind("dummy-user-verification")
        .bind("Test Verification Officer")
        .bind(&now)
        .bind(&now)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to seed visit {vid}: {e}"))?;
    }

    // 5. Seed 15 activities
    let activity_specs: [(&str, &str, i64, &str, Option<usize>, &str, i64, Option<&str>); 15] = [
        ("Asset Declaration Sensitization Workshop", "sensitization", -95, "Lafia Secretariat Hall", Some(6), "completed", 85, Some("85 officers sensitized on 4-year cycle")),
        ("Desk Officers Quarterly Training", "training", -75, "CCB State Office Conference Room", Some(7), "completed", 42, Some("All MDA desk officers updated on Form CCB 1")),
        ("Federal Agencies Compliance Meeting", "meeting", -60, "NYSC State Secretariat", Some(0), "completed", 28, Some("Agreed submission timeline for new intakes")),
        ("LGA Asset Verification Inspection", "inspection", -50, "Keffi LGA Secretariat", Some(13), "completed", 34, Some("Verified 34 council officials")),
        ("Public Service Ethics Workshop", "workshop", -40, "Ministry of Justice Auditorium", Some(9), "completed", 64, Some("Distributed Code of Conduct handbooks")),
        ("Annual Anti-Corruption Conference", "conference", -30, "State Banquet Hall, Lafia", None, "completed", 150, Some("Stakeholder communique issued")),
        ("Hospital Management Sensitization", "sensitization", -20, "FMC Keffi Conference Hall", Some(5), "completed", 72, Some("Medical officers briefed on declaration rules")),
        ("SUBEB Compliance Review Meeting", "meeting", -12, "SUBEB Headquarters, Lafia", Some(10), "completed", 22, Some("Nominal roll reconciled")),
        ("FRSC Sector Command Inspection", "inspection", -6, "FRSC Sector Command, Lafia", Some(1), "completed", 30, Some("All senior officers compliant")),
        ("Ongoing LGA Verification Drive", "inspection", 0, "Karu LGA Council", Some(14), "in_progress", 40, Some("Day 2 of verification exercise")),
        ("Upcoming New Entrants Training", "training", 8, "CCB State Office", Some(8), "planned", 50, None),
        ("Akwanga Council Sensitization", "sensitization", 16, "Akwanga Town Hall", Some(15), "planned", 90, None),
        ("Q2 Desk Officers Coordination Meeting", "meeting", 24, "CCB State Office", None, "planned", 35, None),
        ("Doma LGA Compliance Workshop", "workshop", 35, "Doma Council Hall", Some(17), "planned", 60, None),
        ("Postponed Customs Briefing", "meeting", -18, "NCS Area Office, Karu", Some(4), "cancelled", 0, Some("Rescheduled by agency command")),
    ];
    for (idx, (title, atype, day_offset, loc, org_opt, astatus, attendees, outcome)) in
        activity_specs.iter().enumerate()
    {
        let aid = format!("dummy-act-{:02}", idx + 1);
        let adate = today + Duration::days(*day_offset);
        let org_id = org_opt.map(|oi| org_specs[oi].id);
        sqlx::query(
            "INSERT INTO activities (
                id, title, type, date, location, organization_id,
                description, attendees_count, outcome, status,
                created_by_user_id, created_by_name, is_dummy, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)",
        )
        .bind(&aid)
        .bind(*title)
        .bind(*atype)
        .bind(fmt_date(adate))
        .bind(*loc)
        .bind(org_id)
        .bind(format!("Seeded test activity: {}", title))
        .bind(*attendees)
        .bind(*outcome)
        .bind(*astatus)
        .bind("dummy-user-verification")
        .bind("Test Verification Officer")
        .bind(&now)
        .bind(&now)
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to seed activity {aid}: {e}"))?;
    }

    let counts = DummyCounts {
        organizations: org_specs.len() as i64,
        declarants: 120,
        declarations: decl_count,
        verifications: verif_count,
        visits: visit_specs.len() as i64,
        activities: activity_specs.len() as i64,
        users: user_specs.len() as i64,
    };

    // Audit log
    let audit_id = Uuid::new_v4().to_string();
    let details = serde_json::json!({
        "state_code_used": state_code,
        "organizations": counts.organizations,
        "declarants": counts.declarants,
        "declarations": counts.declarations,
        "verifications": counts.verifications,
        "visits": counts.visits,
        "activities": counts.activities,
        "users": counts.users,
    })
    .to_string();

    sqlx::query(
        "INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
         VALUES (?, ?, ?, 'seed_dummy_data', 'system', 'dummy_seed', ?, ?)",
    )
    .bind(&audit_id)
    .bind(input.user_id.as_deref())
    .bind(input.user_name.as_deref().unwrap_or("Director"))
    .bind(&details)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to write seed audit log: {e}"))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit seed_dummy_data transaction: {e}"))?;

    Ok(SeedDummyResult {
        counts,
        state_code_used: state_code,
        test_users,
    })
}

#[tauri::command]
pub async fn clear_dummy_data(
    app: tauri::AppHandle,
    input: DummyActionInput,
) -> Result<ClearDummyResult, String> {
    if input.user_role.as_deref() != Some("director") {
        return Err("Only Director can clear dummy test data.".to_string());
    }

    let mut conn = open_sqlite_conn(&app).await?;
    let mut tx = conn
        .begin()
        .await
        .map_err(|e| format!("Failed to begin clear_dummy_data transaction: {e}"))?;

    // Collect reference buckets touched by dummy declarations before deleting them
    let dummy_refs: Vec<String> = sqlx::query_scalar(
        "SELECT COALESCE(reference_no, slip_number) FROM declarations WHERE COALESCE(is_dummy, 0) = 1",
    )
    .fetch_all(&mut *tx)
    .await
    .map_err(|e| format!("Failed to read dummy declaration references: {e}"))?;

    // Delete strictly in FK-safe child-to-parent order, ONLY is_dummy = 1
    let del_verif = sqlx::query("DELETE FROM verifications WHERE COALESCE(is_dummy, 0) = 1")
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to delete dummy verifications: {e}"))?
        .rows_affected() as i64;

    let del_decl = sqlx::query("DELETE FROM declarations WHERE COALESCE(is_dummy, 0) = 1")
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to delete dummy declarations: {e}"))?
        .rows_affected() as i64;

    let del_visits = sqlx::query("DELETE FROM visits WHERE COALESCE(is_dummy, 0) = 1")
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to delete dummy visits: {e}"))?
        .rows_affected() as i64;

    let del_acts = sqlx::query("DELETE FROM activities WHERE COALESCE(is_dummy, 0) = 1")
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to delete dummy activities: {e}"))?
        .rows_affected() as i64;

    let del_declarants = sqlx::query("DELETE FROM declarants WHERE COALESCE(is_dummy, 0) = 1")
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to delete dummy declarants: {e}"))?
        .rows_affected() as i64;

    let del_orgs = sqlx::query("DELETE FROM organizations WHERE COALESCE(is_dummy, 0) = 1")
        .execute(&mut *tx)
        .await
        .map_err(|e| format!("Failed to delete dummy organizations: {e}"))?
        .rows_affected() as i64;

    let del_users = sqlx::query(
        "DELETE FROM users WHERE COALESCE(is_dummy, 0) = 1 AND username != 'admin'",
    )
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to delete dummy users: {e}"))?
    .rows_affected() as i64;

    // Reset reference_sequences entries created by dummy data while preserving real sequences
    let mut touched_buckets = std::collections::HashSet::<(String, String, String, i64)>::new();
    for r in &dummy_refs {
        let parts: Vec<&str> = r.split('/').collect();
        if parts.len() == 5 {
            if let Ok(y2) = parts[3].parse::<i64>() {
                touched_buckets.insert((
                    parts[0].to_string(),
                    parts[1].to_string(),
                    parts[2].to_string(),
                    y2,
                ));
            }
        }
    }

    for (cat, st, org_c, y2) in touched_buckets {
        let prefix = format!("{}/{}/{}/{:02}/", cat, st, org_c, y2);
        let real_refs: Vec<String> = sqlx::query_scalar(
            "SELECT COALESCE(reference_no, slip_number) FROM declarations
             WHERE COALESCE(is_dummy, 0) = 0
               AND COALESCE(reference_no, slip_number) LIKE ?",
        )
        .bind(format!("{prefix}%"))
        .fetch_all(&mut *tx)
        .await
        .map_err(|e| format!("Failed to check remaining real references: {e}"))?;

        let max_real: i64 = real_refs
            .iter()
            .filter_map(|rf| rf.rsplit('/').next().and_then(|n| n.parse::<i64>().ok()))
            .max()
            .unwrap_or(0);

        if max_real == 0 {
            sqlx::query(
                "DELETE FROM reference_sequences
                 WHERE category = ? AND state_code = ? AND org_code = ? AND year2 = ?",
            )
            .bind(&cat)
            .bind(&st)
            .bind(&org_c)
            .bind(y2)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to reset dummy sequence: {e}"))?;
        } else {
            sqlx::query(
                "UPDATE reference_sequences SET last_number = ?
                 WHERE category = ? AND state_code = ? AND org_code = ? AND year2 = ?",
            )
            .bind(max_real)
            .bind(&cat)
            .bind(&st)
            .bind(&org_c)
            .bind(y2)
            .execute(&mut *tx)
            .await
            .map_err(|e| format!("Failed to recalculate sequence: {e}"))?;
        }
    }

    let deleted = DummyCounts {
        organizations: del_orgs,
        declarants: del_declarants,
        declarations: del_decl,
        verifications: del_verif,
        visits: del_visits,
        activities: del_acts,
        users: del_users,
    };

    // Audit log
    let audit_id = Uuid::new_v4().to_string();
    let now = now_iso();
    let details = serde_json::json!({
        "deleted_organizations": deleted.organizations,
        "deleted_declarants": deleted.declarants,
        "deleted_declarations": deleted.declarations,
        "deleted_verifications": deleted.verifications,
        "deleted_visits": deleted.visits,
        "deleted_activities": deleted.activities,
        "deleted_users": deleted.users,
    })
    .to_string();

    sqlx::query(
        "INSERT INTO audit_logs (id, user_id, user_name, action, entity, entity_id, details, created_at)
         VALUES (?, ?, ?, 'clear_dummy_data', 'system', 'dummy_seed', ?, ?)",
    )
    .bind(&audit_id)
    .bind(input.user_id.as_deref())
    .bind(input.user_name.as_deref().unwrap_or("Director"))
    .bind(&details)
    .bind(&now)
    .execute(&mut *tx)
    .await
    .map_err(|e| format!("Failed to write clear audit log: {e}"))?;

    tx.commit()
        .await
        .map_err(|e| format!("Failed to commit clear_dummy_data transaction: {e}"))?;

    Ok(ClearDummyResult { deleted })
}
