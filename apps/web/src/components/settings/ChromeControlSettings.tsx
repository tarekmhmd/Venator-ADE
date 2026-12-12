import { AuthSettingsWriteScope, type EnvironmentId } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { useEnvironmentScope } from "~/state/session";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSettingsScope } from "./SettingsScopeContext";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function ChromeControlSettings({
  environmentId,
}: {
  readonly environmentId: EnvironmentId | null;
}) {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const { scope, connectedEnvironments } = useSettingsScope();
  const projectScope = scope.kind === "project" || scope.kind === "checkout";
  const canWriteSettings = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const locked =
    !canWriteSettings || projectScope || connectedEnvironments.length === 0 || !environmentId;

  const saved = settings.chromeRemoteDebuggingEndpoint;
  const [draft, setDraft] = useState<string | null>(null);
  const endpoint = draft ?? saved;

  return (
    <>
      <SettingsRow
        {...searchableSetting("agent-chrome-control")}
        serverScoped
        settingKeys={["enableAgentChromeControl"]}
        description={gt`Let agents open tabs in your installed Google Chrome, with the accounts you sign in to there. The built-in browser stays separate and has none of your sign-ins. Agents ask for this by opening a tab with the "chrome" profile. Chrome runs with its own VENATOR profile unless you attach one: sign in there once and it stays on this computer. VENATOR never copies or logs cookies or passwords.`}
        control={
          <ScopedSwitch
            settingKeys={["enableAgentChromeControl"]}
            checked={settings.enableAgentChromeControl}
            disabled={locked}
            aria-label={gt`Control installed Google Chrome`}
            onCheckedChange={(checked) =>
              updateSettings({ enableAgentChromeControl: Boolean(checked) })
            }
          />
        }
      />
      <SettingsRow
        {...searchableSetting("chrome-debugging-endpoint")}
        description={gt`Optional. To use your everyday Chrome profile, open chrome://inspect/#remote-debugging in Chrome and allow remote debugging; VENATOR then finds it itself. Or enter a debugging address you started, such as http://127.0.0.1:9222. Only this computer's addresses are accepted.`}
        control={
          <Button
            size="sm"
            variant="outline"
            disabled={locked || draft === null || draft === saved}
            onClick={() => {
              updateSettings({ chromeRemoteDebuggingEndpoint: endpoint.trim() });
              setDraft(null);
            }}
          >
            {gt`Save`}
          </Button>
        }
      >
        <div className="mt-2">
          <Input
            value={endpoint}
            disabled={locked}
            aria-label={gt`Chrome debugging address`}
            placeholder="http://127.0.0.1:9222"
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
      </SettingsRow>
    </>
  );
}
