/**
 * Resolve the object path of a Supabase public storage URL, but only when the
 * object lives under `ownedPrefix`.
 *
 * Maps and tokens can point at files this session did not upload: global
 * library assets (`global/...`) and tokens copied from another record. Deleting
 * by "the last N URL segments" removed those shared files too, so callers must
 * prove ownership before they delete.
 */
export const getOwnedStoragePath = (
  bucket: string,
  url: string | null | undefined,
  ownedPrefix: string
): string | null => {
  if (!url) return null;

  const marker = `/object/public/${bucket}/`;
  const markerIndex = url.indexOf(marker);
  if (markerIndex === -1) return null;

  let path: string;
  try {
    path = decodeURIComponent(url.slice(markerIndex + marker.length).split(/[?#]/)[0]);
  } catch {
    return null;
  }

  if (!ownedPrefix || !path.startsWith(ownedPrefix) || path.includes('..')) return null;
  return path.length > ownedPrefix.length ? path : null;
};
