-- ============================================================================
-- Frateli LMS — Migración 006: Pedagogía Nous-STEAM y Consentimiento Ley 8968
-- Idempotente y compatible con esquema existente (001-005)
-- ============================================================================

ALTER TABLE users
    ADD COLUMN IF NOT EXISTS consent_8968_accepted_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS consent_8968_version TEXT DEFAULT 'ley-8968-v1';

ALTER TABLE modules
    ADD COLUMN IF NOT EXISTS nous_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS nous_metadata_json JSONB NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE lessons
    ADD COLUMN IF NOT EXISTS nous_stage SMALLINT CHECK (nous_stage IS NULL OR nous_stage BETWEEN 1 AND 6),
    ADD COLUMN IF NOT EXISTS external_video_url TEXT,
    ADD COLUMN IF NOT EXISTS external_vtt_es_url TEXT,
    ADD COLUMN IF NOT EXISTS external_vtt_en_url TEXT,
    ADD COLUMN IF NOT EXISTS interpolated_at_sec INT CHECK (interpolated_at_sec IS NULL OR interpolated_at_sec >= 0),
    ADD COLUMN IF NOT EXISTS interpolated_question_json JSONB,
    ADD COLUMN IF NOT EXISTS guided_notes_json JSONB,
    ADD COLUMN IF NOT EXISTS worked_examples_json JSONB,
    ADD COLUMN IF NOT EXISTS praxis_workshop_json JSONB;

ALTER TABLE lesson_progress
    ADD COLUMN IF NOT EXISTS interpolated_answered BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS interpolated_answer_index INT,
    ADD COLUMN IF NOT EXISTS nous_reflection TEXT,
    ADD COLUMN IF NOT EXISTS praxis_essay_text TEXT,
    ADD COLUMN IF NOT EXISTS praxis_oral_checked BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE assessment_questions
    ADD COLUMN IF NOT EXISTS thematic_axis_es TEXT,
    ADD COLUMN IF NOT EXISTS thematic_axis_en TEXT,
    ADD COLUMN IF NOT EXISTS distractor_autopsy_json JSONB;
