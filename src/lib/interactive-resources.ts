import crypto from "node:crypto";
import { query } from "./db";
import {
  INTERACTIVE_CSP_POLICY,
  type InteractiveResourceKind,
  type InteractiveSourceProvider,
  type InteractiveResourceRecord,
  normalizeInteractiveSlug,
  sanitizeInteractiveHtml,
  buildSandboxedHtmlDocument,
} from "./interactive-html";

export {
  INTERACTIVE_CSP_POLICY,
  type InteractiveResourceKind,
  type InteractiveSourceProvider,
  type InteractiveResourceRecord,
  normalizeInteractiveSlug,
  sanitizeInteractiveHtml,
  buildSandboxedHtmlDocument,
};

interface RawInteractiveResourceRow {
  id: string;
  slug: string;
  title_es: string;
  title_en: string;
  description_es: string | null;
  description_en: string | null;
  resource_kind: InteractiveResourceKind;
  html_content: string;
  instructions_es: string | null;
  instructions_en: string | null;
  topic_prompt: string | null;
  source_provider: InteractiveSourceProvider;
  course_id: string | null;
  lesson_id: string | null;
  created_by: string | null;
  is_published: boolean;
  created_at: Date | string;
  updated_at: Date | string;
  course_title_es?: string | null;
  course_title_en?: string | null;
  lesson_title_es?: string | null;
  lesson_title_en?: string | null;
}

function toIsoString(val: Date | string): string {
  if (val instanceof Date) return val.toISOString();
  return String(val);
}

function mapRow(row: RawInteractiveResourceRow): InteractiveResourceRecord {
  return {
    id: row.id,
    slug: row.slug,
    title_es: row.title_es,
    title_en: row.title_en,
    description_es: row.description_es ?? "",
    description_en: row.description_en ?? "",
    resource_kind: row.resource_kind,
    html_content: row.html_content,
    instructions_es: row.instructions_es ?? null,
    instructions_en: row.instructions_en ?? null,
    topic_prompt: row.topic_prompt ?? null,
    source_provider: row.source_provider,
    course_id: row.course_id ?? null,
    lesson_id: row.lesson_id ?? null,
    created_by: row.created_by ?? null,
    is_published: Boolean(row.is_published),
    created_at: toIsoString(row.created_at),
    updated_at: toIsoString(row.updated_at),
    ...(row.course_title_es !== undefined ? { course_title_es: row.course_title_es } : {}),
    ...(row.course_title_en !== undefined ? { course_title_en: row.course_title_en } : {}),
    ...(row.lesson_title_es !== undefined ? { lesson_title_es: row.lesson_title_es } : {}),
    ...(row.lesson_title_en !== undefined ? { lesson_title_en: row.lesson_title_en } : {}),
  };
}

