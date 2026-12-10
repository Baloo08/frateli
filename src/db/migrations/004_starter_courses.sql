-- ============================================================================
-- Frateli LMS — Migración 004: Cursos Iniciales Bilingües y Recursos Interactivos
-- Idempotente y compatible con BD existente (001 + 002 + admin@frateli.edu)
-- ============================================================================

DO $$
DECLARE
    v_admin_id      UUID;
    v_teacher_id    UUID;
    v_student_id    UUID;

    -- Course 1: Fundamentos de Diseño Web Accesible
    v_c1_id         UUID;
    v_c1_m1_id      UUID;
    v_c1_m2_id      UUID;
    v_c1_l1_id      UUID;
    v_c1_l2_id      UUID;
    v_c1_l3_id      UUID;
    v_c1_prac_id    UUID;
    v_c1_grad_id    UUID;

    -- Course 2: Inteligencia Artificial Aplicada a la Docencia Digital
    v_c2_id         UUID;
    v_c2_m1_id      UUID;
    v_c2_m2_id      UUID;
    v_c2_l1_id      UUID;
    v_c2_l2_id      UUID;
    v_c2_l3_id      UUID;
    v_c2_prac_id    UUID;
    v_c2_grad_id    UUID;
BEGIN
    -- ------------------------------------------------------------------------
    -- 1. Resolver o crear cuentas base sin sobrescribir contraseñas existentes
    -- ------------------------------------------------------------------------
    UPDATE users
       SET video_editor_enabled = true
     WHERE email = 'admin@frateli.edu'
       AND role = 'superadmin'
       AND video_editor_enabled = false;

    SELECT id INTO v_admin_id
      FROM users
     WHERE email = 'admin@frateli.edu'
     LIMIT 1;

    IF v_admin_id IS NULL THEN
        SELECT id INTO v_admin_id
          FROM users
         WHERE role = 'superadmin'
         ORDER BY created_at ASC
         LIMIT 1;
    END IF;

    IF v_admin_id IS NULL THEN
        INSERT INTO users (
            id, email, password_hash, full_name, role, status, preferred_locale, video_editor_enabled
        ) VALUES (
            '10000000-0000-4000-8000-000000000001',
            'admin@frateli.edu',
            '$argon2id$v=19$m=19456,t=2,p=1$7tDE0CqTbi6SYQPE5oEvEw$RbpIoDnQpa0STTEd6XFBgyIuM6/2s0+ZVq99q4Iq6HA',
            'Superadmin Frateli',
            'superadmin',
            'active',
            'es',
            true
        )
        ON CONFLICT (email) DO NOTHING;

        SELECT id INTO v_admin_id
          FROM users
         WHERE email = 'admin@frateli.edu'
         LIMIT 1;
    END IF;

    -- Active teacher: docente@frateli.edu
    INSERT INTO users (
        id, email, password_hash, full_name, role, status, preferred_locale, video_editor_enabled, created_by
    ) VALUES (
        '10000000-0000-4000-8000-000000000002',
        'docente@frateli.edu',
        '$argon2id$v=19$m=19456,t=2,p=1$XwSx2POyLkx5Rxl+2myJ6w$P8wD28bt+nMhW7zK8MfhEG+sOsOU4V0eZArXb9czn0s',
        'Profa. Sofía Méndez',
        'teacher',
        'active',
        'es',
        false,
        v_admin_id
    )
    ON CONFLICT (email) DO NOTHING;

    SELECT id INTO v_teacher_id
      FROM users
     WHERE email = 'docente@frateli.edu'
     LIMIT 1;

    INSERT INTO teacher_profiles (
        user_id, bio_es, bio_en, specialty_es, specialty_en, can_publish_courses
    ) VALUES (
        v_teacher_id,
        'Especialista en diseño instruccional accesible y tecnología educativa.',
        'Specialist in accessible instructional design and educational technology.',
        'Educación Digital y WCAG',
        'Digital Education & WCAG',
        true
    )
    ON CONFLICT (user_id) DO NOTHING;

    -- Active student: estudiante@frateli.edu
    INSERT INTO users (
        id, email, password_hash, full_name, role, status, preferred_locale, video_editor_enabled, created_by
    ) VALUES (
        '10000000-0000-4000-8000-000000000003',
        'estudiante@frateli.edu',
        '$argon2id$v=19$m=19456,t=2,p=1$ZukEp+oqvjZFGwm6P5b/dw$7lbbRPTD1SRBqrG1pufXhNn89yJwXeaWWpFVL2Zi4S0',
        'Carlos Navarro',
        'student',
        'active',
        'es',
        false,
        v_admin_id
    )
    ON CONFLICT (email) DO NOTHING;

    SELECT id INTO v_student_id
      FROM users
     WHERE email = 'estudiante@frateli.edu'
     LIMIT 1;

    -- ========================================================================
    -- 2. CURSO 1: Fundamentos de Diseño Web Accesible (published)
    -- ========================================================================
    INSERT INTO courses (
        id, slug, title_es, title_en, description_es, description_en,
        content_locale, status, passing_grade_pct, created_by, enabled_by, enabled_at
    ) VALUES (
        '20000000-0000-4000-8000-000000000001',
        'fundamentos-diseno-accesible',
        'Fundamentos de Diseño Web Accesible',
        'Foundations of Accessible Web Design',
        'Aprende a construir experiencias digitales inclusivas con WCAG 2.1 AA, semántica HTML, navegación por teclado y contraste verificado.',
        'Learn to build inclusive digital experiences with WCAG 2.1 AA, semantic HTML, keyboard navigation, and verified color contrast.',
        'es',
        'published',
        70.00,
        v_admin_id,
        v_admin_id,
        now()
    )
    ON CONFLICT (slug) DO NOTHING;

    SELECT id INTO v_c1_id
      FROM courses
     WHERE slug = 'fundamentos-diseno-accesible'
     LIMIT 1;

    INSERT INTO course_teachers (course_id, teacher_id, is_primary, assigned_by)
    SELECT v_c1_id,
           v_teacher_id,
           NOT EXISTS (SELECT 1 FROM course_teachers WHERE course_id = v_c1_id AND is_primary = true),
           v_admin_id
    ON CONFLICT (course_id, teacher_id) DO NOTHING;

    INSERT INTO enrollments (student_id, course_id, status)
    VALUES (v_student_id, v_c1_id, 'active')
    ON CONFLICT (student_id, course_id) DO NOTHING;

    -- C1 Module 1 (sort_order = 0)
    SELECT id INTO v_c1_m1_id FROM modules WHERE course_id = v_c1_id AND sort_order = 0 LIMIT 1;
    IF v_c1_m1_id IS NULL THEN
        v_c1_m1_id := '21000000-0000-4000-8000-000000000001';
        INSERT INTO modules (id, course_id, title_es, title_en, sort_order, is_published)
        VALUES (v_c1_m1_id, v_c1_id, 'Módulo 1: Principios POUR y Semántica', 'Module 1: POUR Principles & Semantics', 0, true)
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C1 Module 2 (sort_order = 1)
    SELECT id INTO v_c1_m2_id FROM modules WHERE course_id = v_c1_id AND sort_order = 1 LIMIT 1;
    IF v_c1_m2_id IS NULL THEN
        v_c1_m2_id := '21000000-0000-4000-8000-000000000002';
        INSERT INTO modules (id, course_id, title_es, title_en, sort_order, is_published)
        VALUES (v_c1_m2_id, v_c1_id, 'Módulo 2: Contraste, Teclado y Evaluación', 'Module 2: Contrast, Keyboard & Testing', 1, true)
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C1 Lesson 1.1 (article, sort_order = 0)
    SELECT id INTO v_c1_l1_id FROM lessons WHERE module_id = v_c1_m1_id AND sort_order = 0 LIMIT 1;
    IF v_c1_l1_id IS NULL THEN
        v_c1_l1_id := '22000000-0000-4000-8000-000000000001';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            visual_aids_json, content_locale, duration_sec, sort_order, is_published
        ) VALUES (
            v_c1_l1_id,
            v_c1_m1_id,
            'article',
            'Introducción a los 4 principios POUR',
            'Introduction to the 4 POUR Principles',
            E'## Perceptible, Operable, Comprensible y Robusto\n\nLas Pautas de Accesibilidad para el Contenido Web (**WCAG 2.1 Nivel AA**) se organizan en cuatro principios:\n\n1. **Perceptible**: texto alternativo en imágenes, subtítulos en video y contraste mínimo **4.5:1**.\n2. **Operable**: toda interacción funciona únicamente con teclado (`Tab`, `Enter`, `Space`, `Escape`).\n3. **Comprensible**: etiquetas claras en formularios, idioma declarado (`lang="es"`) y mensajes de error específicos.\n4. **Robusto**: HTML semántico válido compatible con lectores de pantalla.',
            E'## Perceivable, Operable, Understandable, and Robust\n\nWeb Content Accessibility Guidelines (**WCAG 2.1 Level AA**) are organized around four foundational principles:\n\n1. **Perceivable**: alternative text for images, captions for video, and minimum **4.5:1** contrast.\n2. **Operable**: all functionality works via keyboard alone (`Tab`, `Enter`, `Space`, `Escape`).\n3. **Understandable**: clear form labels, declared page language (`lang="en"`), and helpful error messages.\n4. **Robust**: valid semantic HTML compatible with assistive technologies.',
            E'### Resumen rápido estilo Napkin\n- Usa `<button>` para acciones y `<a href>` para navegación.\n- Mantén jerarquía única de encabezados (`h1` -> `h2` -> `h3`).\n- Verifica contraste antes de publicar cualquier recurso.',
            E'### Napkin Quick Summary\n- Use `<button>` for actions and `<a href>` for navigation.\n- Keep heading levels ordered (`h1` -> `h2` -> `h3`).\n- Verify color contrast before publishing any resource.',
            '[
              {
                "id": "33000000-0000-4000-8000-000000000001",
                "titleEs": "Los 4 Pilares WCAG 2.1 (POUR)",
                "titleEn": "The 4 WCAG 2.1 Pillars (POUR)",
                "captionEs": "Mapa conceptual de los cuatro principios de accesibilidad inclusiva.",
                "captionEn": "Concept map of the four inclusive accessibility principles.",
                "altEs": "Esquema de cuatro pilares: Perceptible, Operable, Comprensible y Robusto.",
                "altEn": "Four-pillar diagram: Perceivable, Operable, Understandable, and Robust.",
                "diagramKind": "pillars",
                "imageKey": null,
                "storageDriver": null,
                "nodes": [
                  {"labelEs": "Perceptible", "labelEn": "Perceivable", "detailEs": "Alt text, subtítulos VTT y contraste 4.5:1.", "detailEn": "Alt text, VTT captions, and 4.5:1 contrast."},
                  {"labelEs": "Operable", "labelEn": "Operable", "detailEs": "Navegación total por teclado y foco visible.", "detailEn": "Full keyboard access and visible focus."},
                  {"labelEs": "Comprensible", "labelEn": "Understandable", "detailEs": "Etiquetas claras e idioma consistente.", "detailEn": "Clear labels and consistent language."},
                  {"labelEs": "Robusto", "labelEn": "Robust", "detailEs": "HTML semántico y ARIA válido.", "detailEn": "Semantic HTML and valid ARIA."}
                ]
              }
            ]'::jsonb,
            'es',
            300,
            0,
            true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C1 Lesson 1.2 (video, sort_order = 1)
    SELECT id INTO v_c1_l2_id FROM lessons WHERE module_id = v_c1_m1_id AND sort_order = 1 LIMIT 1;
    IF v_c1_l2_id IS NULL THEN
        v_c1_l2_id := '22000000-0000-4000-8000-000000000002';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            visual_aids_json, content_locale, duration_sec, sort_order, is_published
        ) VALUES (
            v_c1_l2_id,
            v_c1_m1_id,
            'video',
            'Navegación por Teclado y Foco Visible',
            'Keyboard Navigation & Visible Focus',
            E'## Diseño operable sin ratón\n\nEn esta clase en video revisamos el orden lógico de tabulación (`Tab` / `Shift+Tab`), enlaces de salto (*Skip to content*), áreas táctiles mínimas de `44x44px` y anillos de foco con alto contraste (`:focus-visible`).',
            E'## Mouse-Free Operable Design\n\nIn this video lesson we review logical tab order (`Tab` / `Shift+Tab`), skip links (*Skip to content*), minimum `44x44px` touch targets, and high-contrast focus rings (`:focus-visible`).',
            E'### Guía post-video\n- Nunca elimines `outline` sin ofrecer un indicador `:focus-visible` equivalente.\n- Usa `<dialog>` nativo o gestiona el retorno del foco al cerrar modales.',
            E'### Post-Video Study Guide\n- Never remove `outline` without providing an equivalent `:focus-visible` indicator.\n- Use native `<dialog>` or restore focus when closing modals.',
            '[
              {
                "id": "33000000-0000-4000-8000-000000000002",
                "titleEs": "Flujo de Auditoría por Teclado",
                "titleEn": "Keyboard Audit Flow",
                "captionEs": "Secuencia práctica para validar cualquier pantalla sin usar el ratón.",
                "captionEn": "Practical sequence to validate any screen without a mouse.",
                "altEs": "Flujo de tres pasos: Tabulación lógica, Foco visible y Activación con Enter/Espacio.",
                "altEn": "Three-step flow: Logical Tab order, Visible focus, and Enter/Space activation.",
                "diagramKind": "flow",
                "imageKey": null,
                "storageDriver": null,
                "nodes": [
                  {"labelEs": "1. Orden Tab", "labelEn": "1. Tab Order", "detailEs": "Recorre el DOM siguiendo la lectura visual.", "detailEn": "Follows visual reading order in the DOM."},
                  {"labelEs": "2. Foco Visible", "labelEn": "2. Visible Focus", "detailEs": "Contorno ≥ 2px con contraste ≥ 3:1.", "detailEn": "Outline >= 2px with >= 3:1 contrast."},
                  {"labelEs": "3. Sin Trampas", "labelEn": "3. No Traps", "detailEs": "Escape cierra modales y devuelve el foco.", "detailEn": "Escape closes modals and restores focus."}
                ]
              }
            ]'::jsonb,
            'es',
            420,
            1,
            true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C1 Lesson 2.1 (quiz + simulation, sort_order = 0 in module 2)
    SELECT id INTO v_c1_l3_id FROM lessons WHERE module_id = v_c1_m2_id AND sort_order = 0 LIMIT 1;
    IF v_c1_l3_id IS NULL THEN
        v_c1_l3_id := '22000000-0000-4000-8000-000000000003';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            visual_aids_json, content_locale, duration_sec, sort_order, is_published
        ) VALUES (
            v_c1_l3_id,
            v_c1_m2_id,
            'quiz',
            'Auditoría Práctica de Contraste WCAG AA',
            'Practical WCAG AA Contrast Audit',
            E'## Contraste de Color y Legibilidad\n\nExperimenta con el **Simulador de Contraste WCAG** adjunto para comprobar cómo cambian las razones de luminancia entre texto y fondo (mínimo **4.5:1** para texto normal y **3.0:1** para texto grande o componentes UI).',
            E'## Color Contrast & Readability\n\nExperiment with the attached **WCAG Contrast Simulator** to observe how luminance ratios change between foreground text and background (minimum **4.5:1** for normal text and **3.0:1** for large text or UI components).',
            E'### Puntos clave de contraste\n- Texto normal (< 18pt / 24px): **≥ 4.5:1**.\n- Texto grande (≥ 18pt o ≥ 14pt negrita): **≥ 3.0:1**.',
            E'### Key Contrast Thresholds\n- Normal text (< 18pt / 24px): **>= 4.5:1**.\n- Large text (>= 18pt or >= 14pt bold): **>= 3.0:1**.',
            '[
              {
                "id": "33000000-0000-4000-8000-000000000003",
                "titleEs": "Ciclo de Validación de Contraste",
                "titleEn": "Contrast Validation Cycle",
                "captionEs": "Iteración continua entre diseño de tokens, medición y ajuste.",
                "captionEn": "Continuous loop across token design, measurement, and adjustment.",
                "altEs": "Ciclo de 3 fases: Seleccionar paleta, Medir ratio de luminancia, Ajustar tono.",
                "altEn": "3-phase cycle: Pick palette, Measure luminance ratio, Adjust shade.",
                "diagramKind": "cycle",
                "imageKey": null,
                "storageDriver": null,
                "nodes": [
                  {"labelEs": "Elegir Tokens", "labelEn": "Pick Tokens", "detailEs": "Define texto y fondo semánticos.", "detailEn": "Define semantic text and background tokens."},
                  {"labelEs": "Medir Ratio", "labelEn": "Measure Ratio", "detailEs": "Calcula L1/L2 según fórmula WCAG.", "detailEn": "Compute L1/L2 using the WCAG formula."},
                  {"labelEs": "Ajustar Tono", "labelEn": "Adjust Shade", "detailEs": "Oscurece o aclara hasta superar 4.5:1.", "detailEn": "Darken or lighten until >= 4.5:1."}
                ]
              }
            ]'::jsonb,
            'es',
            360,
            0,
            true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C1 Practice Assessment (linked to Lesson 1.1)
    SELECT id INTO v_c1_prac_id
      FROM assessments
     WHERE course_id = v_c1_id AND assessment_type = 'practice' AND title_es = 'Práctica: Principios POUR'
     LIMIT 1;
    IF v_c1_prac_id IS NULL THEN
        v_c1_prac_id := '23000000-0000-4000-8000-000000000001';
        INSERT INTO assessments (
            id, course_id, module_id, lesson_id, assessment_type,
            title_es, title_en, instructions_es, instructions_en,
            passing_score_pct, max_attempts, time_limit_min, weight_pct, is_published
        ) VALUES (
            v_c1_prac_id, v_c1_id, v_c1_m1_id, v_c1_l1_id, 'practice',
            'Práctica: Principios POUR',
            'Practice: POUR Principles',
            'Autoevaluación formativa con retroalimentación inmediata.',
            'Formative self-check with immediate feedback.',
            70.00, 99, NULL, 0.00, true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c1_prac_id AND sort_order = 0) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000001',
            v_c1_prac_id,
            'single_choice',
            '¿Cuál es la relación de contraste mínima en WCAG 2.1 AA para texto normal?',
            'What is the minimum WCAG 2.1 AA contrast ratio for normal text?',
            '{"es":["2.5:1","3.0:1","4.5:1","7.0:1"],"en":["2.5:1","3.0:1","4.5:1","7.0:1"]}'::jsonb,
            '2'::jsonb,
            'WCAG 2.1 AA exige al menos 4.5:1 para texto normal y 3.0:1 para texto grande.',
            'WCAG 2.1 AA requires at least 4.5:1 for normal text and 3.0:1 for large text.',
            1.00,
            0
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c1_prac_id AND sort_order = 1) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000002',
            v_c1_prac_id,
            'true_false',
            'Un elemento <button> nativo ofrece soporte de teclado y rol semántico sin necesidad de JavaScript extra.',
            'A native <button> element provides built-in keyboard support and semantic role without extra JavaScript.',
            '{"es":["Verdadero","Falso"],"en":["True","False"]}'::jsonb,
            '0'::jsonb,
            'Correcto: <button> responde a Enter/Space y se expone con rol button en el árbol de accesibilidad.',
            'Correct: <button> responds to Enter/Space and exposes the button role in the accessibility tree.',
            1.00,
            1
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C1 Graded Assessment (module 2)
    SELECT id INTO v_c1_grad_id
      FROM assessments
     WHERE course_id = v_c1_id AND assessment_type = 'graded' AND title_es = 'Evaluación Final: Accesibilidad WCAG 2.1 AA'
     LIMIT 1;
    IF v_c1_grad_id IS NULL THEN
        v_c1_grad_id := '23000000-0000-4000-8000-000000000002';
        INSERT INTO assessments (
            id, course_id, module_id, lesson_id, assessment_type,
            title_es, title_en, instructions_es, instructions_en,
            passing_score_pct, max_attempts, time_limit_min, weight_pct, is_published
        ) VALUES (
            v_c1_grad_id, v_c1_id, v_c1_m2_id, NULL, 'graded',
            'Evaluación Final: Accesibilidad WCAG 2.1 AA',
            'Final Assessment: WCAG 2.1 AA Accessibility',
            'Responde las preguntas para validar el módulo y optar por el certificado.',
            'Answer all questions to validate the module and earn your certificate.',
            70.00, 3, 20, 100.00, true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c1_grad_id AND sort_order = 0) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000003',
            v_c1_grad_id,
            'single_choice',
            '¿Qué principio POUR garantiza que una persona que usa lector de pantalla perciba las imágenes mediante texto alternativo?',
            'Which POUR principle ensures a screen reader user perceives images through alternative text?',
            '{"es":["Perceptible","Operable","Comprensible","Robusto"],"en":["Perceivable","Operable","Understandable","Robust"]}'::jsonb,
            '0'::jsonb,
            'El principio Perceptible requiere alternativas textuales para contenido no textual.',
            'The Perceivable principle requires text alternatives for non-text content.',
            1.00,
            0
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c1_grad_id AND sort_order = 1) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000004',
            v_c1_grad_id,
            'single_choice',
            '¿Qué tamaño mínimo se recomienda para objetivos táctiles accesibles en interfaces móviles y web?',
            'What minimum size is recommended for accessible touch targets in mobile and web interfaces?',
            '{"es":["16x16 px","24x24 px","44x44 px","120x120 px"],"en":["16x16 px","24x24 px","44x44 px","120x120 px"]}'::jsonb,
            '2'::jsonb,
            '44x44 CSS px facilita la activación precisa para usuarios con movilidad reducida o pantallas táctiles.',
            '44x44 CSS px supports reliable activation for touch and motor-impaired users.',
            1.00,
            1
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Interactive Simulation 1 (Course 1, Lesson 2.1)
    INSERT INTO interactive_resources (
        id, slug, title_es, title_en, description_es, description_en,
        resource_kind, html_content, instructions_es, instructions_en,
        topic_prompt, source_provider, course_id, lesson_id, created_by, is_published
    ) VALUES (
        '25000000-0000-4000-8000-000000000001',
        'wcag-contrast-simulator',
        'Simulador Interactivo de Contraste WCAG 2.1',
        'Interactive WCAG 2.1 Contrast Simulator',
        'Ajusta colores de texto y fondo en tiempo real para verificar cumplimiento AA y AAA.',
        'Adjust foreground and background colors in real time to verify AA and AAA compliance.',
        'simulation',
        $HTML_SIM$<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>WCAG 2.1 Contrast Simulator</title>
<style>
  :root { font-family: system-ui, -apple-system, sans-serif; color-scheme: light; }
  body { margin: 0; padding: 16px; background: #f8fafc; color: #0f172a; }
  .wrap { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 16px; }
  h1 { font-size: 1.15rem; margin: 0 0 12px; }
  .controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 16px; }
  label { display: flex; flex-direction: column; gap: 6px; font-weight: 600; font-size: 0.9rem; }
  input[type="color"] { width: 100%; height: 44px; border: 1px solid #94a3b8; border-radius: 8px; cursor: pointer; background: #fff; }
  .preview { padding: 20px; border-radius: 10px; border: 1px solid #cbd5e1; margin-bottom: 14px; transition: background 0.15s ease, color 0.15s ease; }
  .stats { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .pill { padding: 6px 12px; border-radius: 999px; font-weight: 700; font-size: 0.85rem; }
  .ok { background: #dcfce7; color: #166534; }
  .bad { background: #fee2e2; color: #991b1b; }
  .presets { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
  button { min-height: 40px; padding: 6px 12px; border: 1px solid #1d4ed8; background: #eff6ff; color: #1e3a8a; border-radius: 8px; font-weight: 600; cursor: pointer; }
  button:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
</style>
</head>
<body>
<main class="wrap">
  <h1>Simulador de Contraste / WCAG Contrast Simulator</h1>
  <div class="controls">
    <label>Texto / Foreground (<span id="fgHex">#0F172A</span>)
      <input id="fg" type="color" value="#0f172a" />
    </label>
    <label>Fondo / Background (<span id="bgHex">#FFFFFF</span>)
      <input id="bg" type="color" value="#ffffff" />
    </label>
  </div>
  <section id="preview" class="preview" aria-live="polite">
    <p style="margin:0 0 8px; font-size:1rem; font-weight:600;">Texto normal (16px): La accesibilidad mejora la experiencia para todas las personas.</p>
    <p style="margin:0; font-size:1.5rem; font-weight:700;">Texto grande (24px): Large Heading Sample</p>
  </section>
  <div class="stats">
    <strong id="ratio">Ratio: 17.85:1</strong>
    <span id="aaNormal" class="pill ok">AA Normal (≥4.5): PASS</span>
    <span id="aaLarge" class="pill ok">AA Large (≥3.0): PASS</span>
    <span id="aaaNormal" class="pill ok">AAA (≥7.0): PASS</span>
  </div>
  <div class="presets">
    <button type="button" data-fg="#0f172a" data-bg="#ffffff">Navy / White</button>
    <button type="button" data-fg="#1d4ed8" data-bg="#eff6ff">Cobalt / Ice</button>
    <button type="button" data-fg="#94a3b8" data-bg="#ffffff">Low Contrast (Fail)</button>
  </div>
</main>
<script>
  function lin(c){const s=c/255;return s<=0.03928?s/12.92:Math.pow((s+0.055)/1.055,2.4);}
  function lum(hex){const n=parseInt(hex.slice(1),16);return 0.2126*lin((n>>16)&255)+0.7152*lin((n>>8)&255)+0.0722*lin(n&255);}
  function update(){
    const fg=document.getElementById('fg').value;
    const bg=document.getElementById('bg').value;
    document.getElementById('fgHex').textContent=fg.toUpperCase();
    document.getElementById('bgHex').textContent=bg.toUpperCase();
    const pv=document.getElementById('preview');
    pv.style.color=fg; pv.style.backgroundColor=bg;
    const l1=lum(fg), l2=lum(bg);
    const ratio=(Math.max(l1,l2)+0.05)/(Math.min(l1,l2)+0.05);
    document.getElementById('ratio').textContent='Ratio: '+ratio.toFixed(2)+':1';
    const set=(id,label,ok)=>{const el=document.getElementById(id);el.className='pill '+(ok?'ok':'bad');el.textContent=label+': '+(ok?'PASS':'FAIL');};
    set('aaNormal','AA Normal (≥4.5)',ratio>=4.5);
    set('aaLarge','AA Large (≥3.0)',ratio>=3.0);
    set('aaaNormal','AAA (≥7.0)',ratio>=7.0);
  }
  document.getElementById('fg').addEventListener('input',update);
  document.getElementById('bg').addEventListener('input',update);
  document.querySelectorAll('button[data-fg]').forEach(b=>b.addEventListener('click',()=>{
    document.getElementById('fg').value=b.dataset.fg;
    document.getElementById('bg').value=b.dataset.bg;
    update();
  }));
  update();
</script>
</body>
</html>$HTML_SIM$,
        'Selecciona colores de primer plano y fondo o prueba los ajustes predefinidos para observar el cumplimiento AA/AAA.',
        'Select foreground and background colors or test presets to observe AA/AAA compliance.',
        'WCAG 2.1 color contrast ratio simulation',
        'manual',
        v_c1_id,
        v_c1_l3_id,
        v_admin_id,
        true
    )
    ON CONFLICT (slug) DO NOTHING;

    -- ========================================================================
    -- 3. CURSO 2: Inteligencia Artificial Aplicada a la Docencia Digital
    -- ========================================================================
    INSERT INTO courses (
        id, slug, title_es, title_en, description_es, description_en,
        content_locale, status, passing_grade_pct, created_by, enabled_by, enabled_at
    ) VALUES (
        '20000000-0000-4000-8000-000000000002',
        'ia-aplicada-docencia-digital',
        'Inteligencia Artificial Aplicada a la Docencia Digital',
        'Applied Artificial Intelligence for Digital Teaching',
        'Diseña prompts pedagógicos, esquemas visuales tipo Napkin, prácticas formativas y minijuegos interactivos HTML con Gemini.',
        'Design pedagogical prompts, Napkin-style visual diagrams, formative practices, and interactive HTML minigames with Gemini.',
        'es',
        'published',
        75.00,
        v_admin_id,
        v_admin_id,
        now()
    )
    ON CONFLICT (slug) DO NOTHING;

    SELECT id INTO v_c2_id
      FROM courses
     WHERE slug = 'ia-aplicada-docencia-digital'
     LIMIT 1;

    INSERT INTO course_teachers (course_id, teacher_id, is_primary, assigned_by)
    SELECT v_c2_id,
           v_teacher_id,
           NOT EXISTS (SELECT 1 FROM course_teachers WHERE course_id = v_c2_id AND is_primary = true),
           v_admin_id
    ON CONFLICT (course_id, teacher_id) DO NOTHING;

    INSERT INTO enrollments (student_id, course_id, status)
    VALUES (v_student_id, v_c2_id, 'active')
    ON CONFLICT (student_id, course_id) DO NOTHING;

    -- C2 Module 1 (sort_order = 0)
    SELECT id INTO v_c2_m1_id FROM modules WHERE course_id = v_c2_id AND sort_order = 0 LIMIT 1;
    IF v_c2_m1_id IS NULL THEN
        v_c2_m1_id := '21000000-0000-4000-8000-000000000003';
        INSERT INTO modules (id, course_id, title_es, title_en, sort_order, is_published)
        VALUES (v_c2_m1_id, v_c2_id, 'Módulo 1: Ingeniería de Prompts Educativos', 'Module 1: Educational Prompt Engineering', 0, true)
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C2 Module 2 (sort_order = 1)
    SELECT id INTO v_c2_m2_id FROM modules WHERE course_id = v_c2_id AND sort_order = 1 LIMIT 1;
    IF v_c2_m2_id IS NULL THEN
        v_c2_m2_id := '21000000-0000-4000-8000-000000000004';
        INSERT INTO modules (id, course_id, title_es, title_en, sort_order, is_published)
        VALUES (v_c2_m2_id, v_c2_id, 'Módulo 2: Evaluación Formativa y Gamificación', 'Module 2: Formative Assessment & Gamification', 1, true)
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C2 Lesson 1.1 (video, sort_order = 0)
    SELECT id INTO v_c2_l1_id FROM lessons WHERE module_id = v_c2_m1_id AND sort_order = 0 LIMIT 1;
    IF v_c2_l1_id IS NULL THEN
        v_c2_l1_id := '22000000-0000-4000-8000-000000000004';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            visual_aids_json, content_locale, duration_sec, sort_order, is_published
        ) VALUES (
            v_c2_l1_id,
            v_c2_m1_id,
            'video',
            'Diseño de Prompts Pedagógicos con Gemini',
            'Designing Pedagogical Prompts with Gemini',
            E'## Fórmula R-C-T-R para Docentes\n\nUn prompt pedagógico efectivo combina cuatro elementos:\n\n- **Rol**: perfil experto del modelo.\n- **Contexto**: nivel académico, idioma y objetivos.\n- **Tarea**: lección, rúbrica o práctica esperada.\n- **Restricciones**: accesibilidad, extensión y formato JSON/Markdown.',
            E'## R-C-T-C Formula for Educators\n\nAn effective teaching prompt combines four building blocks:\n\n- **Role**: expert instructional persona.\n- **Context**: academic level, locale, and learning outcomes.\n- **Task**: lesson, rubric, or practice item requested.\n- **Constraints**: accessibility, length, and structured output.',
            E'### Chuleta rápida R-C-T-R\n- Especifica siempre idioma (`es`/`en`), público y criterios de evaluación.\n- Revisa el borrador generado antes de publicarlo.',
            E'### R-C-T-C Cheat Sheet\n- Always specify locale (`es`/`en`), target audience, and grading criteria.\n- Review AI drafts before publishing.',
            '[
              {
                "id": "33000000-0000-4000-8000-000000000004",
                "titleEs": "Arquitectura de un Prompt Docente (R-C-T-R)",
                "titleEn": "Teaching Prompt Architecture (R-C-T-C)",
                "captionEs": "Componentes esenciales para obtener contenido educativo consistente.",
                "captionEn": "Essential components for consistent educational output.",
                "altEs": "Esquema de cuatro bloques: Rol, Contexto, Tarea y Restricciones.",
                "altEn": "Four-block diagram: Role, Context, Task, and Constraints.",
                "diagramKind": "pillars",
                "imageKey": null,
                "storageDriver": null,
                "nodes": [
                  {"labelEs": "Rol", "labelEn": "Role", "detailEs": "Define la experiencia docente requerida.", "detailEn": "Define the required teaching expertise."},
                  {"labelEs": "Contexto", "labelEn": "Context", "detailEs": "Nivel estudiantil e idioma bilingüe.", "detailEn": "Student level and bilingual locale."},
                  {"labelEs": "Tarea", "labelEn": "Task", "detailEs": "Actividad, guía o simulación concreta.", "detailEn": "Concrete activity, guide, or simulation."},
                  {"labelEs": "Restricciones", "labelEn": "Constraints", "detailEs": "Criterios WCAG y formato verificable.", "detailEn": "WCAG criteria and verifiable format."}
                ]
              }
            ]'::jsonb,
            'es',
            480,
            0,
            true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C2 Lesson 1.2 (article, sort_order = 1)
    SELECT id INTO v_c2_l2_id FROM lessons WHERE module_id = v_c2_m1_id AND sort_order = 1 LIMIT 1;
    IF v_c2_l2_id IS NULL THEN
        v_c2_l2_id := '22000000-0000-4000-8000-000000000005';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            visual_aids_json, content_locale, duration_sec, sort_order, is_published
        ) VALUES (
            v_c2_l2_id,
            v_c2_m1_id,
            'article',
            'Pensamiento Visual y Esquemas Napkin',
            'Visual Thinking & Napkin Diagrams',
            E'## Síntesis Visual Post-Video\n\nTransformar explicaciones largas en **diagramas de flujo, pilares o ciclos** reduce la carga cognitiva y mejora la retención estudiantil, siempre acompañados de texto alternativo descriptivo (`alt`).',
            E'## Post-Video Visual Synthesis\n\nTurning long explanations into **flow, pillar, or cycle diagrams** reduces cognitive load and boosts retention—always paired with descriptive alternative text (`alt`).',
            E'### Regla de Oro Visual\n- Máximo 4 a 6 nodos por esquema.\n- Contraste ≥ 4.5:1 en cada tarjeta.',
            E'### Visual Golden Rule\n- Maximum 4 to 6 nodes per diagram.\n- Maintain >= 4.5:1 contrast inside every card.',
            '[
              {
                "id": "33000000-0000-4000-8000-000000000005",
                "titleEs": "Tipos de Esquemas Visuales",
                "titleEn": "Visual Diagram Archetypes",
                "captionEs": "Cuándo elegir pilares, flujo o ciclo en notas educativas.",
                "captionEn": "When to pick pillars, flow, or cycle in study notes.",
                "altEs": "Tres pilares: Flujo para procesos, Pilares para conceptos, Ciclo para iteraciones.",
                "altEn": "Three pillars: Flow for processes, Pillars for concepts, Cycle for iterations.",
                "diagramKind": "pillars",
                "imageKey": null,
                "storageDriver": null,
                "nodes": [
                  {"labelEs": "Flow (Flujo)", "labelEn": "Flow", "detailEs": "Secuencias y procedimientos ordenados.", "detailEn": "Ordered sequences and procedures."},
                  {"labelEs": "Pillars (Pilares)", "labelEn": "Pillars", "detailEs": "Principios y categorías paralelas.", "detailEn": "Parallel principles and categories."},
                  {"labelEs": "Cycle (Ciclo)", "labelEn": "Cycle", "detailEs": "Mejora continua y retroalimentación.", "detailEn": "Continuous improvement and feedback."}
                ]
              }
            ]'::jsonb,
            'es',
            300,
            1,
            true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C2 Lesson 2.1 (quiz + minigame, sort_order = 0 in module 2)
    SELECT id INTO v_c2_l3_id FROM lessons WHERE module_id = v_c2_m2_id AND sort_order = 0 LIMIT 1;
    IF v_c2_l3_id IS NULL THEN
        v_c2_l3_id := '22000000-0000-4000-8000-000000000006';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            visual_aids_json, content_locale, duration_sec, sort_order, is_published
        ) VALUES (
            v_c2_l3_id,
            v_c2_m2_id,
            'quiz',
            'Aprendizaje Activo con Minijuegos HTML',
            'Active Learning with HTML Minigames',
            E'## Gamificación Segura en Sandbox\n\nLos minijuegos educativos en HTML permiten practicar conceptos de forma lúdica dentro de un `<iframe>` aislado (`sandbox="allow-scripts"` sin acceso al origen de la plataforma). Completa el **Desafío Constructor de Prompts** y luego realiza la evaluación final.',
            E'## Safe Sandboxed Gamification\n\nHTML educational minigames let learners practice concepts playfully inside an isolated `<iframe>` (`sandbox="allow-scripts"` with no same-origin access). Complete the **Prompt Builder Challenge** and then take the final assessment.',
            E'### Buenas prácticas de gamificación\n- Retroalimentación inmediata y racha positiva.\n- Controles accesibles mediante teclado y botones claros.',
            E'### Gamification Best Practices\n- Immediate feedback and positive streaks.\n- Keyboard-accessible controls and clear buttons.',
            '[
              {
                "id": "33000000-0000-4000-8000-000000000006",
                "titleEs": "Ciclo de Práctica Gamificada",
                "titleEn": "Gamified Practice Loop",
                "captionEs": "Dinámica de reto, respuesta, retroalimentación y dominio.",
                "captionEn": "Challenge, response, feedback, and mastery loop.",
                "altEs": "Ciclo: Reto breve, Acción del estudiante, Feedback inmediato.",
                "altEn": "Cycle: Short challenge, Learner action, Immediate feedback.",
                "diagramKind": "cycle",
                "imageKey": null,
                "storageDriver": null,
                "nodes": [
                  {"labelEs": "Reto", "labelEn": "Challenge", "detailEs": "Escenario breve y contextualizado.", "detailEn": "Short contextualized scenario."},
                  {"labelEs": "Decisión", "labelEn": "Decision", "detailEs": "Selección activa del estudiante.", "detailEn": "Active choice by the learner."},
                  {"labelEs": "Feedback", "labelEn": "Feedback", "detailEs": "Explicación inmediata y puntaje.", "detailEn": "Immediate explanation and score."}
                ]
              }
            ]'::jsonb,
            'es',
            420,
            0,
            true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C2 Practice Assessment (linked to Lesson 1.1)
    SELECT id INTO v_c2_prac_id
      FROM assessments
     WHERE course_id = v_c2_id AND assessment_type = 'practice' AND title_es = 'Práctica: Fórmula R-C-T-R'
     LIMIT 1;
    IF v_c2_prac_id IS NULL THEN
        v_c2_prac_id := '23000000-0000-4000-8000-000000000003';
        INSERT INTO assessments (
            id, course_id, module_id, lesson_id, assessment_type,
            title_es, title_en, instructions_es, instructions_en,
            passing_score_pct, max_attempts, time_limit_min, weight_pct, is_published
        ) VALUES (
            v_c2_prac_id, v_c2_id, v_c2_m1_id, v_c2_l1_id, 'practice',
            'Práctica: Fórmula R-C-T-R',
            'Practice: R-C-T-C Formula',
            'Comprueba tu comprensión sobre la estructura de prompts educativos.',
            'Check your understanding of educational prompt structure.',
            70.00, 99, NULL, 0.00, true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c2_prac_id AND sort_order = 0) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000005',
            v_c2_prac_id,
            'single_choice',
            'En la fórmula R-C-T-R, ¿qué define el nivel académico e idioma del alumnado?',
            'In the R-C-T-C formula, which component defines the student level and language?',
            '{"es":["Rol","Contexto","Tarea","Restricciones"],"en":["Role","Context","Task","Constraints"]}'::jsonb,
            '1'::jsonb,
            'El Contexto sitúa al modelo respecto a audiencia, nivel educativo e idioma.',
            'Context grounds the model on audience, academic level, and language.',
            1.00,
            0
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c2_prac_id AND sort_order = 1) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000006',
            v_c2_prac_id,
            'true_false',
            'Los materiales generados por IA deben revisarse pedagógicamente antes de publicarse.',
            'AI-generated teaching materials should be pedagogically reviewed before publishing.',
            '{"es":["Verdadero","Falso"],"en":["True","False"]}'::jsonb,
            '0'::jsonb,
            'Correcto: el docente valida precisión disciplinar, tono inclusivo y accesibilidad.',
            'Correct: the educator validates accuracy, inclusive tone, and accessibility.',
            1.00,
            1
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C2 Graded Assessment (module 2)
    SELECT id INTO v_c2_grad_id
      FROM assessments
     WHERE course_id = v_c2_id AND assessment_type = 'graded' AND title_es = 'Evaluación Final: IA en Docencia Digital'
     LIMIT 1;
    IF v_c2_grad_id IS NULL THEN
        v_c2_grad_id := '23000000-0000-4000-8000-000000000004';
        INSERT INTO assessments (
            id, course_id, module_id, lesson_id, assessment_type,
            title_es, title_en, instructions_es, instructions_en,
            passing_score_pct, max_attempts, time_limit_min, weight_pct, is_published
        ) VALUES (
            v_c2_grad_id, v_c2_id, v_c2_m2_id, NULL, 'graded',
            'Evaluación Final: IA en Docencia Digital',
            'Final Assessment: AI in Digital Teaching',
            'Completa las preguntas para aprobar el curso (nota mínima 75%).',
            'Complete all questions to pass the course (minimum grade 75%).',
            75.00, 3, 25, 100.00, true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c2_grad_id AND sort_order = 0) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000007',
            v_c2_grad_id,
            'single_choice',
            '¿Qué arquetipo visual tipo Napkin es ideal para mostrar una secuencia paso a paso?',
            'Which Napkin visual archetype is ideal for showing a step-by-step sequence?',
            '{"es":["Pillars (Pilares)","Flow (Flujo)","Tabla plana","Párrafo largo"],"en":["Pillars","Flow","Flat table","Long paragraph"]}'::jsonb,
            '1'::jsonb,
            'Flow (Flujo) representa etapas secuenciales de forma clara.',
            'Flow represents sequential steps clearly.',
            1.00,
            0
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c2_grad_id AND sort_order = 1) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000008',
            v_c2_grad_id,
            'single_choice',
            '¿Por qué se ejecuta un minijuego HTML dentro de <iframe sandbox="allow-scripts"> sin allow-same-origin?',
            'Why is an HTML minigame rendered inside <iframe sandbox="allow-scripts"> without allow-same-origin?',
            '{"es":["Para acelerar descargas de video","Para aislar el código HTML y evitar acceso a cookies o DOM de la plataforma","Para desactivar CSS","Para omitir la calificación"],"en":["To speed up video downloads","To isolate HTML execution from platform cookies and DOM","To disable CSS","To skip grading"]}'::jsonb,
            '1'::jsonb,
            'Omitir allow-same-origin impide que scripts del recurso lean cookies, localStorage o el DOM padre.',
            'Omitting allow-same-origin prevents resource scripts from reading cookies, localStorage, or parent DOM.',
            1.00,
            1
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Interactive Minigame 2 (Course 2, Lesson 2.1)
    INSERT INTO interactive_resources (
        id, slug, title_es, title_en, description_es, description_en,
        resource_kind, html_content, instructions_es, instructions_en,
        topic_prompt, source_provider, course_id, lesson_id, created_by, is_published
    ) VALUES (
        '25000000-0000-4000-8000-000000000002',
        'prompt-builder-minigame',
        'Minijuego: Desafío Constructor de Prompts R-C-T-R',
        'Minigame: R-C-T-C Prompt Builder Challenge',
        'Clasifica fragmentos de prompts en Rol, Contexto, Tarea o Restricciones para ganar puntos y racha.',
        'Classify prompt snippets into Role, Context, Task, or Constraints to earn points and streaks.',
        'minigame',
        $HTML_GAME$<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Prompt Builder Minigame</title>
<style>
  :root { font-family: system-ui, -apple-system, sans-serif; color-scheme: light; }
  body { margin: 0; padding: 16px; background: #f8fafc; color: #0f172a; }
  .card { max-width: 700px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 12px; padding: 18px; }
  .hud { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-bottom: 12px; font-weight: 700; }
  .prompt-box { padding: 16px; background: #eff6ff; border: 2px solid #1d4ed8; border-radius: 10px; font-size: 1.05rem; margin-bottom: 14px; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  button { min-height: 46px; padding: 10px 14px; font-size: 0.95rem; font-weight: 700; border-radius: 8px; border: 1.5px solid #334155; background: #fff; color: #0f172a; cursor: pointer; }
  button:hover { background: #f1f5f9; }
  button:focus-visible { outline: 3px solid #1d4ed8; outline-offset: 2px; }
  .feedback { margin-top: 14px; padding: 10px 12px; border-radius: 8px; font-weight: 600; min-height: 24px; }
  .ok { background: #dcfce7; color: #166534; }
  .err { background: #fee2e2; color: #991b1b; }
  .restart { margin-top: 12px; background: #1d4ed8; color: #fff; border-color: #1d4ed8; }
</style>
</head>
<body>
<main class="card">
  <div class="hud">
    <span>Desafío R-C-T-R / Prompt Challenge</span>
    <span id="score">Puntos: 0 · Racha: 0</span>
  </div>
  <div id="question" class="prompt-box" aria-live="polite"></div>
  <div id="choices" class="grid">
    <button type="button" data-cat="rol">Rol / Role</button>
    <button type="button" data-cat="contexto">Contexto / Context</button>
    <button type="button" data-cat="tarea">Tarea / Task</button>
    <button type="button" data-cat="restricciones">Restricciones / Constraints</button>
  </div>
  <div id="fb" class="feedback" aria-live="polite"></div>
  <button id="resetBtn" type="button" class="restart" style="display:none;">Jugar de nuevo / Play again</button>
</main>
<script>
  const items = [
    { text: '“Actúa como diseñador instruccional experto en WCAG 2.1.”', ans: 'rol' },
    { text: '“Dirigido a estudiantes universitarios de primer año en español.”', ans: 'contexto' },
    { text: '“Genera 4 preguntas diagnósticas de opción múltiple con explicación.”', ans: 'tarea' },
    { text: '“Limita cada explicación a 40 palabras y usa lenguaje claro.”', ans: 'restricciones' }
  ];
  let idx = 0, score = 0, streak = 0;
  function render(){
    document.getElementById('score').textContent = 'Puntos: ' + score + ' · Racha: ' + streak;
    const q = document.getElementById('question');
    const choices = document.getElementById('choices');
    const resetBtn = document.getElementById('resetBtn');
    if (idx >= items.length) {
      q.textContent = '¡Reto completado! Puntaje final: ' + score + ' / ' + (items.length * 10);
      choices.style.display = 'none';
      resetBtn.style.display = 'inline-block';
      return;
    }
    q.textContent = 'Fragmento ' + (idx + 1) + '/' + items.length + ': ' + items[idx].text;
    choices.style.display = 'grid';
    resetBtn.style.display = 'none';
  }
  document.querySelectorAll('#choices button').forEach(btn => {
    btn.addEventListener('click', () => {
      if (idx >= items.length) return;
      const fb = document.getElementById('fb');
      if (btn.dataset.cat === items[idx].ans) {
        streak += 1; score += 10;
        fb.className = 'feedback ok';
        fb.textContent = '✓ ¡Correcto! +10 puntos';
      } else {
        streak = 0;
        fb.className = 'feedback err';
        fb.textContent = '✗ Era: ' + items[idx].ans.toUpperCase();
      }
      idx += 1;
      render();
    });
  });
  document.getElementById('resetBtn').addEventListener('click', () => {
    idx = 0; score = 0; streak = 0;
    const fb = document.getElementById('fb');
    fb.className = 'feedback'; fb.textContent = '';
    render();
  });
  render();
</script>
</body>
</html>$HTML_GAME$,
        'Lee cada fragmento del prompt y selecciona si corresponde a Rol, Contexto, Tarea o Restricciones.',
        'Read each prompt snippet and classify it as Role, Context, Task, or Constraints.',
        'Pedagogical prompt engineering R-C-T-C classification minigame',
        'manual',
        v_c2_id,
        v_c2_l3_id,
        v_admin_id,
        true
    )
    ON CONFLICT (slug) DO NOTHING;
END $$;
