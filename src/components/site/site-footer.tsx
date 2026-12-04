import { SignedInFeedback } from "@/components/site/signed-in-feedback";

export function SiteFooter() {
  return (
    <>
      <SignedInFeedback />
      <footer className="site-footer">
        <span>
          Short Side <strong>NRL</strong>
        </span>
        <small>© {new Date().getFullYear()} Short Side NRL</small>
      </footer>
    </>
  );
}
