-- ============================================================================
-- Frateli LMS — Migración 003: Simulaciones y Minijuegos Interactivos HTML
-- ============================================================================

CREATE TABLE IF NOT EXISTS interactive_resources (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug             TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
    title_es         TEXT NOT NULL CHECK (char_length(trim(title_es)) >= 2),
    title_en         TEXT NOT NULL CHECK (char_length(trim(title_en)) >= 2),
    description_es   TEXT DEFAULT '',
    description_en   TEXT DEFAULT '',
    resource_kind    TEXT NOT NULL CHECK (resource_kind IN ('simulation', 'minigame')),
    html_content     TEXT NOT NULL CHECK (char_length(trim(html_content)) >= 1),
    instructions_es  TEXT,
    instructions_en  TEXT,
    topic_prompt     TEXT,
    source_provider  TEXT NOT NULL DEFAULT 'manual' CHECK (source_provider IN ('ai_generated', 'manual')),
    course_id        UUID REFERENCES courses(id) ON DELETE CASCADE,
    lesson_id        UUID REFERENCES lessons(id) ON DELETE SET NULL,
    created_by       UUID REFERENCES users(id) ON DELETE SET NULL,
    is_published     BOOLEAN NOT NULL DEFAULT true,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_interactive_resources_updated_at ON interactive_resources;
CREATE TRIGGER trg_interactive_resources_updated_at
    BEFORE UPDATE ON interactive_resources
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE INDEX IF NOT EXISTS idx_interactive_resources_course_published
    ON interactive_resources (course_id, is_published, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_interactive_resources_lesson
    ON interactive_resources (lesson_id)
    WHERE lesson_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_interactive_resources_kind
    ON interactive_resources (resource_kind, is_published);

CREATE INDEX IF NOT EXISTS idx_interactive_resources_created_by
    ON interactive_resources (created_by)
    WHERE created_by IS NOT NULL;

ALTER TABLE ai_generations
    DROP CONSTRAINT IF EXISTS ai_generations_generation_type_check;

ALTER TABLE ai_generations
    ADD CONSTRAINT ai_generations_generation_type_check
        CHECK (generation_type IN (
            'lesson_draft',
            'quiz_draft',
            'video_script',
            'google_doc_draft',
            'google_slides_draft',
            'video_support_pack',
            'video_practice_pack',
            'html_simulation',
            'html_minigame'
        ));
