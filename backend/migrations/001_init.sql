-- QuiCut initial SQLite schema

CREATE TABLE IF NOT EXISTS projects (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    default_ratio TEXT NOT NULL DEFAULT '16:9',
    fps INTEGER NOT NULL DEFAULT 30,
    timeline_json TEXT NOT NULL,
    thumbnail_path TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS media_assets (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    name TEXT NOT NULL,
    media_type TEXT NOT NULL, -- 'video' | 'image' | 'audio'
    mime_type TEXT NOT NULL,
    file_path TEXT NOT NULL,
    proxy_path TEXT,
    thumbnail_path TEXT,
    waveform_json TEXT,
    duration_ms INTEGER NOT NULL DEFAULT 0,
    width INTEGER NOT NULL DEFAULT 0,
    height INTEGER NOT NULL DEFAULT 0,
    has_audio INTEGER NOT NULL DEFAULT 0,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    proxy_status TEXT NOT NULL DEFAULT 'ready', -- 'pending' | 'processing' | 'ready' | 'failed'
    created_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS export_jobs (
    id TEXT PRIMARY KEY,
    project_id TEXT NOT NULL,
    aspect_ratio TEXT NOT NULL, -- '16:9' | '9:16' | '1:1' | '4:5'
    resolution TEXT NOT NULL,   -- '720p' | '1080p'
    fps INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'queued', -- 'queued' | 'running' | 'completed' | 'failed'
    progress INTEGER NOT NULL DEFAULT 0,
    output_path TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_media_project ON media_assets(project_id);
CREATE INDEX IF NOT EXISTS idx_export_project ON export_jobs(project_id);

-- Non-secret installation identifier and last validated registration. No OAuth tokens.
CREATE TABLE IF NOT EXISTS agent_registration (
    slot INTEGER PRIMARY KEY CHECK (slot = 1),
    host TEXT NOT NULL,
    client TEXT,
    subject_hash TEXT
);
