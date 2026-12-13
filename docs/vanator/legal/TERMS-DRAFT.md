# VENATOR terms (DRAFT — requires owner legal review before publication)

> Status: draft. VENATOR is distributed as source under its existing open-source license. This
> draft explains how that license and the project's documented security model apply to users. It
> is not legal advice and must not be published until the project maintainer has reviewed it.

## Licence

VENATOR's source code is licensed under the license in [LICENSE](../../../LICENSE). That license,
and the original T3 Code copyright and license notices it preserves, govern copying, modification
and redistribution. Nothing in this draft changes those terms.

## No warranty, no service promise

VENATOR is provided as open-source software without warranty of any kind, as stated in the license.
VENATOR does not operate a hosted service that you must accept terms for. Any hosted service
configured by a deployer is governed by that deployer's own terms.

## Full-access agents

Agents you run through VENATOR can read and modify files, run commands, and control the desktop
when you grant those capabilities. The security model in [SECURITY.md](../../../SECURITY.md)
describes these capabilities. You are responsible for the actions you allow, including any
command an agent runs with full access. Use a VM or Windows Sandbox for work you cannot undo.

## Third-party services

VENATOR connects to model providers, MCP servers and other tools you install or enable. Their
terms and privacy practices apply to what you send them. VENATOR does not control them.

## Trademarks

"VENATOR" identifies this fork. The rights to the T3 Code name are not granted by this draft. See
[TRADEMARK.md](../../../TRADEMARK.md).

## Open items for owner review

- Governing law and dispute terms (none are stated here; the owner must decide and confirm).
- Contact address for notices (not supplied; do not publish one until confirmed).
- Whether these terms should be combined with the license or kept as a separate document.
