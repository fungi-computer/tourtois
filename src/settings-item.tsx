import { ChevronRight } from "lucide-react";
import { useId, type ReactNode } from "react";
import { Button } from "@fungi.computer/caps/components/button";
import { SectionHeading } from "@fungi.computer/caps/blocks/section-heading";
import { DataRow } from "@fungi.computer/caps/components/data-list";

/**
 * How every Settings page opens: its title with one action or status opposite,
 * then one quiet sentence.
 */
export function SettingsPageHead({
  title,
  titleId,
  icon,
  action,
  intro,
}: {
  title: ReactNode;
  titleId?: string;
  /** An App's own icon, on its page only. */
  icon?: ReactNode;
  action?: ReactNode;
  intro?: ReactNode;
}) {
  return (
    <header className="tourtois-settings-page-head">
      <div className="tourtois-settings-page-title">
        {icon === undefined ? null : (
          <span className="tourtois-settings-page-icon" aria-hidden="true">
            {icon}
          </span>
        )}
        <SectionHeading id={titleId}>{title}</SectionHeading>
        {action === undefined ? null : (
          <div className="tourtois-settings-page-action">{action}</div>
        )}
      </div>
      {intro === undefined ? null : (
        <p className="tourtois-settings-lede">{intro}</p>
      )}
    </header>
  );
}

/** One card on a Settings page: a title bar, an optional aside, then rows. */
export function SettingsGroup({
  title,
  label,
  aside,
  note,
  padded = false,
  className,
  children,
}: {
  title: string;
  /** The group's accessible name, when its title is a name of the Team's own. */
  label?: string;
  /** A count, a status or the group's own action. */
  aside?: ReactNode;
  /** One sentence under the title bar. */
  note?: ReactNode;
  /** For a form or prose; rows bring their own padding. */
  padded?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={
        className === undefined
          ? "tourtois-settings-group"
          : `tourtois-settings-group ${className}`
      }
      aria-label={label ?? title}
    >
      <header className="tourtois-settings-group-head">
        <h3>{title}</h3>
        {aside === undefined ? null : (
          <div className="tourtois-settings-group-aside">{aside}</div>
        )}
      </header>
      {note === undefined ? null : (
        <p className="tourtois-settings-group-note">{note}</p>
      )}
      {padded ? (
        <div className="tourtois-settings-group-body">{children}</div>
      ) : (
        children
      )}
    </section>
  );
}

/** One 32px line: icon, title over a quiet detail, and its control opposite. */
export function SettingsRow({
  icon,
  title,
  detail,
  detailWrap = false,
  end,
}: {
  icon?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  /** Keep an explanation whole instead of using the compact one-line detail. */
  detailWrap?: boolean;
  end?: ReactNode;
}) {
  return (
    <DataRow
      className={
        detailWrap
          ? "tourtois-settings-row tourtois-settings-row-wrap"
          : "tourtois-settings-row"
      }
    >
      {icon === undefined ? null : (
        <span className="tourtois-settings-row-icon" aria-hidden="true">
          {icon}
        </span>
      )}
      <span className="tourtois-settings-row-label">
        <span>{title}</span>
        {detail === undefined || detail === null || detail === false ? null : (
          <small>{detail}</small>
        )}
      </span>
      {end === undefined ? null : (
        <span className="tourtois-settings-row-end">{end}</span>
      )}
    </DataRow>
  );
}

/** A 32px line that opens something: icon, name, one quiet fact, chevron. */
export function SettingsLinkRow({
  icon,
  title,
  summary,
  label,
  current = false,
  disabled = false,
  onSelect,
}: {
  icon: ReactNode;
  title: ReactNode;
  /** The fact opposite the name. */
  summary?: ReactNode;
  /** The button's accessible name; the summary then describes it. */
  label?: string;
  /** This line's page is open beside the list. */
  current?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}) {
  const summaryId = useId();
  const described = summary !== undefined && label !== undefined;
  return (
    <DataRow className="tourtois-settings-app-row">
      <Button
        variant="ghost"
        size="xs"
        disabled={disabled}
        aria-current={current ? "page" : undefined}
        aria-label={label}
        aria-describedby={described ? summaryId : undefined}
        onClick={onSelect}
      >
        <span className="tourtois-settings-row-icon" aria-hidden="true">
          {icon}
        </span>
        <span className="tourtois-settings-row-label">
          <span>{title}</span>
        </span>
        {summary === undefined ? null : (
          <span id={summaryId} className="tourtois-settings-app-summary">
            {summary}
          </span>
        )}
        <ChevronRight size={12} aria-hidden="true" />
      </Button>
    </DataRow>
  );
}

/** The one line a list shows while it holds nothing, with at most one step. */
export function SettingsEmpty({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <DataRow className="tourtois-settings-empty-row">
      <span>{children}</span>
      {action}
    </DataRow>
  );
}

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
