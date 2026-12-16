# GuidelineIQ Backend Server Startup Guide

This guide lists all prerequisites, configuration files, and scripts that must be prepared and executed **before** starting the GuidelineIQ backend server.

> **Important:** The backend server no longer executes any DDL (`CREATE DATABASE`, `CREATE TABLE`, `ALTER TABLE`) on startup. Database and table creation must be run explicitly via the standalone scripts below.

---

## 1. Prerequisites

1. **Python Virtual Environment & Dependencies**
   From the project root or `backend/` directory, activate `.venv` and install dependencies:
   ```powershell
   ..\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
2. **SQL Server & ODBC Driver**
   - Ensure Microsoft SQL Server is running and reachable.
   - Ensure **ODBC Driver 18 for SQL Server** is installed (required by `mssql+aioodbc` in `DATABASE_URL`).

---

## 2. Configuration File (`backend/.env`)

Verify `backend/.env` before running any scripts or starting the server:

| Variable | Purpose | Example |
| :--- | :--- | :--- |
| `BACKEND_PORT` | Port used by `run_guidelineiq_server.py` / Uvicorn | `8003` |
| `DATABASE_URL` | Full async SQL Server connection string (must point to target DB, e.g. `guidelineiq_db`, **not** `master`) | `mssql+aioodbc://sa:Loandna%402026@localhost:1433/guidelineiq_db?driver=ODBC+Driver+18+for+SQL+Server&TrustServerCertificate=yes&MARS_Connection=Yes` |
| `JWT_SECRET_KEY` | Secret key for JWT signing | `guidelineiq_secert_key` |
| `ADMIN_USERNAME` | Default admin username (used by `seed_admin.py`) | `admin` |
| `ADMIN_EMAIL` | Default admin email (used by `seed_admin.py`) | `admin@admin.com` |
| `ADMIN_PASSWORD` | Default admin password (used by `seed_admin.py`) | `admin@123` |
| `APP_ROOT_PATH` | Reverse-proxy prefix on QA (`/api`), leave empty for local dev | `/api` |

> **Note:** Special characters in the database password inside `DATABASE_URL` must be URL-encoded (e.g., `@` -> `%40`).

---

## 3. Pre-Startup Scripts (Run in Order from `backend/`)

Run these scripts once on initial setup (or after schema updates):

### Step 1: Create the Database
Reads `DATABASE_URL` from `.env`, connects to `master`, and creates the target database (`guidelineiq_db`) if it does not already exist:
```powershell
cd backend
python create_db.py
```

### Step 2: Create Tables & Indexes
Reads `sql/create_tables.sql` and creates all 12 tables and indexes in `guidelineiq_db` idempotently (`IF NOT EXISTS`):
```powershell
python create_tables.py
```

### Step 3: Seed Initial Data (Optional Manual Run)
The following scripts run **automatically** during app startup (`main.py` `lifespan`), but can also be run manually beforehand if needed:
- **Admin user** (uses `ADMIN_USERNAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` from `.env`):
  ```powershell
  python scripts/seed_admin.py
  ```
- **Guideline types & parameters** (reads `backend/guideline_type_parameters.xlsx`):
  ```powershell
  python scripts/seed_parameters.py
  ```
- **Default prompts** (one-time migration if `default_prompts` table is empty):
  ```powershell
  python scripts/migration_seed_default_prompts.py
  ```

---

## 4. Start the Backend Server

From `backend/`:
```powershell
python run_guidelineiq_server.py
```
`run_guidelineiq_server.py` loads `.env` and starts Uvicorn for `main:app` on `0.0.0.0:$BACKEND_PORT` (default `8003`), which tests database connectivity (`SELECT 1` via `init_db()`) and runs `seed_admin()` and `seed_parameters()`.

Alternatively, start Uvicorn directly:
```powershell
uvicorn main:app --host 0.0.0.0 --port 8003 --reload
```

### Verify Startup
- Health endpoint: `GET http://localhost:8003/`
- API docs: `http://localhost:8003/docs`
- Startup logs: check `backend/logs/app.log` for `Successfully connected to the database!` and `Application started successfully`.
