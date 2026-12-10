-- ============================================================================
-- Frateli LMS — Migración 007: Unidad Modelo Nous-STEAM (Convocatoria 01-2027)
-- Curso 3: Historia y Valores (6 etapas completas, 1821-1949)
-- Curso 4: Taller de Español (>= 200 palabras y lectura oral)
-- ============================================================================

DO $$
DECLARE
    v_admin_id      UUID;
    v_teacher_id    UUID;
    v_student_id    UUID;

    -- Course 3: Historia y Valores (Convocatoria 01-2027 MEP-DGEC)
    v_c3_id         UUID;
    v_c3_m1_id      UUID;
    v_c3_l1_id      UUID;
    v_c3_l2_id      UUID;
    v_c3_l3_id      UUID;
    v_c3_l4_id      UUID;
    v_c3_l5_id      UUID;
    v_c3_l6_id      UUID;
    v_c3_prac_id    UUID;
    v_c3_grad_id    UUID;

    -- Course 4: Taller de Español (Acompañamiento de lectoescritura)
    v_c4_id         UUID;
    v_c4_m1_id      UUID;
    v_c4_l1_id      UUID;
    v_c4_l2_id      UUID;
BEGIN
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
        RETURN;
    END IF;

    SELECT id INTO v_teacher_id
      FROM users
     WHERE email = 'docente@frateli.edu'
     LIMIT 1;

    SELECT id INTO v_student_id
      FROM users
     WHERE email = 'estudiante@frateli.edu'
     LIMIT 1;

    -- ========================================================================
    -- 1. CURSO 3: Historia y Valores — Convocatoria 01-2027 (MEP-DGEC)
    -- ========================================================================
    INSERT INTO courses (
        id, slug, title_es, title_en, description_es, description_en,
        content_locale, status, passing_grade_pct, created_by, enabled_by, enabled_at
    ) VALUES (
        '20000000-0000-4000-8000-000000000010',
        'historia-y-valores-mep',
        'Historia y Valores — Convocatoria 01-2027',
        'History and Values — Call 01-2027',
        'Unidad modelo bajo el enfoque Nous-STEAM sobre la construcción civilista de Costa Rica (1821–1949), con micro-cápsula interactiva, notas 10-10-10, ejemplos resueltos, autopsia de distractores y taller de expresión cívica.',
        'Model Nous-STEAM unit on Costa Rica''s civic state-building (1821–1949), featuring an interactive micro-capsule, 10-10-10 guided notes, worked examples, distractor autopsy practice, and civic writing workshop.',
        'es',
        'published',
        70.00,
        v_admin_id,
        v_admin_id,
        now()
    )
    ON CONFLICT (slug) DO NOTHING;

    SELECT id INTO v_c3_id
      FROM courses
     WHERE slug = 'historia-y-valores-mep'
     LIMIT 1;

    IF v_teacher_id IS NOT NULL THEN
        INSERT INTO course_teachers (course_id, teacher_id, is_primary, assigned_by)
        SELECT v_c3_id,
               v_teacher_id,
               NOT EXISTS (SELECT 1 FROM course_teachers WHERE course_id = v_c3_id AND is_primary = true),
               v_admin_id
        ON CONFLICT (course_id, teacher_id) DO NOTHING;
    END IF;

    IF v_student_id IS NOT NULL THEN
        INSERT INTO enrollments (student_id, course_id, status)
        VALUES (v_student_id, v_c3_id, 'active')
        ON CONFLICT (student_id, course_id) DO NOTHING;
    END IF;

    -- Module 1 (nous_enabled = true)
    SELECT id INTO v_c3_m1_id
      FROM modules
     WHERE course_id = v_c3_id AND sort_order = 0
     LIMIT 1;

    IF v_c3_m1_id IS NULL THEN
        v_c3_m1_id := '21000000-0000-4000-8000-000000000010';
        INSERT INTO modules (
            id, course_id, title_es, title_en, sort_order, is_published,
            nous_enabled, nous_metadata_json
        ) VALUES (
            v_c3_m1_id,
            v_c3_id,
            'Unidad 1: De la Independencia al Estado Social de Derecho (1821–1949)',
            'Unit 1: From Independence to the Social State of Law (1821–1949)',
            0,
            true,
            true,
            $JSON${
              "convocatoria": "01-2027",
              "companionCourseSlug": "taller-espanol-mep",
              "mottoEs": "Servimos educando",
              "mottoEn": "We serve by educating",
              "nepsis": {
                "titleEs": "Anclaje Nepsis: El dilema de Cartago en 1821",
                "titleEn": "Nepsis Anchor: Cartago's 1821 Dilemma",
                "problemEs": "En octubre de 1821, los cabildos costarricenses recibieron la noticia de la Independencia sin un ejército profesional ni un tesoro consolidado. ¿Cómo lograr estabilidad sin caer en la guerra civil?",
                "problemEn": "In October 1821, Costa Rican town councils received news of Independence without a standing army or consolidated treasury. How could stability be achieved without falling into civil war?",
                "questionEs": "¿Qué valores cívicos e instituciones permitieron transitar de una provincia colonial al Estado Social de Derecho?",
                "questionEn": "Which civic values and institutions enabled the transition from a colonial province to a Social State of Law?"
              },
              "praxis": {
                "targetCourseSlug": "taller-espanol-mep",
                "minWords": 200
              }
            }$JSON$::jsonb
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Lesson 1 (Stage 1: Anclaje Nepsis)
    SELECT id INTO v_c3_l1_id FROM lessons WHERE module_id = v_c3_m1_id AND sort_order = 0 LIMIT 1;
    IF v_c3_l1_id IS NULL THEN
        v_c3_l1_id := '22000000-0000-4000-8000-000000000011';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            content_locale, duration_sec, sort_order, is_published, nous_stage
        ) VALUES (
            v_c3_l1_id,
            v_c3_m1_id,
            'article',
            'Etapa 1: Anclaje Nepsis — ¿Cómo se construye una república civilista?',
            'Stage 1: Nepsis Anchor — How Is a Civilian Republic Built?',
            E'## Situación problema: Octubre y diciembre de 1821\n\nEl **29 de octubre de 1821**, el Ayuntamiento de Cartago suscribió el Acta de Independencia tras conocerse la emancipación de Guatemala y los Nublados del Día. Semanas después, representantes de los principales pueblos acordaron el **Pacto Social Fundamental Interino** —conocido como el *Pacto de Concordia* (1 de diciembre de 1821)— para gobernar por consenso civil y rotación entre ciudades.\n\nA diferencia de otras regiones que quedaron atrapadas en caudillismos armados prolongados, Costa Rica fue tejiendo una tradición donde la **educación pública**, la **deliberación institucional** y la **solidaridad social** funcionaron como ejes de cohesión.\n\n### Pregunta generadora\n\n> *¿Por qué un país pequeño y con recursos limitados decidió apostar históricamente por la escuela, el acuerdo jurídico y la reforma social en lugar de sostener un aparato militar permanente?*\n\nTómate un momento para anotar tu intuición inicial antes de pasar a la micro-cápsula en video.',
            E'## Problem Situation: October and December 1821\n\nOn **October 29, 1821**, the Cartago Town Council signed the Act of Independence upon learning of Central American emancipation. Weeks later, delegates from the main towns negotiated the **Interim Fundamental Social Pact** —known as the *Pact of Concord* (December 1, 1821)— establishing civilian consensus and rotating governance among cities.\n\nUnlike regions trapped in prolonged armed strongman rule, Costa Rica gradually built a civic tradition where **public education**, **institutional deliberation**, and **social solidarity** served as pillars of cohesion.\n\n### Guiding Question\n\n> *Why did a small country with modest resources historically invest in schools, constitutional consensus, and social reform rather than maintaining a permanent military apparatus?*\n\nTake a moment to record your initial reflection before moving to the video micro-capsule.',
            E'### Propósito de la Etapa Nepsis\n- Activar tu atención (*nepsis* = vigilia serena) a partir de un dilema histórico concreto.\n- Conectar 1821 con los debates actuales sobre ciudadanía, educación y justicia social.',
            E'### Purpose of the Nepsis Stage\n- Activate attentive focus (*nepsis* = calm vigilance) around a concrete historical dilemma.\n- Connect 1821 with present-day debates on citizenship, education, and social justice.',
            'es',
            240,
            0,
            true,
            1
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Lesson 2 (Stage 2: Micro-cápsula en video + Pausa Activa)
    SELECT id INTO v_c3_l2_id FROM lessons WHERE module_id = v_c3_m1_id AND sort_order = 1 LIMIT 1;
    IF v_c3_l2_id IS NULL THEN
        v_c3_l2_id := '22000000-0000-4000-8000-000000000012';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            content_locale, duration_sec, sort_order, is_published,
            nous_stage, external_video_url, external_vtt_es_url, external_vtt_en_url,
            interpolated_at_sec, interpolated_question_json
        ) VALUES (
            v_c3_l2_id,
            v_c3_m1_id,
            'video',
            'Etapa 2: Micro-cápsula — Del Pacto de Concordia a la Segunda República',
            'Stage 2: Micro-Capsule — From the Pact of Concord to the Second Republic',
            E'## Micro-cápsula guiada (4 min 30 s)\n\nEn este recorrido audiovisual sintetizamos cuatro hitos fundamentales del temario **Historia y Valores (Convocatoria 01-2027)**:\n\n1. **1821**: El Pacto de Concordia como primera constitución de consenso.\n2. **1856–1857**: La Campaña Nacional en defensa de la soberanía.\n3. **1880s**: La Reforma Educativa liberal y la consolidación de la enseñanza primaria.\n4. **1940–1949**: Las Garantías Sociales, la abolición del ejército y la Constitución de 1949.\n\nAl llegar al segundo **00:15**, el reproductor hará una pausa activa para resolver un breve dilema de comprensión antes de continuar.',
            E'## Guided Micro-Capsule (4 min 30 s)\n\nIn this audiovisual walkthrough we synthesize four core milestones for **History and Values (Call 01-2027)**:\n\n1. **1821**: The Pact of Concord as Costa Rica''s first consensus constitution.\n2. **1856–1857**: The National Campaign defending sovereignty.\n3. **1880s**: Liberal Education Reform consolidating primary schooling.\n4. **1940–1949**: Social Guarantees, abolition of the army, and the 1949 Constitution.\n\nAt **00:15**, the player pauses for an active mini-dilemma check before unlocking the rest of the lesson.',
            E'### Guía de observación\n- Presta atención a cómo cada reforma amplía derechos: civiles (1821), educativos (1886), sociales (1943) y electorales (1949).',
            E'### Viewing Guide\n- Notice how each reform expands rights: civil consensus (1821), education (1886), social protections (1943), and electoral guarantees (1949).',
            'es',
            270,
            1,
            true,
            2,
            '/media/historia-valores-nepsis.mp4',
            '/media/historia-valores-nepsis.es.vtt',
            '/media/historia-valores-nepsis.en.vtt',
            15,
            $JSON${
              "promptEs": "Tras conocerse la Independencia en 1821, ¿qué buscó garantizar principalmente el Pacto de Concordia (Pacto Social Fundamental Interino) en Costa Rica?",
              "promptEn": "Following news of Independence in 1821, what did the Pact of Concord (Interim Fundamental Social Pact) primarily seek to guarantee in Costa Rica?",
              "optionsEs": [
                "Centralizar el poder absoluto en un jefe militar vitalicio en Cartago.",
                "Organizar una Junta Superior Gubernativa civil, colegiada y rotativa por consenso entre los pueblos.",
                "Instaurar de inmediato las garantías laborales y la Caja Costarricense de Seguro Social.",
                "Suprimir todos los cabildos locales para integrarse al Virreinato de Nueva Granada."
              ],
              "optionsEn": [
                "Centralize absolute power in a lifelong military commander in Cartago.",
                "Establish a civilian, collegiate, rotating Governing Junta through consensus among the towns.",
                "Immediately enact labor guarantees and the Costa Rican Social Security Fund.",
                "Abolish all town councils to join the Viceroyalty of New Granada."
              ],
              "correctIndex": 1,
              "explanationEs": "El Pacto de Concordia (1 de diciembre de 1821) creó una Junta Superior Gubernativa colegiada y rotativa entre Cartago, San José, Heredia y Alajuela, afirmando una salida institucional y civilista. Las Garantías Sociales y la CCSS surgieron mucho después, en la década de 1940.",
              "explanationEn": "The Pact of Concord (December 1, 1821) created a collegiate, rotating Governing Junta across Cartago, San José, Heredia, and Alajuela, affirming a civilian institutional path. Social Guarantees and the CCSS emerged much later, in the 1940s."
            }$JSON$::jsonb
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Lesson 3 (Stage 3: Contexto Histórico y Notas Guiadas 10-10-10)
    SELECT id INTO v_c3_l3_id FROM lessons WHERE module_id = v_c3_m1_id AND sort_order = 2 LIMIT 1;
    IF v_c3_l3_id IS NULL THEN
        v_c3_l3_id := '22000000-0000-4000-8000-000000000013';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            visual_aids_json, content_locale, duration_sec, sort_order, is_published,
            nous_stage, guided_notes_json
        ) VALUES (
            v_c3_l3_id,
            v_c3_m1_id,
            'article',
            'Etapa 3: Contexto Histórico y Notas Guiadas (10-10-10)',
            'Stage 3: Historical Context & Guided Notes (10-10-10)',
            E'## Método de Notas Guiadas 10-10-10\n\nPara estudiar historia sin memorización mecánica, organizamos la unidad en **tres bloques de diez elementos**:\n\n- **10 claves de contexto histórico** (procesos de 1821 a 1949).\n- **10 conceptos y figuras institucionales** con definición precisa.\n- **10 ideas de síntesis** para argumentación escrita y resolución de ítems.\n\nRevisa cada pestaña o tarjeta inferior con calma y compara cómo se articulan los períodos.',
            E'## The 10-10-10 Guided Notes Method\n\nTo study history without rote memorization, we organize the unit into **three blocks of ten items**:\n\n- **10 historical context milestones** (processes from 1821 to 1949).\n- **10 key concepts and institutions** with concise definitions.\n- **10 synthesis takeaways** for written essays and item analysis.\n\nReview each block carefully and trace how historical periods connect.',
            E'### Estrategia de lectura\n- Identifica siempre el siglo y la década de cada reforma.\n- Distingue entre reformas liberales (educación y Estado laico) y reformas sociales (seguridad social y trabajo).',
            E'### Reading Strategy\n- Always anchor each reform to its decade.\n- Distinguish liberal reforms (public education and secular institutions) from 1940s social reforms (social security and labor rights).',
            $JSON$[
              {
                "id": "33000000-0000-4000-8000-000000000011",
                "titleEs": "Ruta Institucional de Costa Rica (1821–1949)",
                "titleEn": "Costa Rica's Institutional Path (1821–1949)",
                "captionEs": "Continuidad histórica desde el consenso civil de 1821 hasta la Constitución de 1949.",
                "captionEn": "Historical continuity from the 1821 civilian pact to the 1949 Constitution.",
                "altEs": "Diagrama de flujo con 5 hitos: 1821 Pacto de Concordia, 1856 Campaña Nacional, 1886 Reforma Educativa, 1943 Garantías Sociales, 1949 Constitución y TSE.",
                "altEn": "Flow diagram with 5 milestones: 1821 Pact of Concord, 1856 National Campaign, 1886 Education Reform, 1943 Social Guarantees, 1949 Constitution and TSE.",
                "diagramKind": "flow",
                "imageKey": null,
                "storageDriver": null,
                "nodes": [
                  {"labelEs": "1821 · Concordia", "labelEn": "1821 · Concord Pact", "detailEs": "Primer pacto político civil y junta rotativa.", "detailEn": "First civilian political pact and rotating junta."},
                  {"labelEs": "1856 · Soberanía", "labelEn": "1856 · Sovereignty", "detailEs": "Campaña Nacional frente a William Walker.", "detailEn": "National Campaign against William Walker."},
                  {"labelEs": "1886 · Educación", "labelEn": "1886 · Education", "detailEs": "Enseñanza primaria gratuita, laica y obligatoria.", "detailEn": "Free, secular, compulsory primary schooling."},
                  {"labelEs": "1943 · Reforma Social", "labelEn": "1943 · Social Reform", "detailEs": "CCSS, Código de Trabajo y Garantías Sociales.", "detailEn": "CCSS, Labor Code, and Social Guarantees."},
                  {"labelEs": "1949 · Segunda República", "labelEn": "1949 · Second Republic", "detailEs": "Abolición del ejército y creación del TSE.", "detailEn": "Army abolition and creation of the TSE."}
                ]
              }
            ]$JSON$::jsonb,
            'es',
            420,
            2,
            true,
            3,
            $JSON${
              "context10": {
                "es": [
                  "1821: El 29 de octubre se firma el Acta de Independencia en Cartago y el 1 de diciembre se aprueba el Pacto de Concordia.",
                  "1823: Tras la batalla de Ochomogo, se consolida la opción republicana frente a la anexión al Imperio Mexicano y la capital pasa a San José.",
                  "1824: El Partido de Nicoya decide libremente anexarse a Costa Rica el 25 de julio («De la Patria por nuestra voluntad»).",
                  "1856–1857: Bajo la presidencia de Juan Rafael Mora Porras, Costa Rica enfrenta la Campaña Nacional para resguardar la soberanía ante los filibusteros.",
                  "1869: La Constitución política consagra la enseñanza primaria como gratuita, obligatoria y costeada por la Nación.",
                  "1882–1889: El Estado Liberal impulsa leyes anticlericales, el Registro Civil, la secularización de cementerios y la abolición formal de la pena de muerte (1882).",
                  "1886: La Reforma Educativa de Mauro Fernández (Ley General de Educación Común) organiza la escuela pública y la formación docente.",
                  "1940–1943: Se fundan la Universidad de Costa Rica (1940) y la CCSS (1941), y se promulgan las Garantías Sociales y el Código de Trabajo (1943).",
                  "1948: Tras el conflicto armado de marzo-abril y el Pacto de Ochomogo, el 1 de diciembre la Junta Fundadora decreta la abolición del ejército.",
                  "1949: La Asamblea Nacional Constituyente aprueba la Constitución del 7 de noviembre, creando el Tribunal Supremo de Elecciones (TSE) y las instituciones autónomas."
                ],
                "en": [
                  "1821: On October 29 the Independence Act is signed in Cartago, followed by the Pact of Concord on December 1.",
                  "1823: After the Battle of Ochomogo, the republican option prevails over annexation to Mexico and San José becomes the capital.",
                  "1824: On July 25, the Party of Nicoya freely votes to join Costa Rica (\"Of the Homeland by our own will\").",
                  "1856–1857: Under President Juan Rafael Mora Porras, Costa Rica wages the National Campaign to defend sovereignty against filibusters.",
                  "1869: The Constitution enshrines primary education as free, compulsory, and state-funded.",
                  "1882–1889: The Liberal State enacts civil registry laws, secularizes cemeteries, and formally abolishes the death penalty (1882).",
                  "1886: Mauro Fernández's Education Reform (General Law of Common Education) structures public schooling and teacher training.",
                  "1940–1943: The University of Costa Rica (1940) and CCSS (1941) are founded, followed by Social Guarantees and the Labor Code (1943).",
                  "1948: After the armed conflict of March–April, the Founding Junta decrees the abolition of the army on December 1.",
                  "1949: The Constituent Assembly adopts the November 7 Constitution, creating the Supreme Electoral Tribunal (TSE) and autonomous institutions."
                ]
              },
              "concepts10": [
                {
                  "termEs": "Pacto de Concordia (1821)",
                  "termEn": "Pact of Concord (1821)",
                  "defEs": "Primera norma constitucional costarricense que estableció un gobierno civil colegiado y rotativo.",
                  "defEn": "Costa Rica's first constitutional charter establishing a collegiate and rotating civilian government."
                },
                {
                  "termEs": "Anexión del Partido de Nicoya (1824)",
                  "termEn": "Annexation of Nicoya (1824)",
                  "defEs": "Decisión libre y pacífica de los cabildos de Nicoya y Santa Cruz de integrarse a Costa Rica.",
                  "defEn": "Voluntary and peaceful decision by the councils of Nicoya and Santa Cruz to join Costa Rica."
                },
                {
                  "termEs": "Campaña Nacional (1856–1857)",
                  "termEn": "National Campaign (1856–1857)",
                  "defEs": "Movilización cívico-militar contra las fuerzas filibusteras de William Walker en defensa de la independencia centroamericana.",
                  "defEn": "Civic-military mobilization against William Walker's filibusters in defense of Central American independence."
                },
                {
                  "termEs": "Estado Liberal (1870–1914)",
                  "termEn": "Liberal State (1870–1914)",
                  "defEs": "Modelo que impulsó la economía cafetalero-bananera, la secularización institucional y la instrucción pública.",
                  "defEn": "State model promoting export agriculture, institutional secularization, and public education."
                },
                {
                  "termEs": "Reforma Educativa de 1886",
                  "termEn": "1886 Education Reform",
                  "defEs": "Reorganización liderada por Mauro Fernández que priorizó la educación primaria laica, gratuita y obligatoria.",
                  "defEn": "Reorganization led by Mauro Fernández prioritizing secular, free, and compulsory primary schooling."
                },
                {
                  "termEs": "Garantías Sociales (1943)",
                  "termEn": "Social Guarantees (1943)",
                  "defEs": "Capítulo constitucional que reconoció el derecho al salario mínimo, la jornada de 8 horas, el seguro social y la sindicalización.",
                  "defEn": "Constitutional chapter recognizing minimum wage, the 8-hour workday, social insurance, and labor organization."
                },
                {
                  "termEs": "Caja Costarricense de Seguro Social (1941)",
                  "termEn": "Costa Rican Social Security Fund (1941)",
                  "defEs": "Institución solidaria tripartita (Estado, patronos y trabajadores) creada para proteger la salud y las pensiones.",
                  "defEn": "Tripartite solidarity institution (State, employers, workers) created to safeguard health care and pensions."
                },
                {
                  "termEs": "Código de Trabajo (1943)",
                  "termEn": "Labor Code (1943)",
                  "defEs": "Cuerpo legal que reguló contratos, descansos, riesgos laborales y tribunales de trabajo.",
                  "defEn": "Legal code regulating labor contracts, rest periods, occupational hazards, and labor courts."
                },
                {
                  "termEs": "Abolición del Ejército (1948)",
                  "termEn": "Abolition of the Army (1948)",
                  "defEs": "Decreto del 1 de diciembre de 1948 ratificado en la Constitución de 1949 que reorientó recursos hacia educación y salud.",
                  "defEn": "Decree of December 1, 1948—ratified in the 1949 Constitution—redirecting public resources to education and health."
                },
                {
                  "termEs": "Tribunal Supremo de Elecciones (1949)",
                  "termEn": "Supreme Electoral Tribunal (1949)",
                  "defEs": "Órgano constitucional autónomo encargado de organizar, dirigir y vigilar los procesos electorales con independencia.",
                  "defEn": "Autonomous constitutional body tasked with organizing, directing, and overseeing elections independently."
                }
              ],
              "synthesis10": {
                "es": [
                  "La historia institucional costarricense muestra acumulación gradual de acuerdos más que rupturas absolutas.",
                  "El Pacto de Concordia (1821) anticipó la preferencia por soluciones jurídicas antes que personalistas.",
                  "La Campaña Nacional (1856–1857) fortaleció el sentido de soberanía y memoria cívica colectiva.",
                  "La Reforma de Mauro Fernández (1886) convirtió la escuela primaria en columna vertebral de la ciudadanía.",
                  "El tránsito del Estado Liberal al Estado Social de Derecho ocurrió en la década de 1940 mediante alianzas inéditas.",
                  "La CCSS, la UCR, las Garantías Sociales y el Código de Trabajo ampliaron la democracia del plano político al social.",
                  "La abolición del ejército en 1948 consolidó la supremacía del poder civil sobre las armas.",
                  "La Constitución de 1949 conservó las Garantías Sociales de 1943 y sumó el voto femenino y el TSE autónomo.",
                  "Comprender la cronología evita caer en anacronismos al analizar exámenes de Convocatoria 01-2027.",
                  "Cada derecho actual —educación, sufragio, seguridad social— es fruto de decisiones cívicas concretas."
                ],
                "en": [
                  "Costa Rican institutional history reflects gradual consensus-building rather than absolute ruptures.",
                  "The Pact of Concord (1821) established an early preference for legal agreements over personalist rule.",
                  "The National Campaign (1856–1857) strengthened national sovereignty and shared civic memory.",
                  "Mauro Fernández's 1886 Reform made primary schooling the backbone of democratic citizenship.",
                  "The shift from Liberal State to Social State of Law occurred in the 1940s through broad social alliances.",
                  "The CCSS, UCR, Social Guarantees, and Labor Code expanded democracy from political to social rights.",
                  "Abolishing the army in 1948 cemented civilian supremacy over armed force.",
                  "The 1949 Constitution preserved the 1943 Social Guarantees while adding women's suffrage and an autonomous TSE.",
                  "Mastering chronology prevents anachronisms on Convocatoria 01-2027 style exams.",
                  "Modern rights—education, suffrage, social security—are the outcome of concrete civic choices."
                ]
              }
            }$JSON$::jsonb
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Lesson 4 (Stage 4: Dos Ejemplos Resueltos paso a paso)
    SELECT id INTO v_c3_l4_id FROM lessons WHERE module_id = v_c3_m1_id AND sort_order = 3 LIMIT 1;
    IF v_c3_l4_id IS NULL THEN
        v_c3_l4_id := '22000000-0000-4000-8000-000000000014';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            content_locale, duration_sec, sort_order, is_published,
            nous_stage, worked_examples_json
        ) VALUES (
            v_c3_l4_id,
            v_c3_m1_id,
            'article',
            'Etapa 4: Dos Ejemplos Resueltos paso a paso',
            'Stage 4: Two Step-by-Step Worked Examples',
            E'## Cómo leer un ítem de selección única sin caer en trampas cognitivas\n\nAntes de pasar al simulador de práctica, analizamos **dos ítems modelo** resueltos paso a paso. Observa cómo se identifica el período histórico, la relación causa-efecto y los cuatro tipos de distractores frecuentes:\n\n- **Anacronismo**: ubica un hecho en una época equivocada.\n- **Absoluto**: usa palabras extremas (*siempre*, *nunca*, *todos*, *únicamente*).\n- **Causa invertida**: confunde causa con efecto.\n- **Fuera de contexto**: menciona un dato cierto de otro proceso ajeno al enunciado.',
            E'## How to Analyze Multiple-Choice Items Without Falling for Cognitive Traps\n\nBefore entering the practice simulator, we examine **two model items** solved step by step. Notice how we verify the historical period, cause-and-effect direction, and the four common distractor traps:\n\n- **Anachronism**: places a fact in the wrong era.\n- **Absolute claim**: relies on extreme qualifiers (*always*, *never*, *all*, *only*).\n- **Inverted causality**: swaps cause and consequence.\n- **Out of context**: inserts a true fact from an unrelated process.',
            E'### Regla práctica\n- Lee primero el período temporal del encabezado.\n- Descarta distractores antes de confirmar la opción correcta.',
            E'### Practical Rule\n- Identify the time period in the stem first.\n- Rule out distractors systematically before confirming the answer.',
            'es',
            360,
            3,
            true,
            4,
            $JSON$[
              {
                "id": "worked-ex-1",
                "titleEs": "Ejemplo resuelto 1: Reforma Educativa de 1886 y Estado Liberal",
                "titleEn": "Worked Example 1: The 1886 Education Reform & Liberal State",
                "contextEs": "En la década de 1880, el Estado Liberal costarricense reorganizó el sistema educativo bajo el liderazgo de Mauro Fernández.",
                "contextEn": "In the 1880s, Costa Rica's Liberal State reorganized schooling under the leadership of Mauro Fernández.",
                "questionEs": "¿Cuál fue un rasgo central de la Reforma Educativa de 1886 impulsada por el Estado Liberal?",
                "questionEn": "What was a central feature of the 1886 Education Reform promoted by the Liberal State?",
                "steps": [
                  {
                    "titleEs": "Paso 1 · Ubicar la época (1880s)",
                    "titleEn": "Step 1 · Anchor the Era (1880s)",
                    "detailEs": "El enunciado sitúa la reforma en el Estado Liberal del siglo XIX (1886). Cualquier opción que hable de instituciones de 1940 o 1949 incurre en anacronismo.",
                    "detailEn": "The prompt anchors the reform in the 19th-century Liberal State (1886). Any option referencing 1940s institutions commits an anachronism."
                  },
                  {
                    "titleEs": "Paso 2 · Detectar trampas de absoluto y causa invertida",
                    "titleEn": "Step 2 · Spot Absolute & Inverted-Causality Traps",
                    "detailEs": "Descarta afirmaciones como «eliminó por completo toda desigualdad educativa» (absoluto) o «la creación de la UCR en 1940 obligó a aprobar la ley de 1886» (anacronismo + causa invertida).",
                    "detailEn": "Rule out claims like \"completely eliminated all educational inequality\" (absolute) or \"the 1940 founding of UCR forced the 1886 law\" (anachronism + inverted cause)."
                  },
                  {
                    "titleEs": "Paso 3 · Confirmar el núcleo histórico",
                    "titleEn": "Step 3 · Confirm the Historical Core",
                    "detailEs": "La Ley General de Educación Común fortaleció la educación primaria pública, laica, gratuita y obligatoria, creando escuelas normales y colegios como el Liceo de Costa Rica.",
                    "detailEn": "The General Law of Common Education strengthened free, secular, compulsory primary schooling and established normal schools and secondary academies."
                  }
                ],
                "conclusionEs": "Respuesta correcta: Fortaleció la enseñanza primaria gratuita, laica y obligatoria bajo rectoría estatal.",
                "conclusionEn": "Correct answer: It strengthened free, secular, compulsory primary education under state stewardship."
              },
              {
                "id": "worked-ex-2",
                "titleEs": "Ejemplo resuelto 2: Continuidad social en la Constitución de 1949",
                "titleEn": "Worked Example 2: Social Continuity in the 1949 Constitution",
                "contextEs": "Tras los acontecimientos de 1948, la Asamblea Nacional Constituyente debatió el diseño de la Segunda República.",
                "contextEn": "After the events of 1948, the Constituent Assembly debated the design of the Second Republic.",
                "questionEs": "¿Qué decisión definió el vínculo entre la Reforma Social de 1940–1943 y la Constitución Política de 1949?",
                "questionEn": "Which decision defined the relationship between the 1940–1943 Social Reform and the 1949 Constitution?",
                "steps": [
                  {
                    "titleEs": "Paso 1 · Verificar hechos de 1943 vs. 1949",
                    "titleEn": "Step 1 · Check 1943 vs. 1949 Facts",
                    "detailEs": "Las Garantías Sociales y la CCSS no se abolieron en 1949; por el contrario, fueron incorporadas y consolidadas en la nueva Carta Magna.",
                    "detailEn": "Social Guarantees and the CCSS were not repealed in 1949; on the contrary, they were preserved and enshrined in the new Constitution."
                  },
                  {
                    "titleEs": "Paso 2 · Descartar opciones fuera de contexto y absolutos",
                    "titleEn": "Step 2 · Rule Out Out-of-Context & Absolute Distractors",
                    "detailEs": "Si una opción atribuye a 1949 la independencia de 1821 (fuera de contexto / anacronismo) o afirma que «nunca existieron desacuerdos políticos» (absoluto), debe descartarse.",
                    "detailEn": "If an option attributes 1821 Independence to 1949 (out of context / anachronism) or states there were \"never any political disagreements\" (absolute), discard it."
                  },
                  {
                    "titleEs": "Paso 3 · Integrar las nuevas garantías de 1949",
                    "titleEn": "Step 3 · Integrate the New 1949 Guarantees",
                    "detailEs": "Junto con mantener las Garantías Sociales y el Código de Trabajo, la Constitución de 1949 constitucionalizó la abolición del ejército, el voto femenino y la autonomía del TSE.",
                    "detailEn": "Alongside keeping Social Guarantees and the Labor Code, the 1949 Constitution enshrined the abolition of the army, women's suffrage, and the autonomous TSE."
                  }
                ],
                "conclusionEs": "Respuesta correcta: Se mantuvieron las Garantías Sociales de 1943 y se sumaron la abolición del ejército, el sufragio femenino y el TSE autónomo.",
                "conclusionEn": "Correct answer: The 1943 Social Guarantees were preserved and joined by army abolition, women's suffrage, and an autonomous TSE."
              }
            ]$JSON$::jsonb
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Lesson 5 (Stage 5: Práctica de Recuperación + Autopsia de Distractores)
    SELECT id INTO v_c3_l5_id FROM lessons WHERE module_id = v_c3_m1_id AND sort_order = 4 LIMIT 1;
    IF v_c3_l5_id IS NULL THEN
        v_c3_l5_id := '22000000-0000-4000-8000-000000000015';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            content_locale, duration_sec, sort_order, is_published, nous_stage
        ) VALUES (
            v_c3_l5_id,
            v_c3_m1_id,
            'quiz',
            'Etapa 5: Práctica de Recuperación + Autopsia de Distractores',
            'Stage 5: Retrieval Practice + Distractor Autopsy',
            E'## Simulador formativo y evaluación final (umbral oficial 70/100)\n\nEn esta etapa tienes dos evaluaciones complementarias:\n\n1. **Práctica de Recuperación + Autopsia de Distractores (6 ítems, 3 ejes temáticos)**: Al enviar tus respuestas recibirás el desglose por eje temático y la autopsia pedagógica de cada distractor (*anacronismo*, *absoluto*, *causa invertida* o *fuera de contexto*).\n2. **Evaluación Calificada Convocatoria 01-2027 (5 ítems, nota mínima 70/100)**: Evalúa tu dominio sin pistas previas para avanzar hacia el cierre y la certificación del curso.',
            E'## Formative Simulator & Final Assessment (Official 70/100 Threshold)\n\nIn this stage you have two complementary assessments:\n\n1. **Retrieval Practice + Distractor Autopsy (6 items, 3 thematic axes)**: Upon submission you receive an axis-by-axis breakdown and pedagogical distractor autopsy (*anachronism*, *absolute claim*, *inverted causality*, or *out of context*).\n2. **Graded Assessment Call 01-2027 (5 items, passing score 70/100)**: Evaluates your mastery without hints toward course completion and certification.',
            E'### Consejos para el simulador\n- Usa la práctica primero para detectar qué eje temático requiere repaso.\n- En la evaluación calificada dispones de hasta 3 intentos.',
            E'### Simulator Tips\n- Complete the practice simulator first to see which thematic axis needs review.\n- You have up to 3 attempts on the graded assessment.',
            'es',
            600,
            4,
            true,
            5
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Practice Assessment (6 items, 4 options, 3 thematic axes, 4 trap types)
    SELECT id INTO v_c3_prac_id
      FROM assessments
     WHERE course_id = v_c3_id AND assessment_type = 'practice' AND title_es = 'Práctica Nous: Autopsia de Distractores (1821–1949)'
     LIMIT 1;
    IF v_c3_prac_id IS NULL THEN
        v_c3_prac_id := '23000000-0000-4000-8000-000000000010';
        INSERT INTO assessments (
            id, course_id, module_id, lesson_id, assessment_type,
            title_es, title_en, instructions_es, instructions_en,
            passing_score_pct, max_attempts, time_limit_min, weight_pct, is_published
        ) VALUES (
            v_c3_prac_id,
            v_c3_id,
            v_c3_m1_id,
            v_c3_l5_id,
            'practice',
            'Práctica Nous: Autopsia de Distractores (1821–1949)',
            'Nous Practice: Distractor Autopsy (1821–1949)',
            'Responde los 6 ítems de práctica. Al finalizar verás tu puntaje sobre 100, el desglose por eje temático y la explicación de cada trampa cognitiva.',
            'Answer all 6 practice items. Upon submission you will see your score out of 100, thematic axis breakdown, and each distractor trap explanation.',
            70.00, 99, NULL, 0.00, true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Practice Q1 (Axis 1: Independencia y Pacto Civilista, correct = 1)
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_prac_id AND sort_order = 0) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, distractor_autopsy_json, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000011',
            v_c3_prac_id,
            'single_choice',
            '¿Por qué el Pacto de Concordia (1 de diciembre de 1821) es considerado un hito del civilismo costarricense?',
            'Why is the Pact of Concord (December 1, 1821) considered a milestone of Costa Rican civilian governance?',
            $JSON${
              "es": [
                "Porque promulgó el Código de Trabajo y el seguro social universal en 1821.",
                "Porque acordó una Junta Superior Gubernativa colegiada y rotativa mediante pacto entre representantes locales.",
                "Porque obligó siempre y sin excepción a todos los ciudadanos a integrarse a un ejército permanente.",
                "Porque estableció el sistema ferroviario hacia el Caribe como eje de exportación bananera."
              ],
              "en": [
                "Because it enacted the Labor Code and universal social insurance in 1821.",
                "Because it established a collegiate, rotating Governing Junta through consensus among local delegates.",
                "Because it always required all citizens without exception to join a standing army.",
                "Because it built the Caribbean railway as the core of banana exports."
              ]
            }$JSON$::jsonb,
            '1'::jsonb,
            'El Pacto de Concordia organizó el gobierno provisional por consenso civil y rotación entre los principales poblados, evitando un vacío institucional armado.',
            'The Pact of Concord organized provisional government through civilian consensus and rotation among the main towns, preventing an armed institutional vacuum.',
            'Independencia y Pacto Civilista (1821–1857)',
            'Independence & Civil Pact (1821–1857)',
            $JSON${
              "0": {
                "trapType": "anacronismo",
                "reasonEs": "El Código de Trabajo y la seguridad social pertenecen a 1941–1943, más de un siglo después de 1821.",
                "reasonEn": "The Labor Code and social security belong to 1941–1943, over a century after 1821."
              },
              "2": {
                "trapType": "absoluto",
                "reasonEs": "Usa términos absolutos («siempre y sin excepción», «todos») y contradice el carácter civil del Pacto.",
                "reasonEn": "Uses absolute wording (\"always without exception\", \"all\") and contradicts the Pact's civilian nature."
              },
              "3": {
                "trapType": "fuera_de_contexto",
                "reasonEs": "El ferrocarril al Atlántico y el auge bananero corresponden a finales del siglo XIX, ajenos al pacto constitucional de 1821.",
                "reasonEn": "The Atlantic railway and banana boom belong to the late 19th century, outside the 1821 constitutional pact."
              }
            }$JSON$::jsonb,
            1.00,
            0
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Practice Q2 (Axis 1: Independencia y Pacto Civilista, correct = 2)
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_prac_id AND sort_order = 1) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, distractor_autopsy_json, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000012',
            v_c3_prac_id,
            'single_choice',
            'En la Campaña Nacional (1856–1857), ¿qué relación histórica explica la movilización impulsada por Juan Rafael Mora Porras?',
            'In the National Campaign (1856–1857), which historical relationship explains the mobilization led by Juan Rafael Mora Porras?',
            $JSON${
              "es": [
                "La abolición definitiva del ejército en 1948 provocó la invasión filibustera de 1856.",
                "La derrota de William Walker fue la causa previa de que el Partido de Nicoya se anexara en 1824.",
                "La amenaza filibustera sobre la ruta interoceánica y la soberanía motivó la defensa conjunta en Santa Rosa, Rivas y el río San Juan.",
                "El conflicto respondió únicamente al deseo de imponer una monarquía europea en América Central."
              ],
              "en": [
                "The 1948 abolition of the army triggered the 1856 filibuster invasion.",
                "The defeat of William Walker caused the Party of Nicoya to annex in 1824.",
                "The filibuster threat to the interoceanic route and sovereignty motivated joint defense at Santa Rosa, Rivas, and the San Juan River.",
                "The conflict stemmed solely from a desire to impose a European monarchy in Central America."
              ]
            }$JSON$::jsonb,
            '2'::jsonb,
            'La presencia de los filibusteros de William Walker en Nicaragua puso en riesgo la soberanía centroamericana, generando la respuesta defensiva de 1856–1857.',
            'William Walker''s filibusters in Nicaragua threatened Central American sovereignty, prompting the defensive response of 1856–1857.',
            'Independencia y Pacto Civilista (1821–1857)',
            'Independence & Civil Pact (1821–1857)',
            $JSON${
              "0": {
                "trapType": "anacronismo",
                "reasonEs": "Sitúa la abolición del ejército de 1948 antes de un conflicto ocurrido en 1856.",
                "reasonEn": "Places the 1948 army abolition before a conflict that took place in 1856."
              },
              "1": {
                "trapType": "causa_invertida",
                "reasonEs": "Invierte la línea causal y temporal: Nicoya se anexó en 1824, treinta y dos años antes de 1856.",
                "reasonEn": "Reverses causality and chronology: Nicoya joined in 1824, thirty-two years before 1856."
              },
              "3": {
                "trapType": "absoluto",
                "reasonEs": "Afirma un móvil único («únicamente») que distorsiona las razones soberanas del conflicto.",
                "reasonEn": "Asserts a single absolute motive (\"solely\") that distorts the sovereign causes of the war."
              }
            }$JSON$::jsonb,
            1.00,
            1
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Practice Q3 (Axis 2: Estado Liberal y Educación Pública, correct = 0)
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_prac_id AND sort_order = 2) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, distractor_autopsy_json, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000013',
            v_c3_prac_id,
            'single_choice',
            '¿Cuál fue el aporte medular de la Reforma Educativa de 1886 liderada por Mauro Fernández?',
            'What was the core contribution of the 1886 Education Reform led by Mauro Fernández?',
            $JSON${
              "es": [
                "Organizar la instrucción primaria pública, laica, gratuita y obligatoria bajo dirección del Estado.",
                "Cerrar todas las escuelas rurales para concentrar la educación exclusivamente en seminarios religiosos.",
                "Establecer que las municipalidades se financiaran mediante el Tribunal Supremo de Elecciones.",
                "Responder a la creación de la Universidad de Costa Rica en 1940 cerrando la educación secundaria."
              ],
              "en": [
                "Organizing public, secular, free, and compulsory primary schooling under state direction.",
                "Closing all rural schools to restrict education exclusively to religious seminaries.",
                "Funding municipalities through the Supreme Electoral Tribunal.",
                "Responding to the 1940 founding of the University of Costa Rica by closing secondary schools."
              ]
            }$JSON$::jsonb,
            '0'::jsonb,
            'La Ley General de Educación Común de 1886 consolidó un sistema nacional de enseñanza primaria secularizada, gratuita y obligatoria.',
            'The 1886 General Law of Common Education consolidated a national system of secular, free, and compulsory primary schooling.',
            'Estado Liberal y Educación Pública (1870–1914)',
            'Liberal State & Public Education (1870–1914)',
            $JSON${
              "1": {
                "trapType": "absoluto",
                "reasonEs": "Utiliza extremos («todas», «exclusivamente») opuestos al espíritu laico y expansivo de la reforma de 1886.",
                "reasonEn": "Uses extremes (\"all\", \"exclusively\") contrary to the secular and expansive spirit of the 1886 reform."
              },
              "2": {
                "trapType": "fuera_de_contexto",
                "reasonEs": "El TSE fue creado en 1949 para materia electoral, sin relación con el financiamiento escolar municipal de 1886.",
                "reasonEn": "The TSE was created in 1949 for electoral governance, unrelated to 1886 municipal school funding."
              },
              "3": {
                "trapType": "anacronismo",
                "reasonEs": "La UCR se fundó en 1940, por lo que no pudo motivar la reforma de 1886.",
                "reasonEn": "The UCR was founded in 1940, so it could not have motivated the 1886 reform."
              }
            }$JSON$::jsonb,
            1.00,
            2
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Practice Q4 (Axis 2: Estado Liberal y Educación Pública, correct = 3)
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_prac_id AND sort_order = 3) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, distractor_autopsy_json, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000014',
            v_c3_prac_id,
            'single_choice',
            '¿Qué efecto institucional tuvieron las leyes liberales de la década de 1880 en Costa Rica?',
            'What institutional effect did the liberal laws of the 1880s have in Costa Rica?',
            $JSON${
              "es": [
                "El Registro Civil surgió como consecuencia de la guerra civil de 1948.",
                "Eliminaron por completo y para siempre cualquier participación ciudadana en la política nacional.",
                "Reglamentaron la jornada laboral de ocho horas y la creación de la CCSS.",
                "Fortalecieron la secularización del Estado mediante el Registro Civil, el matrimonio civil y la educación laica."
              ],
              "en": [
                "The Civil Registry emerged as a consequence of the 1948 civil war.",
                "They permanently eliminated all citizen participation in national politics.",
                "They regulated the eight-hour workday and created the CCSS.",
                "They strengthened state secularization through the Civil Registry, civil marriage, and secular education."
              ]
            }$JSON$::jsonb,
            '3'::jsonb,
            'Las leyes liberales de 1884–1888 delimitaron funciones civiles del Estado (Registro Civil, cementerios y enseñanza pública) respecto de la esfera eclesiástica.',
            'The liberal laws of 1884–1888 defined civil state functions (Civil Registry, cemeteries, public schooling) distinct from ecclesiastical authority.',
            'Estado Liberal y Educación Pública (1870–1914)',
            'Liberal State & Public Education (1870–1914)',
            $JSON${
              "0": {
                "trapType": "causa_invertida",
                "reasonEs": "Confunde el orden histórico y atribuye una institución de 1888 a un conflicto ocurrido 60 años después.",
                "reasonEn": "Reverses chronology by attributing an 1888 institution to a conflict 60 years later."
              },
              "1": {
                "trapType": "absoluto",
                "reasonEs": "Exagera con absolutos («por completo y para siempre», «cualquier») que contradicen la historia electoral del país.",
                "reasonEn": "Exaggerates with absolutes (\"permanently\", \"all\") that contradict Costa Rica's electoral history."
              },
              "2": {
                "trapType": "anacronismo",
                "reasonEs": "La jornada de 8 horas y la CCSS corresponden a la Reforma Social de 1941–1943.",
                "reasonEn": "The 8-hour workday and the CCSS belong to the 1941–1943 Social Reform."
              }
            }$JSON$::jsonb,
            1.00,
            3
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Practice Q5 (Axis 3: Garantías Sociales y Constitución de 1949, correct = 1)
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_prac_id AND sort_order = 4) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, distractor_autopsy_json, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000015',
            v_c3_prac_id,
            'single_choice',
            '¿Cómo se financió y concibió la Caja Costarricense de Seguro Social (CCSS) creada en 1941?',
            'How was the Costa Rican Social Security Fund (CCSS), created in 1941, conceived and funded?',
            $JSON${
              "es": [
                "Como resultado directo de la Reforma Educativa de Mauro Fernández en 1886.",
                "Como un sistema solidario con contribución tripartita del Estado, las personas empleadoras y las personas trabajadoras.",
                "Como una entidad bancaria privada destinada exclusivamente al comercio cafetalero del siglo XIX.",
                "Como un organismo que sustituyó por completo al Ministerio de Educación Pública."
              ],
              "en": [
                "As a direct result of Mauro Fernández's 1886 Education Reform.",
                "As a solidarity system with tripartite contributions from the State, employers, and workers.",
                "As a private commercial bank devoted exclusively to 19th-century coffee trade.",
                "As an agency that completely replaced the Ministry of Public Education."
              ]
            }$JSON$::jsonb,
            '1'::jsonb,
            'La CCSS (1941) consolidó un modelo de solidaridad tripartita orientado a proteger la salud, la maternidad, la invalidez y la vejez.',
            'The CCSS (1941) established a tripartite solidarity model protecting health, maternity, disability, and retirement.',
            'Garantías Sociales y Constitución de 1949 (1940–1949)',
            'Social Guarantees & 1949 Constitution (1940–1949)',
            $JSON${
              "0": {
                "trapType": "causa_invertida",
                "reasonEs": "Conecta erróneamente como causa directa una reforma escolar de 1886 con la seguridad social de 1941.",
                "reasonEn": "Incorrectly links an 1886 school reform as the direct cause of 1941 social security."
              },
              "2": {
                "trapType": "fuera_de_contexto",
                "reasonEs": "Describe actividades bancarias cafetaleras del siglo XIX ajenas a la seguridad social.",
                "reasonEn": "Describes 19th-century coffee banking unrelated to social security."
              },
              "3": {
                "trapType": "absoluto",
                "reasonEs": "Emplea «por completo» para afirmar una sustitución institucional inexistente.",
                "reasonEn": "Uses \"completely\" to assert a nonexistent institutional replacement."
              }
            }$JSON$::jsonb,
            1.00,
            4
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Practice Q6 (Axis 3: Garantías Sociales y Constitución de 1949, correct = 2)
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_prac_id AND sort_order = 5) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, distractor_autopsy_json, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000016',
            v_c3_prac_id,
            'single_choice',
            '¿Qué transformaciones fundamentales consagró la Constitución Política del 7 de noviembre de 1949?',
            'Which fundamental transformations were enshrined in the Political Constitution of November 7, 1949?',
            $JSON${
              "es": [
                "La abolición del ejército como causa previa que originó la guerra civil de 1948.",
                "La eliminación inmediata de las Garantías Sociales y del Código de Trabajo aprobados en 1943.",
                "La proscripción del ejército como institución permanente, el voto femenino, el TSE autónomo y la vigencia de las Garantías Sociales.",
                "La anexión del Partido de Nicoya a la República Federal de Centroamérica."
              ],
              "en": [
                "The abolition of the army as the prior cause that triggered the 1948 civil war.",
                "The immediate repeal of the 1943 Social Guarantees and Labor Code.",
                "Proscription of the army as a permanent institution, women's suffrage, an autonomous TSE, and continuity of Social Guarantees.",
                "The annexation of the Party of Nicoya to the Federal Republic of Central America."
              ]
            }$JSON$::jsonb,
            '2'::jsonb,
            'La Constitución de 1949 articuló la abolición del ejército, el sufragio femenino, la autonomía electoral del TSE y la continuidad del Estado Social.',
            'The 1949 Constitution combined army abolition, women''s suffrage, electoral autonomy under the TSE, and continuity of the Social State.',
            'Garantías Sociales y Constitución de 1949 (1940–1949)',
            'Social Guarantees & 1949 Constitution (1940–1949)',
            $JSON${
              "0": {
                "trapType": "causa_invertida",
                "reasonEs": "Invierte causa y efecto: la abolición del ejército ocurrió en diciembre de 1948 tras el conflicto, no antes como su causa.",
                "reasonEn": "Reverses cause and effect: army abolition happened in December 1948 after the conflict, not before as its cause."
              },
              "1": {
                "trapType": "fuera_de_contexto",
                "reasonEs": "Contradice el consenso constituyente de 1949, que mantuvo y consolidó las Garantías Sociales.",
                "reasonEn": "Contradicts the 1949 constituent consensus, which preserved and consolidated Social Guarantees."
              },
              "3": {
                "trapType": "anacronismo",
                "reasonEs": "La anexión de Nicoya ocurrió en 1824 y la República Federal se disolvió en la década de 1830.",
                "reasonEn": "Nicoya's annexation took place in 1824 and the Central American Federation dissolved in the 1830s."
              }
            }$JSON$::jsonb,
            1.00,
            5
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Graded Assessment (5 items, 4 options, 70/100 threshold)
    SELECT id INTO v_c3_grad_id
      FROM assessments
     WHERE course_id = v_c3_id AND assessment_type = 'graded' AND title_es = 'Evaluación Final: Historia y Valores (Convocatoria 01-2027)'
     LIMIT 1;
    IF v_c3_grad_id IS NULL THEN
        v_c3_grad_id := '23000000-0000-4000-8000-000000000011';
        INSERT INTO assessments (
            id, course_id, module_id, lesson_id, assessment_type,
            title_es, title_en, instructions_es, instructions_en,
            passing_score_pct, max_attempts, time_limit_min, weight_pct, is_published
        ) VALUES (
            v_c3_grad_id,
            v_c3_id,
            v_c3_m1_id,
            v_c3_l5_id,
            'graded',
            'Evaluación Final: Historia y Valores (Convocatoria 01-2027)',
            'Final Assessment: History and Values (Call 01-2027)',
            'Responde los 5 ítems para acreditar la unidad (nota mínima 70/100). Al finalizar obtendrás tu puntaje oficial y el desglose por eje temático.',
            'Answer all 5 items to pass the unit (minimum score 70/100). Upon submission you will receive your official score and thematic axis breakdown.',
            70.00, 3, 25, 100.00, true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Graded Q1
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_grad_id AND sort_order = 0) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000017',
            v_c3_grad_id,
            'single_choice',
            '¿Qué principio refleja la frase «De la Patria por nuestra voluntad» asociada al 25 de julio de 1824?',
            'Which principle is reflected in the motto "Of the Homeland by our own will" associated with July 25, 1824?',
            $JSON${
              "es": [
                "La incorporación voluntaria y mediante cabildo abierto del Partido de Nicoya a Costa Rica.",
                "La promulgación del Código de Trabajo en Guanacaste durante 1824.",
                "La conquista militar del valle central por tropas extranjeras.",
                "La fundación del Tribunal Supremo de Elecciones en Liberia."
              ],
              "en": [
                "The voluntary incorporation by open town council of the Party of Nicoya into Costa Rica.",
                "The enactment of the Labor Code in Guanacaste during 1824.",
                "The military conquest of the Central Valley by foreign troops.",
                "The founding of the Supreme Electoral Tribunal in Liberia."
              ]
            }$JSON$::jsonb,
            '0'::jsonb,
            'El 25 de julio de 1824 el Partido de Nicoya decidió libremente unirse a Costa Rica.',
            'On July 25, 1824, the Party of Nicoya freely chose to join Costa Rica.',
            'Independencia y Pacto Civilista (1821–1857)',
            'Independence & Civil Pact (1821–1857)',
            1.00,
            0
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Graded Q2
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_grad_id AND sort_order = 1) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000018',
            v_c3_grad_id,
            'single_choice',
            '¿Qué presidente lideró la defensa de la soberanía nacional durante la Campaña Nacional de 1856–1857?',
            'Which president led the defense of national sovereignty during the 1856–1857 National Campaign?',
            $JSON${
              "es": [
                "Mauro Fernández Acuña",
                "Juan Rafael Mora Porras",
                "Rafael Ángel Calderón Guardia",
                "José María Castro Madriz"
              ],
              "en": [
                "Mauro Fernández Acuña",
                "Juan Rafael Mora Porras",
                "Rafael Ángel Calderón Guardia",
                "José María Castro Madriz"
              ]
            }$JSON$::jsonb,
            '1'::jsonb,
            'Juan Rafael Mora Porras dirigió la respuesta costarricense frente a las fuerzas filibusteras en 1856–1857.',
            'Juan Rafael Mora Porras led Costa Rica''s response against filibuster forces in 1856–1857.',
            'Independencia y Pacto Civilista (1821–1857)',
            'Independence & Civil Pact (1821–1857)',
            1.00,
            1
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Graded Q3
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_grad_id AND sort_order = 2) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000019',
            v_c3_grad_id,
            'single_choice',
            '¿Cuál norma educativa de 1886 articuló la Reforma Educativa del Estado Liberal costarricense?',
            'Which 1886 education statute structured the Education Reform of Costa Rica''s Liberal State?',
            $JSON${
              "es": [
                "La Ley General de Educación Común",
                "El Pacto Social Fundamental Interino",
                "El Código de Trabajo",
                "La Ley de Garantías Electorales"
              ],
              "en": [
                "The General Law of Common Education",
                "The Interim Fundamental Social Pact",
                "The Labor Code",
                "The Electoral Guarantees Law"
              ]
            }$JSON$::jsonb,
            '0'::jsonb,
            'La Ley General de Educación Común de 1886 estructuró la enseñanza primaria pública, laica, gratuita y obligatoria.',
            'The 1886 General Law of Common Education structured public, secular, free, and compulsory primary schooling.',
            'Estado Liberal y Educación Pública (1870–1914)',
            'Liberal State & Public Education (1870–1914)',
            1.00,
            2
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Graded Q4
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_grad_id AND sort_order = 3) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000020',
            v_c3_grad_id,
            'single_choice',
            '¿Qué conjunto de instituciones y leyes caracteriza la Reforma Social costarricense de 1940–1943?',
            'Which set of institutions and laws characterizes Costa Rica''s 1940–1943 Social Reform?',
            $JSON${
              "es": [
                "El Pacto de Concordia, la anexión de Nicoya y la abolición de la pena de muerte.",
                "La Universidad de Costa Rica, la CCSS, las Garantías Sociales y el Código de Trabajo.",
                "La Campaña Nacional, el ferrocarril al Atlántico y la Ley de Educación Común.",
                "La creación exclusiva de un ejército profesional permanente."
              ],
              "en": [
                "The Pact of Concord, Nicoya annexation, and abolition of the death penalty.",
                "The University of Costa Rica, the CCSS, Social Guarantees, and the Labor Code.",
                "The National Campaign, the Atlantic railway, and the Common Education Law.",
                "The sole creation of a permanent professional army."
              ]
            }$JSON$::jsonb,
            '1'::jsonb,
            'Entre 1940 y 1943 se consolidaron la UCR, la CCSS, el capítulo constitucional de Garantías Sociales y el Código de Trabajo.',
            'Between 1940 and 1943, the UCR, CCSS, constitutional Social Guarantees, and Labor Code were established.',
            'Garantías Sociales y Constitución de 1949 (1940–1949)',
            'Social Guarantees & 1949 Constitution (1940–1949)',
            1.00,
            3
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Graded Q5
    IF NOT EXISTS (SELECT 1 FROM assessment_questions WHERE assessment_id = v_c3_grad_id AND sort_order = 4) THEN
        INSERT INTO assessment_questions (
            id, assessment_id, question_type, prompt_es, prompt_en,
            options_json, correct_answer_json, explanation_es, explanation_en,
            thematic_axis_es, thematic_axis_en, points, sort_order
        ) VALUES (
            '24000000-0000-4000-8000-000000000021',
            v_c3_grad_id,
            'single_choice',
            '¿Por qué la abolición del ejército (1948–1949) se asocia al fortalecimiento de la inversión social en Costa Rica?',
            'Why is the abolition of the army (1948–1949) associated with stronger social investment in Costa Rica?',
            $JSON${
              "es": [
                "Porque prohibió toda forma de educación pública estatal.",
                "Porque obligó a disolver la CCSS y los tribunales laborales.",
                "Porque permitió canalizar recursos fiscales hacia educación, salud y obra pública bajo supremacía civil.",
                "Porque trasladó la organización electoral al poder militar."
              ],
              "en": [
                "Because it prohibited all forms of state public education.",
                "Because it required dissolving the CCSS and labor courts.",
                "Because it enabled fiscal resources to be channeled toward education, health, and public infrastructure under civilian rule.",
                "Because it transferred electoral administration to military command."
              ]
            }$JSON$::jsonb,
            '2'::jsonb,
            'La proscripción del ejército consolidó la vida civil y facilitó destinar presupuesto sostenido a educación y salud.',
            'Proscribing the army consolidated civilian rule and enabled sustained budgets for education and public health.',
            'Garantías Sociales y Constitución de 1949 (1940–1949)',
            'Social Guarantees & 1949 Constitution (1940–1949)',
            1.00,
            4
        ) ON CONFLICT (id) DO NOTHING;
    END IF;

    -- Lesson 6 (Stage 6: Praxis y Cierre — Servimos educando)
    SELECT id INTO v_c3_l6_id FROM lessons WHERE module_id = v_c3_m1_id AND sort_order = 5 LIMIT 1;
    IF v_c3_l6_id IS NULL THEN
        v_c3_l6_id := '22000000-0000-4000-8000-000000000016';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            content_locale, duration_sec, sort_order, is_published,
            nous_stage, praxis_workshop_json
        ) VALUES (
            v_c3_l6_id,
            v_c3_m1_id,
            'article',
            'Etapa 6: Praxis y Cierre — Servimos educando',
            'Stage 6: Praxis & Closing — We Serve by Educating',
            E'## Cierre reflexivo: *Servimos educando*\n\nEl conocimiento histórico cobra sentido cuando se traduce en palabra clara, argumento respetuoso y compromiso ciudadano. En esta última etapa integrarás lo aprendido mediante:\n\n1. **Reflexión personal breve** sobre el valor cívico del pacto y la educación.\n2. **Composición escrita de al menos 200 palabras** vinculada con el **Taller de Español**.\n3. **Lista de verificación de lectura oral** para ejercitar pausa, entonación y claridad ante audiencia.',
            E'## Reflective Closing: *We Serve by Educating*\n\nHistorical knowledge comes alive when translated into clear expression, respectful argument, and civic commitment. In this final stage you will integrate what you learned through:\n\n1. **A brief personal reflection** on the civic value of consensus and education.\n2. **A written composition of at least 200 words** linked to the **Spanish Workshop**.\n3. **An oral reading checklist** to practice pacing, diction, and clarity.',
            E'### Criterios de calidad escrita\n- Estructura tu texto con introducción, desarrollo con al menos dos hitos históricos (1821–1949) y conclusión cívica.\n- Supera las 200 palabras antes de enviar.',
            E'### Writing Quality Criteria\n- Structure your essay with an introduction, body citing at least two historical milestones (1821–1949), and a civic conclusion.\n- Exceed 200 words before submitting.',
            'es',
            480,
            5,
            true,
            6,
            $JSON${
              "mottoEs": "Servimos educando",
              "mottoEn": "We serve by educating",
              "reflectionPromptEs": "¿Qué enseñanza del proceso histórico 1821–1949 consideras más urgente para fortalecer hoy la convivencia cívica en tu comunidad?",
              "reflectionPromptEn": "Which lesson from the 1821–1949 historical process do you consider most urgent today to strengthen civic life in your community?",
              "espanolPromptEs": "Redacta una composición argumentativa de al menos 200 palabras explicando cómo la educación pública (1886), las Garantías Sociales (1943) y la abolición del ejército (1948–1949) sostienen la democracia costarricense actual.",
              "espanolPromptEn": "Write an argumentative essay of at least 200 words explaining how public education (1886), Social Guarantees (1943), and army abolition (1948–1949) sustain Costa Rican democracy today.",
              "minWords": 200,
              "oralChecklistEs": [
                "Lee tu texto completo en voz alta manteniendo una postura serena y respiración pausada.",
                "Respeta los signos de puntuación (comas y puntos) con pausas claras de 1 a 2 segundos.",
                "Pronuncia con claridad los nombres propios, fechas e instituciones históricas.",
                "Registra mentalmente o en notas qué párrafo sonó más convincente y cuál requiere mayor precisión."
              ],
              "oralChecklistEn": [
                "Read your full essay aloud maintaining a calm posture and steady breathing.",
                "Honor punctuation marks (commas and periods) with clear 1-to-2-second pauses.",
                "Articulate historical names, dates, and institutions clearly.",
                "Note which paragraph sounded strongest and which one could be sharper."
              ],
              "targetCourseSlug": "taller-espanol-mep"
            }$JSON$::jsonb
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- ========================================================================
    -- 2. CURSO 4: Taller de Español — Composición y Lectura Oral
    -- ========================================================================
    INSERT INTO courses (
        id, slug, title_es, title_en, description_es, description_en,
        content_locale, status, passing_grade_pct, created_by, enabled_by, enabled_at
    ) VALUES (
        '20000000-0000-4000-8000-000000000011',
        'taller-espanol-mep',
        'Taller de Español: Composición y Lectura Oral',
        'Spanish Workshop: Composition & Oral Reading',
        'Taller práctico de redacción argumentativa (>= 200 palabras) y lectura oral expresiva diseñado para acompañar la preparación en Convocatoria 01-2027 (MEP-DGEC).',
        'Practical workshop on argumentative composition (>= 200 words) and expressive oral reading designed to complement Call 01-2027 (MEP-DGEC) preparation.',
        'es',
        'published',
        70.00,
        v_admin_id,
        v_admin_id,
        now()
    )
    ON CONFLICT (slug) DO NOTHING;

    SELECT id INTO v_c4_id
      FROM courses
     WHERE slug = 'taller-espanol-mep'
     LIMIT 1;

    IF v_teacher_id IS NOT NULL THEN
        INSERT INTO course_teachers (course_id, teacher_id, is_primary, assigned_by)
        SELECT v_c4_id,
               v_teacher_id,
               NOT EXISTS (SELECT 1 FROM course_teachers WHERE course_id = v_c4_id AND is_primary = true),
               v_admin_id
        ON CONFLICT (course_id, teacher_id) DO NOTHING;
    END IF;

    IF v_student_id IS NOT NULL THEN
        INSERT INTO enrollments (student_id, course_id, status)
        VALUES (v_student_id, v_c4_id, 'active')
        ON CONFLICT (student_id, course_id) DO NOTHING;
    END IF;

    -- C4 Module 1
    SELECT id INTO v_c4_m1_id
      FROM modules
     WHERE course_id = v_c4_id AND sort_order = 0
     LIMIT 1;

    IF v_c4_m1_id IS NULL THEN
        v_c4_m1_id := '21000000-0000-4000-8000-000000000011';
        INSERT INTO modules (
            id, course_id, title_es, title_en, sort_order, is_published, nous_enabled
        ) VALUES (
            v_c4_m1_id,
            v_c4_id,
            'Módulo 1: Expresión Escrita (>= 200 palabras) y Lectura Oral',
            'Module 1: Written Expression (>= 200 words) & Oral Reading',
            0,
            true,
            false
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C4 Lesson 1: Composición argumentativa (>= 200 words)
    SELECT id INTO v_c4_l1_id FROM lessons WHERE module_id = v_c4_m1_id AND sort_order = 0 LIMIT 1;
    IF v_c4_l1_id IS NULL THEN
        v_c4_l1_id := '22000000-0000-4000-8000-000000000017';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            content_locale, duration_sec, sort_order, is_published, praxis_workshop_json
        ) VALUES (
            v_c4_l1_id,
            v_c4_m1_id,
            'article',
            'Composición argumentativa: El valor cívico de la educación',
            'Argumentative Composition: The Civic Value of Education',
            E'## Arquitectura del texto argumentativo (mínimo 200 palabras)\n\nUna composición sólida para el nivel de Bachillerato por Madurez / Convocatoria MEP se organiza en tres bloques claros:\n\n1. **Introducción (40–60 palabras)**: presenta el tema y tu tesis central con claridad.\n2. **Desarrollo (120–160 palabras)**: expone dos argumentos respaldados con ejemplos históricos o sociales concretos.\n3. **Conclusión (40–50 palabras)**: sintetiza tu postura sin repetir literalmente la introducción.\n\nUtiliza el editor del taller debajo para redactar y verificar tu conteo de palabras.',
            E'## Structure of an Argumentative Essay (Minimum 200 Words)\n\nA well-structured composition is organized in three clear parts:\n\n1. **Introduction (40–60 words)**: introduce the topic and state your thesis clearly.\n2. **Body (120–160 words)**: present two arguments supported by concrete historical or civic examples.\n3. **Conclusion (40–50 words)**: synthesize your stance without repeating the introduction verbatim.\n\nUse the workshop editor below to draft and verify your live word count.',
            E'### Conectores recomendados\n- *En primer lugar*, *por otra parte*, *en consecuencia*, *en síntesis*.',
            E'### Recommended Transitions\n- *First*, *furthermore*, *consequently*, *in summary*.',
            'es',
            480,
            0,
            true,
            $JSON${
              "mottoEs": "Servimos educando",
              "mottoEn": "We serve by educating",
              "reflectionPromptEs": "¿Cuál es la tesis central que deseas defender en tu ensayo sobre educación y ciudadanía?",
              "reflectionPromptEn": "What is the central thesis you wish to defend in your essay on education and citizenship?",
              "espanolPromptEs": "Escribe una composición de al menos 200 palabras sobre el papel de la educación pública y el diálogo civil en la convivencia democrática costarricense.",
              "espanolPromptEn": "Write a composition of at least 200 words on the role of public education and civil dialogue in Costa Rican democratic life.",
              "minWords": 200,
              "oralChecklistEs": [
                "Verifica que tu texto tenga introducción, desarrollo con conectores lógicos y conclusión.",
                "Lee el borrador completo en voz alta para detectar oraciones excesivamente largas.",
                "Cuida la concordancia de género, número y tiempos verbales.",
                "Confirma que el contador supere las 200 palabras antes de guardar y completar."
              ],
              "oralChecklistEn": [
                "Verify your text has an introduction, body with logical connectors, and conclusion.",
                "Read the entire draft aloud to spot overly long sentences.",
                "Check subject-verb agreement and consistent verb tenses.",
                "Confirm the counter exceeds 200 words before saving and completing."
              ]
            }$JSON$::jsonb
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;

    -- C4 Lesson 2: Lectura oral y expresión cívica
    SELECT id INTO v_c4_l2_id FROM lessons WHERE module_id = v_c4_m1_id AND sort_order = 1 LIMIT 1;
    IF v_c4_l2_id IS NULL THEN
        v_c4_l2_id := '22000000-0000-4000-8000-000000000018';
        INSERT INTO lessons (
            id, module_id, lesson_type, title_es, title_en,
            content_md_es, content_md_en, support_md_es, support_md_en,
            content_locale, duration_sec, sort_order, is_published
        ) VALUES (
            v_c4_l2_id,
            v_c4_m1_id,
            'article',
            'Lectura oral, dicción y expresión cívica',
            'Oral Reading, Diction & Civic Expression',
            E'## El arte de leer en voz alta con serenidad\n\nLa lectura oral no consiste en correr, sino en **hacer comprensible el pensamiento escrito** para quien escucha. Sigue esta pauta de tres minutos:\n\n- **Ritmo**: unas 120 a 140 palabras por minuto permiten que cada idea respire.\n- **Puntuación audible**: marca una pausa breve en la coma (`,`) y una pausa plena en el punto (`.`).\n- **Énfasis respetuoso**: realza las ideas clave sin gritar ni acelerar al final de la oración.\n\nPractica leyendo tu composición de la lección anterior frente a un familiar, compañero o grabadora de voz para autoevaluar tu claridad.',
            E'## The Art of Calm Oral Reading\n\nOral reading is not about speed—it is about **making written thought clear** for listeners. Follow this three-minute routine:\n\n- **Pacing**: around 120 to 140 words per minute lets every idea breathe.\n- **Audible punctuation**: pause briefly at commas (`,`) and take a full pause at periods (`.`).\n- **Respectful emphasis**: highlight key ideas calmly without rushing sentence endings.\n\nPractice reading your composition from the previous lesson aloud to a peer or voice recorder to self-check clarity.',
            E'### Lista de cotejo rápida\n- Respiración diafragmática antes de iniciar.\n- Articulación nítida de consonantes finales.\n- Cierre sereno en la última oración.',
            E'### Quick Checklist\n- Steady breathing before starting.\n- Clear articulation of final consonants.\n- Calm cadence on the closing sentence.',
            'es',
            300,
            1,
            true
        )
        ON CONFLICT (id) DO NOTHING;
    END IF;
END $$;
