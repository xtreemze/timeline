/**
 * Resolve a decorative timeline preview, not a canonical/evidence source.
 * Wikimedia Commons' public Special:FilePath supports width derivatives:
 * https://www.mediawiki.org/wiki/Help:Images_and_other_uploaded_files#Direct_links_from_external_sites
 *
 * Restrict to unsigned HTTPS FilePath JPG/PNG on the exact public host.
 * No general rewrite, image proxy, credentials, or fallback to the original.
 * Readers and media exploration continue to use original MediaRecord.src.
 */
export function timelinePreviewSource(source: string): string {
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return source;
  }
  if (
    url.origin !== "https://commons.wikimedia.org" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !url.pathname.startsWith("/wiki/Special:FilePath/")
  )
    return source;
  const path = url.pathname.slice("/wiki/Special:FilePath/".length);
  let name: string;
  try {
    name = decodeURIComponent(path);
  } catch {
    return source;
  }
  if (
    !name ||
    /[/\\]/u.test(name) ||
    [...name].some((char) => char.charCodeAt(0) < 32) ||
    !/\.(?:jpe?g|png)$/iu.test(name)
  )
    return source;
  url.searchParams.set("width", "128");
  return url.href;
}
