import Link from "next/link";
import { auth, currentUser } from "@clerk/nextjs/server";
import { BillingActionButton } from "@/components/billing/billing-action-button";
import {
  hasPremiumAccessFromMetadata,
  hasProAccessFromMetadata,
} from "@/lib/access/pro-access";
import { PageHeader } from "@/components/site/ui";

interface BillingPageProps {
  searchParams: Promise<{
    billing?: string;
  }>;
}

type PlanTone = "default" | "featured" | "premium";

function statusMessage(billingStatus: string | undefined) {
  if (billingStatus === "success") {
    return {
      className: "border-nrl-accent/40 bg-nrl-accent/10 text-nrl-text",
      title: "Billing updated",
      body: "Your Stripe checkout completed successfully.",
    };
  }

  if (billingStatus === "cancelled") {
    return {
      className: "border-nrl-border bg-nrl-panel-2 text-nrl-muted",
      title: "Checkout cancelled",
      body: "No changes were made to your subscription.",
    };
  }

  return null;
}

function CheckItem({
  children,
  premium = false,
}: {
  children: React.ReactNode;
  premium?: boolean;
}) {
  return (
    <li className="flex items-start gap-2.5 text-[13px] leading-5 text-nrl-muted">
      <svg
        className={`mt-[3px] h-3.5 w-3.5 shrink-0 ${premium ? "text-[#a78bfa]" : "text-nrl-accent"}`}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        aria-hidden="true"
      >
        <path d="M3 8.5l3.2 3L13 4.5" />
      </svg>
      <span>{children}</span>
    </li>
  );
}

function PlanCard({
  title,
  badge,
  price,
  suffix,
  priceClassName,
  priceRowClassName,
  className,
  features,
  tone = "default",
  cta,
}: {
  title: string;
  badge?: string;
  price: string;
  suffix?: string;
  priceClassName?: string;
  priceRowClassName?: string;
  className?: string;
  features: string[];
  tone?: PlanTone;
  cta: React.ReactNode;
}) {
  const isHighlighted = tone !== "default";
  const isPremium = tone === "premium";

  return (
    <article
      className={`flex min-w-0 flex-col rounded-[10px] border bg-nrl-panel p-5 sm:p-6 ${
        isHighlighted
          ? `border-t-2 border-nrl-border ${isPremium ? "border-t-[#a78bfa]" : "border-t-nrl-accent"}`
          : "border-nrl-border"
      } ${className ?? ""}`}
    >
      <div
        className={`flex min-h-[16px] items-center text-[9px] font-semibold uppercase tracking-[0.08em] ${isPremium ? "text-[#a78bfa]" : "text-nrl-accent"}`}
      >
        {badge ?? ""}
      </div>
      <h2 className="mt-1 text-2xl font-bold tracking-tight text-nrl-text">
        {title}
      </h2>

      <div
        className={`mt-5 flex gap-1 text-nrl-text ${priceRowClassName ?? "items-baseline"}`}
      >
        <span
          className={`whitespace-nowrap font-bold tracking-tight ${priceClassName ?? "text-4xl"}`}
        >
          {price}
        </span>
        {suffix ? (
          <span className="text-sm text-nrl-muted">{suffix}</span>
        ) : null}
      </div>

      <ul className="mt-5 flex-1 space-y-2.5 border-t border-nrl-border pt-5">
        {features.map((feature) => (
          <CheckItem key={feature} premium={isPremium}>
            {feature}
          </CheckItem>
        ))}
      </ul>

      <div className="pt-6">{cta}</div>
    </article>
  );
}

