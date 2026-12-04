import Link from "next/link";
import type { ReactNode, HTMLAttributes } from "react";

/** Page title block that sits at the top of every section. */
export function PageHeader({
  title,
  description,
  eyebrow,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className="site-page-header">
      <div>
        {eyebrow ? <p className="site-eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p className="site-page-description">{description}</p> : null}
      </div>
      {children ? <div className="site-page-header-actions">{children}</div> : null}
    </header>
  );
}

export function Panel({
  children,
  className = "",
  as: Tag = "section",
  labelledBy,
  ...attributes
}: {
  children: ReactNode;
  className?: string;
  as?: "section" | "aside" | "article" | "div";
  labelledBy?: string;
} & HTMLAttributes<HTMLElement>) {
  return (
    <Tag {...attributes} className={`site-panel ${className}`.trim()} aria-labelledby={labelledBy}>
      {children}
    </Tag>
  );
}

export function PanelHeading({
  title,
  eyebrow,
  id,
  children,
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  id?: string;
  children?: ReactNode;
}) {
  return (
    <div className="site-panel-heading">
      <div>
        {eyebrow ? <p className="site-eyebrow">{eyebrow}</p> : null}
        <h2 id={id}>{title}</h2>
      </div>
      {children}
    </div>
  );
}

/** Loading, empty and error messages for a data view. */
export function DataState({
  children,
  loading = false,
  compact = false,
  onRetry,
}: {
  children: ReactNode;
  loading?: boolean;
  compact?: boolean;
  onRetry?: () => void;
}) {
  return (
    <div className={`site-data-state${compact ? " is-compact" : ""}`} role="status">
      {loading ? <span className="site-loading-mark" aria-hidden="true" /> : null}
      <span>{children}</span>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="site-text-button">
          Try again
        </button>
      ) : null}
    </div>
  );
}

export interface SectionTab {
  label: string;
  href: string;
  active: boolean;
}

/** One row of section tabs (Stats views, Fantasy tools). Scrolls sideways on phones. */
export function SectionTabs({ label, tabs }: { label: string; tabs: SectionTab[] }) {
  return (
    <nav className="site-section-tabs" aria-label={label}>
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.active ? "page" : undefined} scroll={false}>
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

/** A value the viewer's plan doesn't include: shown blurred, with a lock linking to plans. */
export function PremiumLock({ children = "24.5", label = "Premium" }: { children?: ReactNode; label?: string }) {
  return (
    <Link href="/billing" className="site-premium-lock" aria-label={`${label} · locked. View plans to unlock`} title="View plans to unlock">
      <span className="site-premium-lock-blur" aria-hidden="true">
        {children}
      </span>
      <span className="site-premium-lock-symbol">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="5" y="10" width="14" height="11" rx="2" />
          <path d="M8 10V6a4 4 0 0 1 8 0v4" />
        </svg>
      </span>
    </Link>
  );
}

/**
 * A locked value inside a table cell or card (no link, so it can sit inside
 * buttons and rows): blurred placeholder with a lock symbol.
 */
export function LockedValue({ placeholder = "24.5", label = "Locked value" }: { placeholder?: string; label?: string }) {
  return (
    <span className="site-premium-lock" role="img" aria-label={label} title="Upgrade to unlock">
      <span className="site-premium-lock-blur" aria-hidden="true">
        {placeholder}
      </span>
      <span className="site-premium-lock-symbol" aria-hidden="true">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="5" y="10" width="14" height="11" rx="2" />
          <path d="M8 10V6a4 4 0 0 1 8 0v4" />
        </svg>
      </span>
    </span>
  );
}

/** Reserved space for a static image that will be supplied later. */
export function ImageSlot({ label, ratio = "16 / 9", className = "" }: { label: string; ratio?: string; className?: string }) {
  return (
    <div className={`site-image-slot ${className}`.trim()} style={{ aspectRatio: ratio }} role="img" aria-label={`${label} (image coming soon)`}>
      <span>{label}</span>
    </div>
  );
}

export function ArrowIcon({ direction = "right" }: { direction?: "left" | "right" }) {
  return (
    <svg className="site-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      {direction === "right" ? <path d="M5 12h14M13 6l6 6-6 6" /> : <path d="M19 12H5M11 6l-6 6 6 6" />}
    </svg>
  );
}

/** Wraps a section's content with the shared page width and main landmark. */
export function SitePage({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <main id="main-content" tabIndex={-1} className={`site-page ${className}`.trim()}>
      {children}
    </main>
  );
}


export function FilterRow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`site-filter-row ${className}`.trim()}>{children}</div>;
}

export function DataTable({ children, label, className = "" }: { children: ReactNode; label: string; className?: string }) {
  return <div className={`site-table-scroll ${className}`.trim()} role="region" aria-label={label} tabIndex={0}>{children}</div>;
}
