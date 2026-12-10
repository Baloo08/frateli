import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { getLocale, getMessages } from "@/i18n";
import { AppShell } from "@/components/AppShell";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  return { title: m.nav.privacidad };
}

export default async function PrivacidadPage() {
  const user = await getCurrentUser().catch(() => null);
  const locale = await getLocale(user?.preferredLocale);
  const m = getMessages(locale);
  const isEs = locale === "es";

  return (
    <AppShell user={user} locale={locale} activePortal="privacidad">
      <div className="stack" style={{ maxWidth: "820px", margin: "0 auto", gap: "20px" }}>
        <section className="card stack">
          <div>
            <span className="badge">Ley N.° 8968 · DE-37554-JP · PRODHAB</span>
          </div>
          <h1 style={{ marginBottom: 0 }}>{m.privacidad.title}</h1>
          <p className="prose" style={{ color: "var(--text-secondary)", margin: 0 }}>
            {m.privacidad.subtitle}
          </p>
        </section>

        <section className="card stack">
          <h2 style={{ marginTop: 0 }}>
            {isEs
              ? "1. Responsable de la base de datos e identidad"
              : "1. Data Controller & Institutional Identity"}
          </h2>
          <p className="prose" style={{ margin: 0 }}>
            {isEs
              ? "Frateli Campus Virtual (Costa Rica) es responsable del tratamiento legítimo, confidencial y transparente de los datos personales ingresados en nuestra plataforma educativa, en cumplimiento de la Ley de Protección de la Persona frente al Tratamiento de sus Datos Personales (Ley N.° 8968) y su Reglamento (Decreto Ejecutivo N.° 37554-JP)."
              : "Frateli Virtual Campus (Costa Rica) acts as the data controller responsible for the lawful, confidential, and transparent processing of personal data collected on our learning platform, in compliance with Costa Rica Law No. 8968 and Executive Decree DE-37554-JP."}
          </p>
        </section>

        <section className="card stack">
          <h2 style={{ marginTop: 0 }}>
            {isEs
              ? "2. Datos recolectados y principio de autodeterminación informativa"
              : "2. Collected Data & Informed Self-Determination"}
          </h2>
          <ul className="prose" style={{ margin: 0, paddingLeft: "20px" }}>
            <li>
              {isEs
                ? "Datos de identificación y contacto: nombre completo y correo electrónico institucional o personal."
                : "Identification and contact data: full name and email address."}
            </li>
            <li>
              {isEs
                ? "Datos académicos: matrícula en cursos, avance por lección, reflexiones escritas, composiciones del taller de Español y resultados de prácticas o evaluaciones."
                : "Academic records: course enrollments, lesson progress, written reflections, Spanish workshop essays, and assessment results."}
            </li>
            <li>
              {isEs
                ? "Registros técnicos y de seguridad: preferencia de idioma, zona horaria, marca temporal de aceptación del consentimiento informado y registros de auditoría para integridad del campus."
                : "Technical and security records: language preference, time zone, informed-consent acceptance timestamp, and immutable security audit logs."}
            </li>
          </ul>
          <p className="prose" style={{ margin: 0, color: "var(--text-secondary)" }}>
            {isEs
              ? "No vendemos, alquilamos ni cedemos datos personales a terceros con fines comerciales. El tratamiento responde exclusivamente a la prestación de servicios educativos y a la emisión de certificados internos de finalización."
              : "We never sell, rent, or transfer personal data to third parties for commercial purposes. Data is processed strictly to deliver educational services and issue internal completion certificates."}
          </p>
        </section>

        <section className="card-calm stack">
          <h2 style={{ marginTop: 0 }}>
            {isEs
              ? "3. Derechos ARCO y plazo de respuesta (<= 5 días hábiles)"
              : "3. ARCO Rights & Response Commitment (<= 5 Business Days)"}
          </h2>
          <p className="prose" style={{ margin: 0 }}>
            {isEs
              ? "Toda persona titular puede ejercer sus derechos de Acceso, Rectificación, Cancelación y Oposición (ARCO), así como revocar su consentimiento informado en cualquier momento, escribiendo al canal oficial:"
              : "Every data subject may exercise their rights of Access, Rectification, Cancellation, and Opposition (ARCO), or withdraw informed consent at any time, by writing to our privacy desk:"}
          </p>
          <p style={{ margin: 0, fontWeight: 700 }}>
            {isEs ? "Correo de privacidad:" : "Privacy contact:"}{" "}
            <a href="mailto:privacidad@frateli.edu">{m.privacidad.contactEmail}</a>
          </p>
          <div className="alert alert-guide" role="note">
            <strong>{isEs ? "Plazo garantizado de atención:" : "Guaranteed response window:"}</strong>{" "}
            {isEs
              ? "Toda solicitud ARCO será atendida y resuelta en un plazo máximo de 5 días hábiles (<= 5 días hábiles) contados a partir de su recepción."
              : "All ARCO requests are reviewed and resolved within 5 business days (<= 5 business days) of receipt."}
          </div>
        </section>

        <section className="card stack">
          <h2 style={{ marginTop: 0 }}>
            {isEs
              ? "4. Autoridad de control (PRODHAB)"
              : "4. Supervisory Authority (PRODHAB)"}
          </h2>
          <p className="prose" style={{ margin: 0 }}>
            {isEs
              ? "Si consideras que tus derechos de autodeterminación informativa no han sido debidamente atendidos, puedes acudir ante la Agencia de Protección de Datos de los Habitantes (PRODHAB) de Costa Rica conforme a los procedimientos previstos en la Ley N.° 8968."
              : "If you believe your data protection rights have not been properly addressed, you may file a petition before Costa Rica's Data Protection Agency (PRODHAB) in accordance with Law No. 8968."}
          </p>
        </section>

        <section className="card stack">
          <h2 style={{ marginTop: 0 }}>
            {isEs ? "5. Medidas de seguridad técnica" : "5. Technical Security Safeguards"}
          </h2>
          <ul className="prose" style={{ margin: 0, paddingLeft: "20px" }}>
            <li>
              {isEs
                ? "Cifrado de comunicaciones en tránsito (HTTPS/TLS) y cookies de sesión HttpOnly."
                : "Encrypted transport (HTTPS/TLS) and HttpOnly session cookies."}
            </li>
            <li>
              {isEs
                ? "Resguardo de contraseñas mediante hash criptográfico Argon2id y soporte para Auth0 SSO."
                : "Password protection using Argon2id cryptographic hashing and Auth0 SSO support."}
            </li>
            <li>
              {isEs
                ? "Aislamiento de permisos por rol (RBAC de 4 capas en PostgreSQL) y bitácora de auditoría inmutable."
                : "Four-layer role-based access isolation (PostgreSQL RBAC) and immutable audit logging."}
            </li>
          </ul>
          <div className="row">
            <Link href="/checkout" className="btn btn-primary">
              {isEs ? "Ir a inscripción" : "Go to enrollment"}
            </Link>
            <Link href="/catalog" className="btn">
              {isEs ? "Ver catálogo" : "Browse catalog"}
            </Link>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
