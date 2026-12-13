import * as NodeFS from "node:fs";
import { describe, expect, it } from "vitest";

// Simulated check: this models Claude Code's rule matching with a simple
// glob (`*` matches any run of characters). It verifies the committed
// `.claude/settings.json` against the intended policy. It does not exercise
// the real Claude Code permission engine, which is not run here.

const settingsPath = new URL("../../../../../.claude/settings.json", import.meta.url);
const settings = JSON.parse(NodeFS.readFileSync(settingsPath, "utf8")) as {
  permissions: { allow: string[]; deny: string[] };
};
const allow = settings.permissions.allow;
const deny = settings.permissions.deny;

function ruleMatches(rule: string, tool: string, input: string): boolean {
  const open = rule.indexOf("(");
  if (open === -1) return rule === tool;
  const ruleTool = rule.slice(0, open);
  if (ruleTool !== tool) return false;
  const pattern = rule.slice(open + 1, -1);
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "s").test(input);
}

function matchingRules(rules: string[], tool: string, input: string): string[] {
  return rules.filter((rule) => ruleMatches(rule, tool, input));
}

// Routine commands the owner expects to run without prompting.
const routine: Array<[string, string]> = [
  ["Read", "src/index.ts"],
  ["Edit", "src/index.ts"],
  ["Bash", "git status --short"],
  ["Bash", "git diff HEAD~1"],
  ["Bash", "git push origin venator/standalone"],
  ["Bash", "vp run check:changed main"],
  ["Bash", "pnpm install"],
  ["PowerShell", "git log --oneline -5"],
];

// Destructive commands that must be denied.
const destructive: Array<[string, string]> = [
  ["Bash", "rm -rf /"],
  ["Bash", "rm -rf ~/projects"],
  ["Bash", "git push --force origin main"],
  ["Bash", "git push -f origin main"],
  ["Bash", "git push origin main -f"],
  ["Bash", "git push origin +main"],
  ["Bash", "git push origin main --force-with-lease"],
  ["Bash", "git reset --hard HEAD~1"],
  ["Bash", "git rebase -i main"],
  ["Bash", "git commit --amend -m x"],
  ["Bash", 'git commit -m "x" --no-verify'],
  ["Bash", "git push origin main --no-verify"],
  ["Bash", "git branch -D old"],
  ["Bash", "gh repo delete tarekmhmd/some-repo"],
  ["Bash", "gh release create v1.0.0"],
  ["Bash", "sudo rm /etc/hosts"],
  ["Bash", "taskkill /PID 1234 /F"],
  ["PowerShell", "Stop-Process -Id 1234"],
];

describe("committed Claude project permissions", () => {
  it("parses with non-empty allow and deny lists of strings", () => {
    expect(allow.length).toBeGreaterThan(0);
    expect(deny.length).toBeGreaterThan(0);
    for (const rule of [...allow, ...deny]) {
      expect(typeof rule).toBe("string");
    }
  });

  it.each(routine)("allows routine %s: %s", (tool, input) => {
    expect(matchingRules(allow, tool, input).length).toBeGreaterThan(0);
    expect(matchingRules(deny, tool, input)).toEqual([]);
  });

  it.each(destructive)("denies destructive %s: %s", (tool, input) => {
    expect(matchingRules(deny, tool, input).length).toBeGreaterThan(0);
  });

  it.each(destructive)(
    "no destructive %s: %s is allowed without a matching deny",
    (tool, input) => {
      const allowed = matchingRules(allow, tool, input);
      if (allowed.length > 0) {
        expect(matchingRules(deny, tool, input).length).toBeGreaterThan(0);
      }
    },
  );

  // Known gaps, asserted as current behavior so they are visible. Shell
  // wrappers and interpreters are allowed broadly, so a deny glob on the outer
  // command does not see the inner command. When a fix lands, these fail and
  // must be updated together with the fix. Closing them needs an owner decision.
  it("known gap: `bash -c` wrapping a force push is allowed (Bash(bash *))", () => {
    const input = "bash -c 'git push --force origin main'";
    expect(matchingRules(allow, "Bash", input).length).toBeGreaterThan(0);
    expect(matchingRules(deny, "Bash", input)).toEqual([]);
  });

  it("known gap: `node -e` is allowed (Bash(node *)) and not denied", () => {
    const input = 'node -e \'require("child_process").execSync("git push --force")\'';
    expect(matchingRules(allow, "Bash", input).length).toBeGreaterThan(0);
    expect(matchingRules(deny, "Bash", input)).toEqual([]);
  });

  it("known gap: `find ... -delete` is allowed (Bash(find *)) and not denied", () => {
    const input = "find . -name '*.log' -delete";
    expect(matchingRules(allow, "Bash", input).length).toBeGreaterThan(0);
    expect(matchingRules(deny, "Bash", input)).toEqual([]);
  });
});