export default async function BillingPage({ searchParams }: BillingPageProps) {
  const [{ userId }, user, resolvedSearchParams] = await Promise.all([
    auth(),
    currentUser(),
    searchParams,
  ]);

  const publicMetadata = user?.publicMetadata;
  const hasStripeManagedPro = hasProAccessFromMetadata(publicMetadata);
  const hasStripeManagedPremium = hasPremiumAccessFromMetadata(publicMetadata);
  const banner = statusMessage(resolvedSearchParams.billing);
  const currentPlan = hasStripeManagedPremium
    ? "premium"
    : hasStripeManagedPro
      ? "pro"
      : "free";

  return (
    <div className="space-y-6">
      {banner ? (
        <section className={`rounded-xl border px-4 py-3 ${banner.className}`}>
          <div className="text-sm font-semibold">{banner.title}</div>
          <div className="mt-1 text-sm">{banner.body}</div>
        </section>
      ) : null}

      <PageHeader eyebrow="Billing" title="Plans" />

      <section>
        <div className="mx-auto grid max-w-md grid-cols-1 gap-4 lg:max-w-none lg:grid-cols-3">
          <PlanCard
            title="Free"
            price="$0"
            className="order-3 lg:order-1"
            features={[
              "Core app access",
              "Current free stats access",
              "Standard dashboards and browsing tools",
              "Upgrade path to Pro when you want full history and locked features",
            ]}
            cta={
              currentPlan === "free" ? (
                <div className="flex h-11 w-full items-center justify-center rounded-md border border-nrl-border bg-nrl-panel-2 text-sm font-semibold text-nrl-muted">
                  {userId ? "Current plan" : "Free plan"}
                </div>
              ) : hasStripeManagedPro ? (
                <BillingActionButton
                  action="portal"
                  className="flex h-11 w-full items-center justify-center rounded-md border border-nrl-border bg-nrl-panel-2 text-sm font-semibold text-nrl-muted transition-colors hover:border-nrl-accent hover:text-nrl-text"
                >
                  Downgrade to Free
                </BillingActionButton>
              ) : (
                <Link
                  href="/fantasy"
                  className="flex h-11 w-full items-center justify-center rounded-md border border-nrl-border bg-nrl-panel-2 text-sm font-semibold text-nrl-muted transition-colors hover:border-nrl-accent hover:text-nrl-text"
                >
                  Continue browsing
                </Link>
              )
            }
          />

          <PlanCard
            title="Pro"
            badge="Best for fantasy and stats"
            price="$5"
            suffix="/month"
            className="order-1 lg:order-2"
            tone="featured"
            features={[
              "Everything in Free",
              "Fantasy projections and breakevens",
              "All plots unlocked in Fantasy and Stats",
              "NSW and QLD Cup stats",
              "Stats models, including xPoints and Line Defense Rating",
              "Fantasy trade ratings",
              "New features as they release",
            ]}
            cta={
              currentPlan === "pro" ? (
                <div className="flex h-11 w-full items-center justify-center rounded-md border border-nrl-border bg-nrl-panel-2 text-sm font-semibold text-nrl-muted">
                  Current plan
                </div>
              ) : currentPlan === "premium" ? (
                <div className="flex h-11 w-full items-center justify-center rounded-md border border-nrl-border bg-nrl-panel-2 text-sm font-semibold text-nrl-muted">
                  Included in Premium
                </div>
              ) : (
                <BillingActionButton
                  action="checkout"
                  className="flex h-11 w-full items-center justify-center rounded-md bg-nrl-accent text-sm font-bold text-nrl-accent-ink transition-opacity hover:opacity-90"
                >
                  Upgrade to Pro
                </BillingActionButton>
              )
            }
          />

          <PlanCard
            title="Premium"
            badge="Best for betting"
            price="$40"
            suffix="/month"
            className="order-2 lg:order-3"
            tone="premium"
            features={[
              "Everything in Pro",
              "H2H, line, total and tryscorer model predictions",
              "Bet tracker with history and review",
              "Full matchup insights before kickoff",
              "Premium features first as they release",
            ]}
            cta={
              currentPlan === "premium" ? (
                <div className="flex h-11 w-full items-center justify-center rounded-md border border-nrl-border bg-nrl-panel-2 text-sm font-semibold text-nrl-muted">
                  Current plan
                </div>
              ) : currentPlan === "pro" ? (
                <BillingActionButton
                  action="portal"
                  className="flex h-11 w-full items-center justify-center rounded-md bg-[#8b5cf6] text-sm font-bold text-white transition-opacity hover:opacity-90"
                >
                  Upgrade to Premium
                </BillingActionButton>
              ) : (
                <BillingActionButton
                  action="checkout"
                  plan="premium"
                  className="flex h-11 w-full items-center justify-center rounded-md bg-[#8b5cf6] text-sm font-bold text-white transition-opacity hover:opacity-90"
                >
                  Upgrade to Premium
                </BillingActionButton>
              )
            }
          />
        </div>
      </section>
    </div>
  );
}
