"use client";

import { SignInButton, SignedIn, SignedOut, UserButton } from "@clerk/nextjs";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

const SECTIONS = [
  { label: "Home", href: "/", matches: (path: string) => path === "/" },
  { label: "Betting", href: "/betting", matches: (path: string) => path.startsWith("/betting") },
  { label: "Stats", href: "/stats", matches: (path: string) => path.startsWith("/stats") },
  { label: "Fantasy", href: "/fantasy", matches: (path: string) => path.startsWith("/fantasy") },
  { label: "Matches", href: "/matches", matches: (path: string) => path.startsWith("/matches") },
] as const;

const subscribeToHydration = () => () => {};
const clientSnapshot = () => true;
const serverSnapshot = () => false;

function SignInIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21a8 8 0 0 1 16 0" />
    </svg>
  );
}

export function SiteHeader() {
  const pathname = usePathname() ?? "/";
  // Clerk can know the session in the browser before the server does; keep the
  // account slot identical until hydration finishes.
  const hydrated = useSyncExternalStore(subscribeToHydration, clientSnapshot, serverSnapshot);

  return (
    <>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="site-header">
        <Link className="site-brand" href="/" aria-label="Short Side NRL home">
          <Image src="/logo-mark.svg" alt="" width={36} height={36} priority />
          <span className="site-brand-copy">
            <span>Short Side</span>
            <strong>NRL</strong>
          </span>
        </Link>
        <div className="site-header-actions">
          <nav aria-label="Sections">
            {SECTIONS.map((section) => (
              <Link
                key={section.href}
                href={section.href}
                aria-current={section.matches(pathname) ? "page" : undefined}
              >
                {section.label}
              </Link>
            ))}
          </nav>
          <div className="site-account">
            {hydrated ? (
              <>
                <SignedIn>
                  <UserButton appearance={{ elements: { avatarBox: "site-account-avatar" } }} />
                </SignedIn>
                <SignedOut>
                  <SignInButton mode="modal">
                    <button type="button" className="site-account-button" aria-label="Sign in">
                      <SignInIcon />
                    </button>
                  </SignInButton>
                </SignedOut>
              </>
            ) : (
              <span className="site-account-button" aria-hidden="true" />
            )}
          </div>
        </div>
      </header>
    </>
  );
}
