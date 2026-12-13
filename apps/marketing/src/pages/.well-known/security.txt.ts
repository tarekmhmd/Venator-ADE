import type { APIRoute } from "astro";

import { GITHUB_REPOSITORY_URL } from "../../lib/site";
import { absoluteUrl, SITE_ORIGIN } from "../../lib/seo";

// RFC 9116 requires an Expires date. Deriving it from the build keeps the file valid as long as
// the site deploys at least once a year.
const ONE_YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export const GET: APIRoute = () => {
  // Reports go through GitHub's private advisory form for the repository, not a mailbox on a domain
  // that this project does not control.
  const body = [
    `Contact: ${GITHUB_REPOSITORY_URL}/security/advisories/new`,
    ...(SITE_ORIGIN
      ? [
          `Policy: ${absoluteUrl("/security-policy")}`,
          `Canonical: ${absoluteUrl("/.well-known/security.txt")}`,
        ]
      : []),
    "Preferred-Languages: en",
    `Expires: ${new Date(Date.now() + ONE_YEAR_MS).toISOString()}`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
};