export async function listInteractiveResources(filter?: {
  courseId?: string;
  lessonId?: string;
  kind?: InteractiveResourceKind;
  teacherId?: string;
  publishedOnly?: boolean;
  includeCourseMeta?: boolean;
}): Promise<InteractiveResourceRecord[]> {
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (filter?.courseId) {
    params.push(filter.courseId);
    conditions.push(`ir.course_id = $${params.length}`);
  }
  if (filter?.lessonId) {
    params.push(filter.lessonId);
    conditions.push(`ir.lesson_id = $${params.length}`);
  }
  if (filter?.kind) {
    params.push(filter.kind);
    conditions.push(`ir.resource_kind = $${params.length}`);
  }
  if (filter?.publishedOnly) {
    conditions.push(`ir.is_published = true`);
  }
  if (filter?.teacherId) {
    params.push(filter.teacherId);
    conditions.push(
      `(ir.course_id IN (SELECT course_id FROM course_teachers WHERE teacher_id = $${params.length}) OR ir.created_by = $${params.length})`
    );
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const selectMeta = filter?.includeCourseMeta
    ? `, c.title_es AS course_title_es, c.title_en AS course_title_en, l.title_es AS lesson_title_es, l.title_en AS lesson_title_en`
    : "";
  const joinMeta = filter?.includeCourseMeta
    ? `LEFT JOIN courses c ON c.id = ir.course_id LEFT JOIN lessons l ON l.id = ir.lesson_id`
    : "";

  const res = await query<RawInteractiveResourceRow>(
    `SELECT ir.id, ir.slug, ir.title_es, ir.title_en, ir.description_es, ir.description_en,
            ir.resource_kind, ir.html_content, ir.instructions_es, ir.instructions_en,
            ir.topic_prompt, ir.source_provider, ir.course_id, ir.lesson_id,
            ir.created_by, ir.is_published, ir.created_at, ir.updated_at${selectMeta}
     FROM interactive_resources ir
     ${joinMeta}
     ${whereClause}
     ORDER BY ir.created_at DESC`,
    params
  );

  return res.rows.map(mapRow);
}

export async function getInteractiveResourceById(
  id: string
): Promise<InteractiveResourceRecord | null> {
  const res = await query<RawInteractiveResourceRow>(
    `SELECT id, slug, title_es, title_en, description_es, description_en,
            resource_kind, html_content, instructions_es, instructions_en,
            topic_prompt, source_provider, course_id, lesson_id,
            created_by, is_published, created_at, updated_at
     FROM interactive_resources
     WHERE id = $1
     LIMIT 1`,
    [id]
  );
  const row = res.rows[0];
  return row ? mapRow(row) : null;
}

export async function getLessonInteractiveResources(
  lessonId: string,
  opts?: { publishedOnly?: boolean }
): Promise<InteractiveResourceRecord[]> {
  const pubFilter = opts?.publishedOnly === false ? "" : "AND ir.is_published = true";
  const res = await query<RawInteractiveResourceRow>(
    `SELECT ir.id, ir.slug, ir.title_es, ir.title_en, ir.description_es, ir.description_en,
            ir.resource_kind, ir.html_content, ir.instructions_es, ir.instructions_en,
            ir.topic_prompt, ir.source_provider, ir.course_id, ir.lesson_id,
            ir.created_by, ir.is_published, ir.created_at, ir.updated_at
     FROM interactive_resources ir
     WHERE ir.lesson_id = $1 ${pubFilter}
     ORDER BY ir.created_at ASC`,
    [lessonId]
  );
  return res.rows.map(mapRow);
}

export async function createInteractiveResource(input: {
  slug?: string;
  titleEs: string;
  titleEn: string;
  descriptionEs?: string;
  descriptionEn?: string;
  resourceKind: InteractiveResourceKind;
  htmlContent: string;
  instructionsEs?: string | null;
  instructionsEn?: string | null;
  topicPrompt?: string | null;
  sourceProvider?: InteractiveSourceProvider;
  courseId?: string | null;
  lessonId?: string | null;
  createdBy?: string | null;
  isPublished?: boolean;
}): Promise<InteractiveResourceRecord> {
  const cleanedHtml = sanitizeInteractiveHtml(input.htmlContent);
  const baseSlug = normalizeInteractiveSlug(
    input.slug || input.titleEn || input.titleEs,
    input.resourceKind
  );

  let candidateSlug = baseSlug;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await query<RawInteractiveResourceRow>(
        `INSERT INTO interactive_resources (
           slug, title_es, title_en, description_es, description_en,
           resource_kind, html_content, instructions_es, instructions_en,
           topic_prompt, source_provider, course_id, lesson_id, created_by, is_published
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING id, slug, title_es, title_en, description_es, description_en,
                   resource_kind, html_content, instructions_es, instructions_en,
                   topic_prompt, source_provider, course_id, lesson_id,
                   created_by, is_published, created_at, updated_at`,
        [
          candidateSlug,
          input.titleEs.trim(),
          input.titleEn.trim(),
          (input.descriptionEs ?? "").trim(),
          (input.descriptionEn ?? "").trim(),
          input.resourceKind,
          cleanedHtml,
          input.instructionsEs?.trim() || null,
          input.instructionsEn?.trim() || null,
          input.topicPrompt?.trim() || null,
          input.sourceProvider ?? "manual",
          input.courseId ?? null,
          input.lessonId ?? null,
          input.createdBy ?? null,
          input.isPublished ?? true,
        ]
      );
      return mapRow(res.rows[0]);
    } catch (err) {
      const pgCode = (err as { code?: string })?.code;
      if (pgCode === "23505" && attempt < 3) {
        const suffix = crypto.randomUUID().slice(0, 6);
        candidateSlug = `${baseSlug.slice(0, 73).replace(/-+$/g, "")}-${suffix}`;
        continue;
      }
      throw err;
    }
  }

  throw new Error("Could not allocate unique slug for interactive resource");
}

