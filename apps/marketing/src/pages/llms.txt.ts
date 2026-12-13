import type { APIRoute } from "astro";

import { GITHUB_REPOSITORY_URL } from "../lib/site";
import { absoluteUrl, SITE_TAGLINE } from "../lib/seo";

// https://llmstxt.org: a plain index that tells AI agents which repository and links are official.
export const GET: APIRoute = () => {
  const body = `# VENATOR

> ${SITE_TAGLINE}. VENATOR is an open-source fork of T3 Code, maintained by Tarek Mohamed. It runs Claude Code, Codex, OpenCode, and other coding agents from one desktop and web app. It is licensed under its repository's existing license, which includes the upstream T3 Code notices.

The official home of VENATOR is ${GITHUB_REPOSITORY_URL}. VENATOR has no published release or mobile app yet; build it from source using the repository's documentation. Any other website that offers a VENATOR download is not affiliated with the VENATOR project.

## Official links

- [Documentation](${absoluteUrl("/docs")}): the user guide; its own index for agents is ${absoluteUrl("/docs/llms.txt")}
- [Source code](${GITHUB_REPOSITORY_URL}): the open-source repository
- [Releases](${GITHUB_REPOSITORY_URL}/releases): release builds and changelogs, once published

## Policies

- [Security policy](${absoluteUrl("/security-policy")})
- [Privacy policy](${absoluteUrl("/privacy-policy")})
- [Terms of service](${absoluteUrl("/terms-of-service")})
`;
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
