-- GuidelineIQ SQL Server Table Creation Script
-- Run via: python create_tables.py

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'users')
BEGIN
    CREATE TABLE users (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        email NVARCHAR(255) NOT NULL UNIQUE,
        username NVARCHAR(255) NULL UNIQUE,
        hashed_password NVARCHAR(255) NOT NULL,
        full_name NVARCHAR(255) NULL,
        role NVARCHAR(50) NULL DEFAULT 'user',
        is_active BIT NULL DEFAULT 1,
        is_admin BIT NULL DEFAULT 0,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET()
    );
    CREATE INDEX ix_users_email ON users (email);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'user_settings')
BEGIN
    CREATE TABLE user_settings (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        user_id NVARCHAR(36) NOT NULL UNIQUE,
        settings_json NVARCHAR(MAX) NULL,
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        CONSTRAINT fk_user_settings_user FOREIGN KEY (user_id) REFERENCES users(id)
    );
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'ingest_history')
BEGIN
    CREATE TABLE ingest_history (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        user_id NVARCHAR(36) NOT NULL,
        username NVARCHAR(255) NULL,
        investor NVARCHAR(255) NULL,
        version NVARCHAR(255) NULL,
        uploaded_file NVARCHAR(MAX) NULL,
        extracted_file NVARCHAR(MAX) NULL,
        preview_data NVARCHAR(MAX) NULL,
        effective_date NVARCHAR(255) NULL,
        expiry_date NVARCHAR(255) NULL,
        gridfs_file_id NVARCHAR(255) NULL,
        pdf_files NVARCHAR(MAX) NULL,
        page_range NVARCHAR(255) NULL,
        guideline_type NVARCHAR(255) NULL,
        program_type NVARCHAR(255) NULL,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        CONSTRAINT fk_ingest_history_user FOREIGN KEY (user_id) REFERENCES users(id)
    );
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'compare_history')
BEGIN
    CREATE TABLE compare_history (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        user_id NVARCHAR(36) NOT NULL,
        username NVARCHAR(255) NULL,
        session_id NVARCHAR(255) NULL,
        investor NVARCHAR(255) NULL,
        version NVARCHAR(255) NULL,
        uploaded_file1 NVARCHAR(MAX) NULL,
        uploaded_file2 NVARCHAR(MAX) NULL,
        extracted_file NVARCHAR(MAX) NULL,
        preview_data NVARCHAR(MAX) NULL,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        CONSTRAINT fk_compare_history_user FOREIGN KEY (user_id) REFERENCES users(id)
    );
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'user_prompts')
BEGIN
    CREATE TABLE user_prompts (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        user_id NVARCHAR(36) NOT NULL UNIQUE,
        ingest_prompts NVARCHAR(MAX) NULL,
        compare_prompts NVARCHAR(MAX) NULL,
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        CONSTRAINT fk_user_prompts_user FOREIGN KEY (user_id) REFERENCES users(id)
    );
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'default_prompts')
BEGIN
    CREATE TABLE default_prompts (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        ingest_prompts NVARCHAR(MAX) NULL,
        compare_prompts NVARCHAR(MAX) NULL,
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET()
    );
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'chat_conversations')
BEGIN
    CREATE TABLE chat_conversations (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        session_id NVARCHAR(255) NOT NULL,
        title NVARCHAR(255) NULL,
        last_message NVARCHAR(MAX) NULL,
        message_count INT NULL DEFAULT 0,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET()
    );
    CREATE INDEX ix_chat_conversations_session_id ON chat_conversations (session_id);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'chat_sessions')
BEGIN
    CREATE TABLE chat_sessions (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        session_id NVARCHAR(255) NOT NULL,
        conversation_id NVARCHAR(36) NULL,
        role NVARCHAR(50) NOT NULL,
        content NVARCHAR(MAX) NOT NULL,
        timestamp DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        CONSTRAINT fk_chat_sessions_conversation FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id)
    );
    CREATE INDEX ix_chat_sessions_session_id ON chat_sessions (session_id);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'files')
BEGIN
    CREATE TABLE files (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        filename NVARCHAR(255) NOT NULL,
        content_type NVARCHAR(255) NULL,
        content VARBINARY(MAX) NOT NULL,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET()
    );
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'guideline_types')
BEGIN
    CREATE TABLE guideline_types (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        name NVARCHAR(255) NOT NULL UNIQUE,
        description NVARCHAR(MAX) NULL,
        color NVARCHAR(50) NULL,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET()
    );
    CREATE INDEX ix_guideline_types_name ON guideline_types (name);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'investors')
