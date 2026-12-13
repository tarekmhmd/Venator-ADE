import { GITHUB_REPOSITORY_URL } from "./site";

// The canonical public origin is supplied at build time, never assumed. Set PUBLIC_SITE_ORIGIN
// (for example https://your-domain.example) to enable absolute URLs, the sitemap and domain-bound
// JSON-LD. When unset, those values are omitted instead of pointing at a domain nobody configured.
function parseSiteOrigin(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  const url = new URL(trimmed);
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("PUBLIC_SITE_ORIGIN must be an http(s) origin.");
  }
  return url.origin;
}

export const SITE_ORIGIN: string | undefined = parseSiteOrigin(
  import.meta.env.PUBLIC_SITE_ORIGIN as string | undefined,
);
export const SITE_NAME = "VENATOR";
export const SITE_TAGLINE = "The open-source control plane for coding agents";

// The canonical set of official properties. Search engines and AI answer engines read `sameAs`
// to tie an entity to its real homes, which is the signal a look-alike domain cannot copy.
export const OFFICIAL_PROFILES = [GITHUB_REPOSITORY_URL] as const;

export type JsonLd = Record<string, unknown>;

const idFor = (fragment: string): string | undefined =>
  SITE_ORIGIN ? `${SITE_ORIGIN}/#${fragment}` : undefined;
const ORGANIZATION_ID = idFor("organization");
const WEBSITE_ID = idFor("website");
const SOFTWARE_ID = idFor("software");

const ref = (id: string | undefined) => (id ? { "@id": id } : undefined);

// Drops undefined members so unset origin values never serialize as "undefined" or relative IDs.
const compact = (node: Record<string, unknown>): JsonLd =>
  Object.fromEntries(Object.entries(node).filter(([, value]) => value !== undefined));

// Relative paths are returned unchanged when no origin is configured; callers that require
// absolute URLs (sitemap, security.txt, JSON-LD) check SITE_ORIGIN first.
export const absoluteUrl = (pathname: string): string =>
  SITE_ORIGIN ? new URL(pathname, SITE_ORIGIN).href : pathname;

export const organizationJsonLd = (): JsonLd =>
  compact({
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: "VENATOR",
    url: SITE_ORIGIN,
    logo: SITE_ORIGIN ? absoluteUrl("/apple-touch-icon.png") : undefined,
    sameAs: ["https://github.com/tarekmhmd"],
  });

export const websiteJsonLd = (): JsonLd =>
  compact({
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    name: SITE_NAME,
    url: SITE_ORIGIN,
    publisher: ref(ORGANIZATION_ID),
  });

export const softwareJsonLd = (description: string): JsonLd =>
  compact({
    "@type": "SoftwareApplication",
    "@id": SOFTWARE_ID,
    name: SITE_NAME,
    description,
    url: SITE_ORIGIN,
    downloadUrl: SITE_ORIGIN ? absoluteUrl("/download") : undefined,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "macOS, Windows, Linux, iOS, Android",
    license: "https://opensource.org/license/mit",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    publisher: ref(ORGANIZATION_ID),
    sameAs: [...OFFICIAL_PROFILES],
  });

export const breadcrumbJsonLd = (items: ReadonlyArray<{ name: string; path: string }>): JsonLd => ({
  "@type": "BreadcrumbList",
  itemListElement: items.map((item, index) =>
    compact({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: SITE_ORIGIN ? absoluteUrl(item.path) : undefined,
    }),
  ),
});

export const jsonLdGraph = (nodes: ReadonlyArray<JsonLd>): string =>
  // `<` is escaped so page text inside the graph can never close the script tag.
  JSON.stringify({ "@context": "https://schema.org", "@graph": nodes }).replace(/</g, "\\u003c");

// Indexable static pages. The 404 (noindex) and the /95 easter egg stay out of the sitemap.
export const STATIC_PAGES = [
  { path: "/", priority: "1.0" },
  { path: "/download", priority: "0.9" },
  { path: "/legal", priority: "0.3" },
  { path: "/privacy-policy", priority: "0.3" },
  { path: "/security-policy", priority: "0.3" },
  { path: "/terms-of-service", priority: "0.3" },
] as const;
