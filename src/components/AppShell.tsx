import Link from "next/link";
import { hasStudioAccess, type SessionUser } from "@/lib/auth";
import { getMessages, translateRole, type Locale } from "@/i18n";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { LogoutButton } from "./LogoutButton";
import { InstitutionalDisclaimer } from "./LegalDisclaimers";

interface AppShellProps {
  user: SessionUser | null;
  locale: Locale;
  activePortal?:
    | "catalog"
    | "admin"
    | "teach"
    | "learn"
    | "studio"
    | "preferences"
    | "playbook"
    | "checkout"
    | "privacidad";
  theme?: "academic" | "studio";
  children: React.ReactNode;
}

export function AppShell({
  user,
  locale,
  activePortal = "catalog",
  theme = "academic",
  children,
}: AppShellProps) {
  const m = getMessages(locale);
  const canStudio = user ? hasStudioAccess(user) : false;

  return (
    <div
      data-theme={theme === "studio" ? "studio" : "academic"}
      className="app-shell-wrap"
    >
      <a href="#main-content" className="skip-link visually-hidden">
        {m.skipToMain}
      </a>

      <header className="app-header">
        <div className="app-header-inner">
          <Link href="/" className="brand-link">
            <span className="brand-badge" aria-hidden="true">F</span>
            <span>{m.brand}</span>
          </Link>

          <nav aria-label={locale === "es" ? "Navegación principal" : "Primary navigation"}>
            <ul className="nav-list">
              <li>
                <Link
                  href="/catalog"
                  className="nav-link"
                  aria-current={activePortal === "catalog" ? "page" : undefined}
                >
                  {m.nav.catalog}
                </Link>
              </li>

              <li>
                <Link
                  href="/playbook"
                  className="nav-link"
                  aria-current={activePortal === "playbook" ? "page" : undefined}
                >
                  {m.nav.playbook}
                </Link>
              </li>

              {user?.role === "superadmin" && (
                <li>
                  <Link
                    href="/admin"
                    className="nav-link"
                    aria-current={activePortal === "admin" ? "page" : undefined}
                  >
                    {m.nav.admin}
                  </Link>
                </li>
              )}

              {(user?.role === "superadmin" || user?.role === "teacher") && (
                <li>
                  <Link
                    href="/teach"
                    className="nav-link"
                    aria-current={activePortal === "teach" ? "page" : undefined}
                  >
                    {m.nav.teach}
                  </Link>
                </li>
              )}

              {user && (
                <li>
                  <Link
                    href="/learn"
                    className="nav-link"
                    aria-current={activePortal === "learn" ? "page" : undefined}
                  >
                    {m.nav.learn}
                  </Link>
                </li>
              )}

              {canStudio && (
                <li>
                  <Link
                    href="/studio"
                    className="nav-link"
                    aria-current={activePortal === "studio" ? "page" : undefined}
                  >
                    {m.nav.studio}
                  </Link>
                </li>
              )}

              {user && (
                <li>
                  <Link
                    href="/account/preferences"
                    className="nav-link"
                    aria-current={activePortal === "preferences" ? "page" : undefined}
                  >
                    {m.nav.preferences}
                  </Link>
                </li>
              )}
            </ul>
          </nav>

          <div className="row">
            <LocaleSwitcher currentLocale={locale} />
            {user ? (
              <>
                <span className="badge" title={user.email}>
                  {user.fullName} ({translateRole(user.role, locale)})
                </span>
                <LogoutButton label={m.nav.logout} />
              </>
            ) : (
              <Link href="/login" className="btn btn-primary" style={{ minHeight: "44px" }}>
                {m.nav.login}
              </Link>
            )}
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="main-container">
        {children}
      </main>

      <footer className="app-footer">
        <div className="app-footer-inner">
          <nav aria-label={m.footer.navigationLabel}>
            <ul className="footer-links">
              <li>
                <Link href="/catalog" className="footer-nav-link">
                  {m.footer.catalogLink}
                </Link>
              </li>
              <li>
                <Link href="/playbook" className="footer-nav-link">
                  {m.footer.playbookLink}
                </Link>
              </li>
              <li>
                <Link href="/checkout" className="footer-nav-link">
                  {m.footer.checkoutLink}
                </Link>
              </li>
              <li>
                <Link href="/privacidad" className="footer-nav-link">
                  {m.footer.privacyLink}
                </Link>
              </li>
            </ul>
          </nav>

          <InstitutionalDisclaimer locale={locale} compact />

          <p className="muted" style={{ margin: 0, fontSize: "0.875rem" }}>
            {m.footer.copyright}
          </p>
        </div>
      </footer>
    </div>
  );
}