export async function updateInteractiveResource(
  id: string,
  patch: {
    slug?: string;
    titleEs?: string;
    titleEn?: string;
    descriptionEs?: string;
    descriptionEn?: string;
    resourceKind?: InteractiveResourceKind;
    htmlContent?: string;
    instructionsEs?: string | null;
    instructionsEn?: string | null;
    courseId?: string | null;
    lessonId?: string | null;
    isPublished?: boolean;
  }
): Promise<InteractiveResourceRecord | null> {
  const assignments: string[] = [];
  const params: unknown[] = [id];

  const pushSet = (column: string, value: unknown) => {
    params.push(value);
    assignments.push(`${column} = $${params.length}`);
  };

  if (patch.slug !== undefined) {
    pushSet("slug", normalizeInteractiveSlug(patch.slug));
  }
  if (patch.titleEs !== undefined) {
    pushSet("title_es", patch.titleEs.trim());
  }
  if (patch.titleEn !== undefined) {
    pushSet("title_en", patch.titleEn.trim());
  }
  if (patch.descriptionEs !== undefined) {
    pushSet("description_es", patch.descriptionEs.trim());
  }
  if (patch.descriptionEn !== undefined) {
    pushSet("description_en", patch.descriptionEn.trim());
  }
  if (patch.resourceKind !== undefined) {
    pushSet("resource_kind", patch.resourceKind);
  }
  if (patch.htmlContent !== undefined) {
    pushSet("html_content", sanitizeInteractiveHtml(patch.htmlContent));
  }
  if (patch.instructionsEs !== undefined) {
    pushSet("instructions_es", patch.instructionsEs?.trim() || null);
  }
  if (patch.instructionsEn !== undefined) {
    pushSet("instructions_en", patch.instructionsEn?.trim() || null);
  }
  if (patch.courseId !== undefined) {
    pushSet("course_id", patch.courseId);
  }
  if (patch.lessonId !== undefined) {
    pushSet("lesson_id", patch.lessonId);
  }
  if (patch.isPublished !== undefined) {
    pushSet("is_published", patch.isPublished);
  }

  if (assignments.length === 0) {
    return getInteractiveResourceById(id);
  }

  const res = await query<RawInteractiveResourceRow>(
    `UPDATE interactive_resources
     SET ${assignments.join(", ")}
     WHERE id = $1
     RETURNING id, slug, title_es, title_en, description_es, description_en,
               resource_kind, html_content, instructions_es, instructions_en,
               topic_prompt, source_provider, course_id, lesson_id,
               created_by, is_published, created_at, updated_at`,
    params
  );

  const row = res.rows[0];
  return row ? mapRow(row) : null;
}

export async function attachInteractiveResourceToLesson(
  resourceId: string,
  courseId: string | null,
  lessonId: string | null
): Promise<InteractiveResourceRecord | null> {
  const res = await query<RawInteractiveResourceRow>(
    `UPDATE interactive_resources
     SET course_id = $2, lesson_id = $3
     WHERE id = $1
     RETURNING id, slug, title_es, title_en, description_es, description_en,
               resource_kind, html_content, instructions_es, instructions_en,
               topic_prompt, source_provider, course_id, lesson_id,
               created_by, is_published, created_at, updated_at`,
    [resourceId, courseId, lessonId]
  );
  const row = res.rows[0];
  return row ? mapRow(row) : null;
}

export async function deleteInteractiveResource(
  id: string
): Promise<InteractiveResourceRecord | null> {
  const res = await query<RawInteractiveResourceRow>(
    `DELETE FROM interactive_resources
     WHERE id = $1
     RETURNING id, slug, title_es, title_en, description_es, description_en,
               resource_kind, html_content, instructions_es, instructions_en,
               topic_prompt, source_provider, course_id, lesson_id,
               created_by, is_published, created_at, updated_at`,
    [id]
  );
  const row = res.rows[0];
  return row ? mapRow(row) : null;
}
