import Link from "next/link";
import { getMessages, type Locale } from "@/i18n/format";
import { ShieldCheck } from "./NousIcons";

export interface InstitutionalDisclaimerProps {
  locale: Locale;
  compact?: boolean;
}

export function InstitutionalDisclaimer({ locale, compact = false }: InstitutionalDisclaimerProps) {
  const m = getMessages(locale);

  return (
    <aside
      className="legal-notice"
      aria-label={m.legal.disclaimerTitle}
      style={compact ? { fontSize: "0.875rem", padding: "12px 14px" } : undefined}
    >
      <p style={{ margin: 0, display: "flex", alignItems: "flex-start", gap: "8px" }}>
        <ShieldCheck
          size={18}
          strokeWidth={1.75}
          aria-hidden="true"
          style={{ flexShrink: 0, marginTop: "3px" }}
        />
        <span>
          <strong>{m.legal.disclaimerTitle}:</strong> {m.legal.disclaimerBody}
        </span>
      </p>
    </aside>
  );
}

export interface Consent8968FieldProps {
  locale: Locale;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  errorId?: string;
}

export function Consent8968Field({
  locale,
  checked,
  onChange,
  disabled = false,
  id = "consent-8968",
  errorId,
}: Consent8968FieldProps) {
  const isEs = locale === "es";

  return (
    <div className="consent-box">
      <input
        type="checkbox"
        id={id}
        name="consent8968"
        required
        checked={checked}
        disabled={disabled}
        aria-describedby={errorId}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={id}>
        {isEs ? (
          <>
            Acepto el consentimiento informado (Ley N.° 8968 / PRODHAB) para el tratamiento de mis
            datos personales según la{" "}
            <Link href="/privacidad">Política de Privacidad (/privacidad)</Link>.
          </>
        ) : (
          <>
            I accept the informed consent (Costa Rica Law No. 8968 / PRODHAB) for processing my
            personal data under the{" "}
            <Link href="/privacidad">Privacy Policy (/privacidad)</Link>.
          </>
        )}
      </label>
    </div>
  );
}
