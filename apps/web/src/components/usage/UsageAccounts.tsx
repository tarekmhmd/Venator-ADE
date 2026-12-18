import {
  type AccountRosterEntry,
  type AccountUsageState,
  collectAccountRoster,
  groupAccountRosterByDriver,
  type LimitPresentations,
} from "@t3tools/shared/usageLimits";
import { T, useGT } from "gt-react";

import { providerClients } from "../settings/providerDriverMeta";
import { RedactedSensitiveText } from "../settings/RedactedSensitiveText";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { LimitWindows } from "./UsageLimits";

const MAX_MODELS_SHOWN = 6;

function UsageExplanation({
  usage,
}: {
  readonly usage: Exclude<AccountUsageState, { kind: "windows" }>;
}) {
  switch (usage.kind) {
    case "needsUsageAccess":
      return <T>Allow usage access to show this account's limits.</T>;
    case "unsupported":
      return usage.message ? (
        <>{usage.message}</>
      ) : (
        <T>This account has no subscription limits to report.</T>
      );
    case "failed":
      return usage.message ? (
        <>{usage.message}</>
      ) : (
        <T>Could not read this account's limits. Refresh to retry.</T>
      );
    case "noWindows":
      return <T>This account reported no limits.</T>;
    case "notReported":
      return <T>This provider does not expose usage information, so none is shown.</T>;
    case "signedOut":
      return <T>Signed out. Sign in to see this account's limits.</T>;
    case "disabled":
      return <T>This instance is disabled.</T>;
    case "notInstalled":
      return <T>This provider is not installed or is unavailable.</T>;
  }
}

function AuthBadge({ status }: { readonly status: AccountRosterEntry["authStatus"] }) {
  if (status === null) return null;
  const tone =
    status === "authenticated"
      ? "text-success-foreground"
      : status === "unauthenticated"
        ? "text-warning-foreground"
        : "text-muted-foreground";
  return (
    <span className={`rounded-full border px-2 py-0.5 text-xs ${tone}`}>
      {status === "authenticated" ? (
        <T>Signed in</T>
      ) : status === "unauthenticated" ? (
        <T>Signed out</T>
      ) : (
        <T>Auth unknown</T>
      )}
    </span>
  );
}

function AccountCard({ row, now }: { readonly row: AccountRosterEntry; readonly now: number }) {
  const gt = useGT();
  const title = row.displayName ?? providerClients.get(row.driver)?.label ?? String(row.driver);
  const shownModels = row.models.slice(0, MAX_MODELS_SHOWN);
  const hiddenModels = row.models.length - shownModels.length;
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-foreground">{title}</span>
          {row.email ? (
            <RedactedSensitiveText
              value={row.email}
              ariaLabel={gt`Toggle account email visibility`}
              revealTooltip={gt`Click to reveal email`}
              hideTooltip={gt`Click to hide email`}
              className="w-fit"
            />
          ) : null}
          <span className="truncate text-xs text-muted-foreground">
            {[row.plan, row.sourceLabel ?? row.environmentLabel].filter(Boolean).join(" · ")}
          </span>
        </div>
        <AuthBadge status={row.authStatus} />
      </div>
      {row.usage.kind === "windows" ? (
        <LimitWindows
          driver={row.driver}
          accentColor={row.accentColor}
          windows={row.usage.limits.windows}
          now={now}
        />
      ) : (
        <p className="text-xs text-muted-foreground">
          <UsageExplanation usage={row.usage} />
        </p>
      )}
      {row.models.length > 0 ? (
        <p className="text-xs break-words text-muted-foreground">
          {shownModels.join(", ")}
          {hiddenModels > 0 ? gt` and ${{ count: hiddenModels }} more` : ""}
        </p>
      ) : null}
    </div>
  );
}

/** Every configured provider instance and hub account, one card each, grouped by provider. */
export function UsageAccounts({
  presentations,
  now,
}: {
  readonly presentations: LimitPresentations;
  readonly now: number;
}) {
  const groups = groupAccountRosterByDriver(collectAccountRoster(presentations));
  if (groups.length === 0) return null;
  return (
    <div className="flex flex-col gap-6">
      <h2 className="text-sm font-medium text-foreground">
        <T>All accounts</T>
      </h2>
      {groups.map((group) => {
        const label = providerClients.get(group.driver)?.label ?? String(group.driver);
        return (
          <section key={group.driver} className="flex flex-col gap-3">
            <h3 className="flex items-center gap-2 text-sm font-medium text-foreground">
              <ProviderInstanceIcon
                driverKind={group.driver}
                displayName={label}
                indicatorBackground="var(--background)"
                className="size-5"
                iconClassName="size-4 text-foreground/80"
              />
              {label}
            </h3>
            {group.rows.map((row) => (
              <AccountCard key={row.key} row={row} now={now} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
