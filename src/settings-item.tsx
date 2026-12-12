import type { ReactNode } from "react";

/**
 * One object on a settings page, the Prints details rhythm: a 16px Sigil and
 * its name, quiet detail under it, and its compact keys opposite. Computers,
 * keys and connected servers all use this line.
 */
export function SettingsItem({
  icon,
  title,
  detail,
  actions,
}: {
  /** A Sigil at 16px; decorative, the title names the item. */
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** Compact keycaps or a status dot. */
  actions?: ReactNode;
}) {
  return (
    <div
      className="tourtois-settings-item"
      data-plain={icon === undefined || undefined}
    >
      <div className="tourtois-settings-item-copy">
        <h3 className="tourtois-settings-item-title">
          {icon === undefined ? null : (
            <span className="tourtois-settings-item-icon" aria-hidden="true">
              {icon}
            </span>
          )}
          <span className="tourtois-settings-item-name">{title}</span>
        </h3>
        {detail ? (
          <div className="tourtois-settings-item-detail">{detail}</div>
        ) : null}
      </div>
      {actions ? (
        <div className="tourtois-settings-item-keys">{actions}</div>
      ) : null}
    </div>
  );
}

/**
 * A sub-section's title at the shared left edge, its explanation under it:
 * the one heading style every Settings screen uses below its page title.
 */
export function SettingsSectionHead({
  title,
  note,
  level = 3,
}: {
  title: ReactNode;
  note?: ReactNode;
  /** Sub-sections sit under the page's h2; a page with an h1 passes 2. */
  level?: 2 | 3;
}) {
  const Heading = level === 2 ? "h2" : "h3";
  return (
    <header className="tourtois-vault-section-head">
      <Heading className="caps-section-heading tourtois-vault-section-title">
        {title}
      </Heading>
      {note ? <p className="tourtois-vault-note">{note}</p> : null}
    </header>
  );
}
