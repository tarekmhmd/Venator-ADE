import { useAtomValue } from "@effect/atom-react";
import { AuthSettingsWriteScope, type EnvironmentId } from "@t3tools/contracts";
import { GlobeIcon, MonitorIcon, ShieldCheckIcon } from "lucide-react";
import { T, useGT } from "gt-react";
import type { ReactNode } from "react";

import { useEnvironmentSettings, useUpdateEnvironmentSettings } from "../../hooks/useSettings";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { RowIcon } from "./WelcomeAgentSetup";
import { Switch } from "../ui/switch";

function CapabilityRow({
  icon,
  title,
  description,
  control,
}: {
  readonly icon: ReactNode;
  readonly title: string;
  readonly description: ReactNode;
  readonly control?: ReactNode;
}) {
  return (
    <div className="flex min-h-10 items-center gap-3 py-1.5">
      <RowIcon>{icon}</RowIcon>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        <span className="block text-xs text-muted-foreground">{description}</span>
      </span>
      {control}
    </div>
  );
}

/**
 * What agents can reach beyond the code: Windows apps and the user's own Chrome. Both start off,
 * and the permission-mode line says what the defaults let an agent do before it asks.
 */
export function WelcomeCapabilities({
  environmentId,
  disabled,
}: {
  readonly environmentId: EnvironmentId;
  readonly disabled: boolean;
}) {
  const gt = useGT();
  const serverConfig = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const settings = useEnvironmentSettings(environmentId);
  const updateSettings = useUpdateEnvironmentSettings(environmentId);
  const canWrite = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const locked = disabled || !canWrite;
  const windows = serverConfig?.environment.platform.os === "windows";

  return (
    <>
      {windows ? (
        <CapabilityRow
          icon={<MonitorIcon className="size-4" />}
          title={gt`Computer use`}
          description={
            <T>
              Let agents see and control your Windows apps. It starts read-only, asks before it
              types, clicks, or launches, keeps a local log, and Global Stop halts it at once.
            </T>
          }
          control={
            <Switch
              checked={settings.enableAgentDesktopAccess}
              disabled={locked}
              aria-label={gt`Computer use`}
              onCheckedChange={(checked) =>
                updateSettings({ enableAgentDesktopAccess: Boolean(checked) })
              }
            />
          }
        />
      ) : null}
      <CapabilityRow
        icon={<GlobeIcon className="size-4" />}
        title={gt`Your Chrome`}
        description={
          <T>
            Agents browse in the built-in browser, which has none of your sign-ins. Turn this on to
            let them also work in your installed Google Chrome, with the accounts you sign in to
            there. VENATOR never copies or logs your passwords or cookies.
          </T>
        }
        control={
          <Switch
            checked={settings.enableAgentChromeControl}
            disabled={locked}
            aria-label={gt`Your Chrome`}
            onCheckedChange={(checked) =>
              updateSettings({ enableAgentChromeControl: Boolean(checked) })
            }
          />
        }
      />
      <CapabilityRow
        icon={<ShieldCheckIcon className="size-4" />}
        title={gt`Permissions`}
        description={
          <T>
            New threads run in Full access: agents edit files and run commands without asking. Pick
            Supervised or Auto from the composer for any thread, or change the default in Settings.
          </T>
        }
      />
    </>
  );
}
