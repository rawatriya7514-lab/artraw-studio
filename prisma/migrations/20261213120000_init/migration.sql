-- Artraw Studio initial schema (SQLite).
-- Generated to match prisma/schema.prisma. Applied by the repo migrator
-- (server/lib/db.js) because the Prisma migrate engine binary does not run
-- on Termux/Android; on a normal Linux/macOS host `prisma migrate deploy`
-- applies this same file.

CREATE TABLE "Users" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "username" TEXT NOT NULL,
    "email" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "Users_username_key" ON "Users"("username");
CREATE UNIQUE INDEX "Users_email_key" ON "Users"("email");

CREATE TABLE "Projects" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "user_id" INTEGER NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'Untitled Project',
    "bpm" REAL NOT NULL DEFAULT 120,
    "time_signature" TEXT NOT NULL DEFAULT '4/4',
    "master_volume" REAL NOT NULL DEFAULT 82,
    "snapshot_json" TEXT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    CONSTRAINT "Projects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "Users" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Projects_user_id_idx" ON "Projects"("user_id");

CREATE TABLE "Tracks" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_id" INTEGER NOT NULL,
    "client_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'audio',
    "order_index" INTEGER NOT NULL DEFAULT 0,
    "volume" REAL NOT NULL DEFAULT 78,
    "pan" REAL NOT NULL DEFAULT 0,
    "is_muted" BOOLEAN NOT NULL DEFAULT false,
    "is_solo" BOOLEAN NOT NULL DEFAULT false,
    "is_armed" BOOLEAN NOT NULL DEFAULT false,
    "color" TEXT,
    "fx_chain_json" TEXT NOT NULL DEFAULT '{}',
    CONSTRAINT "Tracks_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "Projects" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Tracks_project_id_client_id_key" ON "Tracks"("project_id", "client_id");
CREATE INDEX "Tracks_project_id_order_index_idx" ON "Tracks"("project_id", "order_index");

CREATE TABLE "AudioClips" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "track_id" INTEGER NOT NULL,
    "client_id" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT 'Clip',
    "file_url" TEXT,
    "start_time_seconds" REAL NOT NULL DEFAULT 0,
    "offset_seconds" REAL NOT NULL DEFAULT 0,
    "duration_seconds" REAL NOT NULL DEFAULT 0,
    "start_beats" REAL NOT NULL DEFAULT 0,
    "length_beats" REAL NOT NULL DEFAULT 0,
    "offset_beats" REAL NOT NULL DEFAULT 0,
    "source_length_beats" REAL NOT NULL DEFAULT 0,
    "source_bpm" REAL,
    "kind" TEXT NOT NULL DEFAULT 'audio',
    "seed" INTEGER,
    "waveform_peaks_json" TEXT,
    CONSTRAINT "AudioClips_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "Tracks" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AudioClips_track_id_client_id_key" ON "AudioClips"("track_id", "client_id");
CREATE INDEX "AudioClips_track_id_start_time_seconds_idx" ON "AudioClips"("track_id", "start_time_seconds");

CREATE TABLE "AgentHistory" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "project_id" INTEGER NOT NULL,
    "user_prompt" TEXT NOT NULL,
    "agent_actions_json" TEXT NOT NULL DEFAULT '[]',
    "before_snapshot_json" TEXT,
    "after_snapshot_json" TEXT,
    "timestamp" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AgentHistory_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "Projects" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "AgentHistory_project_id_timestamp_idx" ON "AgentHistory"("project_id", "timestamp");