BEGIN
    CREATE TABLE investors (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        name NVARCHAR(255) NOT NULL UNIQUE,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET()
    );
    CREATE INDEX ix_investors_name ON investors (name);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'dscr_parameters')
BEGIN
    CREATE TABLE dscr_parameters (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        parameter NVARCHAR(255) NOT NULL,
        category NVARCHAR(255) NOT NULL,
        subcategory NVARCHAR(255) NULL,
        ppe_field NVARCHAR(255) NULL,
        guideline_type NVARCHAR(MAX) NULL,
        investor_id NVARCHAR(36) NULL,
        is_active BIT NULL DEFAULT 1,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        CONSTRAINT fk_dscr_parameters_investor FOREIGN KEY (investor_id) REFERENCES investors(id) ON DELETE CASCADE
    );
    CREATE INDEX ix_dscr_parameters_parameter ON dscr_parameters (parameter);
    CREATE INDEX ix_dscr_parameters_category ON dscr_parameters (category);
    CREATE INDEX ix_dscr_parameters_investor_id ON dscr_parameters (investor_id);
    CREATE INDEX ix_dscr_params_investor_cat_name ON dscr_parameters (investor_id, category, parameter);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'glr_registries')
BEGIN
    CREATE TABLE glr_registries (
        id NVARCHAR(64) NOT NULL PRIMARY KEY,
        guideline_id NVARCHAR(255) NOT NULL,
        guideline_name NVARCHAR(500) NOT NULL,
        version_label NVARCHAR(255) NULL,
        lender NVARCHAR(255) NULL,
        prompt_version NVARCHAR(64) NULL,
        registry_json NVARCHAR(MAX) NOT NULL,
        rejected_json NVARCHAR(MAX) NULL,
        log_json NVARCHAR(MAX) NULL,
        created_by NVARCHAR(255) NULL,
        created_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        updated_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET()
    );
    CREATE INDEX ix_glr_registries_guideline_id ON glr_registries (guideline_id);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'glr_rule_reviews')
BEGIN
    CREATE TABLE glr_rule_reviews (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        registry_id NVARCHAR(64) NOT NULL,
        rule_id NVARCHAR(128) NOT NULL,
        from_status NVARCHAR(64) NULL,
        to_status NVARCHAR(64) NOT NULL,
        changed_by NVARCHAR(255) NOT NULL,
        changed_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        comment NVARCHAR(MAX) NULL,
        CONSTRAINT fk_glr_rule_reviews_registry FOREIGN KEY (registry_id) REFERENCES glr_registries(id) ON DELETE CASCADE
    );
    CREATE INDEX ix_glr_rule_reviews_reg_rule ON glr_rule_reviews (registry_id, rule_id);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'glr_runs')
BEGIN
    CREATE TABLE glr_runs (
        id NVARCHAR(64) NOT NULL PRIMARY KEY,
        registry_id NVARCHAR(64) NOT NULL,
        tape_filename NVARCHAR(500) NOT NULL,
        started_by NVARCHAR(255) NULL,
        started_at DATETIMEOFFSET NULL DEFAULT SYSDATETIMEOFFSET(),
        status NVARCHAR(64) NOT NULL DEFAULT 'completed',
        summary_json NVARCHAR(MAX) NOT NULL,
        loan_list_json NVARCHAR(MAX) NOT NULL,
        loan_list_xlsx_path NVARCHAR(1000) NULL,
        CONSTRAINT fk_glr_runs_registry FOREIGN KEY (registry_id) REFERENCES glr_registries(id) ON DELETE CASCADE
    );
    CREATE INDEX ix_glr_runs_registry_id ON glr_runs (registry_id);
END;

IF NOT EXISTS (SELECT * FROM sys.tables WHERE name = 'glr_run_loans')
BEGIN
    CREATE TABLE glr_run_loans (
        id NVARCHAR(36) NOT NULL PRIMARY KEY,
        run_id NVARCHAR(64) NOT NULL,
        loan_ref NVARCHAR(128) NOT NULL,
        outcome NVARCHAR(32) NOT NULL,
        fail_count INT NOT NULL DEFAULT 0,
        review_count INT NOT NULL DEFAULT 0,
        pass_count INT NOT NULL DEFAULT 0,
        data_missing_count INT NOT NULL DEFAULT 0,
        detail_json NVARCHAR(MAX) NOT NULL,
        pdf_path NVARCHAR(1000) NULL,
        CONSTRAINT fk_glr_run_loans_run FOREIGN KEY (run_id) REFERENCES glr_runs(id) ON DELETE CASCADE
    );
    CREATE INDEX ix_glr_run_loans_run_outcome ON glr_run_loans (run_id, outcome);
END;
