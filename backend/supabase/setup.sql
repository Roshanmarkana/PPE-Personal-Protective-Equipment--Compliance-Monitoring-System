-- ============================================================================
-- SafeGuard AI - Complete Supabase / PostgreSQL Schema & Storage Setup
-- Matches backend/src/db/schema/*.ts and backend/src/scripts/align-db-schema.ts
-- Idempotent: safe to run on a fresh Supabase project in the SQL Editor.
-- ============================================================================

-- 1. Required Extensions (pgcrypto for gen_random_uuid on older PG, vector for InsightFace 512-d)
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "vector";

-- 2. Tables & Foreign Key Relationships
CREATE TABLE IF NOT EXISTS "departments" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(255) NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "zones" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(255) NOT NULL,
  "department_id" uuid NOT NULL REFERENCES "departments"("id") ON DELETE RESTRICT,
  "risk_level" varchar(50) DEFAULT 'Low' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "ppe_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(255) NOT NULL
);

CREATE TABLE IF NOT EXISTS "zone_ppe_requirements" (
  "zone_id" uuid NOT NULL REFERENCES "zones"("id") ON DELETE CASCADE,
  "ppe_item_id" uuid NOT NULL REFERENCES "ppe_items"("id") ON DELETE CASCADE,
  "mandatory" boolean DEFAULT true NOT NULL,
  CONSTRAINT "zone_ppe_requirements_zone_id_ppe_item_id_pk" PRIMARY KEY ("zone_id", "ppe_item_id")
);

CREATE TABLE IF NOT EXISTS "employees" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "employee_code" varchar(50) NOT NULL UNIQUE,
  "name" varchar(255) NOT NULL,
  "designation" varchar(255) DEFAULT 'Worker',
  "department_name" varchar(255),
  "joining_date" date,
  "email" varchar(255),
  "phone" varchar(50),
  "whatsapp_opt_in" boolean DEFAULT false NOT NULL,
  "rfid_badge_id" varchar(100),
  "department_id" uuid REFERENCES "departments"("id") ON DELETE SET NULL,
  "zone_id" uuid REFERENCES "zones"("id") ON DELETE SET NULL,
  "supervisor_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "photo_storage_path" varchar(500),
  "status" varchar(50) DEFAULT 'Active' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "face_embeddings" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "employee_id" uuid NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "embedding" vector(512)
);

CREATE TABLE IF NOT EXISTS "cameras" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(255) NOT NULL,
  "camera_type" varchar(100) DEFAULT 'PTZ 4K Dome',
  "ip_address" varchar(100),
  "zone_id" uuid REFERENCES "zones"("id") ON DELETE SET NULL,
  "rtsp_url" varchar(500),
  "location_notes" varchar(500),
  "status" varchar(50) DEFAULT 'Online' NOT NULL
);

CREATE TABLE IF NOT EXISTS "sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "camera_id" uuid NOT NULL REFERENCES "cameras"("id") ON DELETE CASCADE,
  "mode" varchar(50) DEFAULT 'live' NOT NULL,
  "frame_interval_seconds" integer DEFAULT 1 NOT NULL,
  "start_time" timestamp with time zone DEFAULT now() NOT NULL,
  "end_time" timestamp with time zone,
  "status" varchar(50) DEFAULT 'running' NOT NULL,
  "created_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "detections" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "session_id" uuid REFERENCES "sessions"("id") ON DELETE CASCADE,
  "employee_id" uuid REFERENCES "employees"("id") ON DELETE SET NULL,
  "identification_method" varchar(50) DEFAULT 'unknown' NOT NULL,
  "detected_at" timestamp with time zone DEFAULT now() NOT NULL,
  "snapshot_storage_path" varchar(500),
  "confidence" double precision
);

CREATE TABLE IF NOT EXISTS "violations" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "detection_id" uuid REFERENCES "detections"("id") ON DELETE CASCADE,
  "employee_id" uuid REFERENCES "employees"("id") ON DELETE CASCADE,
  "zone_id" uuid REFERENCES "zones"("id") ON DELETE CASCADE,
  "ppe_item_id" uuid REFERENCES "ppe_items"("id") ON DELETE CASCADE,
  "severity" varchar(50) DEFAULT 'Medium' NOT NULL,
  "status" varchar(50) DEFAULT 'Open' NOT NULL,
  "resolved_by" uuid,
  "resolved_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "notifications" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "violation_id" uuid NOT NULL REFERENCES "violations"("id") ON DELETE CASCADE,
  "recipient_type" varchar(50) DEFAULT 'admin' NOT NULL,
  "recipient_id" uuid,
  "channel" varchar(50) DEFAULT 'dashboard' NOT NULL,
  "whatsapp_template_name" varchar(100),
  "provider_message_id" varchar(255),
  "status" varchar(50) DEFAULT 'pending' NOT NULL,
  "sent_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);

-- 3. Check Constraints (matches backend/src/scripts/align-db-schema.ts)
ALTER TABLE "cameras" DROP CONSTRAINT IF EXISTS "chk_cameras_status";
ALTER TABLE "cameras" ADD CONSTRAINT "chk_cameras_status"
  CHECK (status IN ('Online', 'Maintenance', 'Offline', 'online', 'maintenance', 'offline', 'active', 'inactive', 'Active', 'Inactive'));

ALTER TABLE "employees" DROP CONSTRAINT IF EXISTS "chk_employees_status";
ALTER TABLE "employees" ADD CONSTRAINT "chk_employees_status"
  CHECK (status IN ('Active', 'On Leave', 'Inactive', 'active', 'on leave', 'on_leave', 'inactive'));

ALTER TABLE "violations" DROP CONSTRAINT IF EXISTS "chk_violations_severity";
ALTER TABLE "violations" ADD CONSTRAINT "chk_violations_severity"
  CHECK (severity IN ('Low', 'Medium', 'High', 'Critical', 'low', 'medium', 'high', 'critical'));

ALTER TABLE "violations" DROP CONSTRAINT IF EXISTS "chk_violations_status";
ALTER TABLE "violations" ADD CONSTRAINT "chk_violations_status"
  CHECK (status IN ('Open', 'Pending', 'Resolved', 'Acknowledged', 'open', 'pending', 'resolved', 'acknowledged'));

ALTER TABLE "sessions" DROP CONSTRAINT IF EXISTS "chk_sessions_status";
ALTER TABLE "sessions" ADD CONSTRAINT "chk_sessions_status"
  CHECK (status IN ('running', 'stopped', 'error', 'completed', 'failed', 'Running', 'Stopped', 'Error', 'Completed', 'Failed'));

ALTER TABLE "sessions" DROP CONSTRAINT IF EXISTS "chk_sessions_mode";
ALTER TABLE "sessions" ADD CONSTRAINT "chk_sessions_mode"
  CHECK (mode IN ('live', 'scheduled', 'manual', 'stream', 'interval', 'Live', 'Scheduled', 'Manual', 'Stream', 'Interval'));

ALTER TABLE "zones" DROP CONSTRAINT IF EXISTS "chk_zones_risk_level";
ALTER TABLE "zones" ADD CONSTRAINT "chk_zones_risk_level"
  CHECK (risk_level IN ('Low', 'Moderate', 'Medium', 'High', 'low', 'moderate', 'medium', 'high'));

ALTER TABLE "detections" DROP CONSTRAINT IF EXISTS "chk_detections_identification_method";
ALTER TABLE "detections" ADD CONSTRAINT "chk_detections_identification_method"
  CHECK (identification_method IN ('face', 'rfid', 'rfid_fallback', 'unknown', 'Face', 'RFID', 'Unknown'));

ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "chk_notifications_channel";
ALTER TABLE "notifications" ADD CONSTRAINT "chk_notifications_channel"
  CHECK (channel IN ('dashboard', 'whatsapp', 'sms', 'email', 'audio_announcement', 'Dashboard', 'WhatsApp', 'SMS', 'Email'));

ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "chk_notifications_recipient_type";
ALTER TABLE "notifications" ADD CONSTRAINT "chk_notifications_recipient_type"
  CHECK (recipient_type IN ('employee', 'supervisor', 'admin', 'all', 'Employee', 'Supervisor', 'Admin', 'All'));

-- 4. Indexes matching backend repository queries & foreign key joins
CREATE INDEX IF NOT EXISTS "idx_zones_department_id" ON "zones" ("department_id");
CREATE INDEX IF NOT EXISTS "idx_employees_department_id" ON "employees" ("department_id");
CREATE INDEX IF NOT EXISTS "idx_employees_zone_id" ON "employees" ("zone_id");
CREATE INDEX IF NOT EXISTS "idx_employees_status" ON "employees" ("status");
CREATE INDEX IF NOT EXISTS "idx_employees_created_at" ON "employees" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_face_embeddings_employee_id" ON "face_embeddings" ("employee_id");
CREATE INDEX IF NOT EXISTS "idx_cameras_zone_id" ON "cameras" ("zone_id");
CREATE INDEX IF NOT EXISTS "idx_cameras_status" ON "cameras" ("status");
CREATE INDEX IF NOT EXISTS "idx_sessions_camera_id" ON "sessions" ("camera_id");
CREATE INDEX IF NOT EXISTS "idx_sessions_status" ON "sessions" ("status");
CREATE INDEX IF NOT EXISTS "idx_sessions_created_at" ON "sessions" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_detections_session_id" ON "detections" ("session_id");
CREATE INDEX IF NOT EXISTS "idx_detections_employee_id" ON "detections" ("employee_id");
CREATE INDEX IF NOT EXISTS "idx_detections_detected_at" ON "detections" ("detected_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_violations_detection_id" ON "violations" ("detection_id");
CREATE INDEX IF NOT EXISTS "idx_violations_employee_id" ON "violations" ("employee_id");
CREATE INDEX IF NOT EXISTS "idx_violations_zone_id" ON "violations" ("zone_id");
CREATE INDEX IF NOT EXISTS "idx_violations_ppe_item_id" ON "violations" ("ppe_item_id");
CREATE INDEX IF NOT EXISTS "idx_violations_status" ON "violations" ("status");
CREATE INDEX IF NOT EXISTS "idx_violations_created_at" ON "violations" ("created_at" DESC);
CREATE INDEX IF NOT EXISTS "idx_notifications_violation_id" ON "notifications" ("violation_id");
CREATE INDEX IF NOT EXISTS "idx_notifications_status" ON "notifications" ("status");
CREATE INDEX IF NOT EXISTS "idx_notifications_created_at" ON "notifications" ("created_at" DESC);

-- 5. Baseline Master Records (idempotent defaults)
INSERT INTO "ppe_items" ("name")
SELECT item FROM (VALUES
  ('Hardhat'),
  ('High-Vis Vest'),
  ('Mask'),
  ('Safety Goggles'),
  ('Protective Gloves'),
  ('Safety Boots')
) AS v(item)
WHERE NOT EXISTS (
  SELECT 1 FROM "ppe_items" p WHERE LOWER(p."name") = LOWER(v.item)
);

INSERT INTO "departments" ("name")
SELECT dept FROM (VALUES
  ('Assembly Line A'),
  ('Fabrication Yard'),
  ('Warehouse 4'),
  ('Chemical Processing'),
  ('Maintenance B'),
  ('Heavy Machining')
) AS v(dept)
WHERE NOT EXISTS (
  SELECT 1 FROM "departments" d WHERE LOWER(d."name") = LOWER(v.dept)
);

-- 6. Supabase Storage Buckets (runs automatically on Supabase; safely skipped on plain PostgreSQL)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES
      ('employee-photos', 'employee-photos', true),
      ('violation-snapshots', 'violation-snapshots', true)
    ON CONFLICT (id) DO UPDATE SET public = EXCLUDED.public;
  END IF;
END $$;
