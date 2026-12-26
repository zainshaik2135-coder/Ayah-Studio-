// The client's file: from the Nano helper on this PC when its copy is still there (Tools/nano-helper/near.py), else from Backblaze.
export type Links = { source?: string; until?: { toMillis(): number }; near?: { url: string; size: number } | null };
/** The browser may first ask whether the site may reach this computer: so long it may take until the helper answers. */
const ASK_MS = 20_000;
async function willAsk(): Promise<boolean> {
  for (const name of ['loopback-network', 'local-network-access']) try { return (await navigator.permissions.query({ name: name as PermissionName })).state === 'prompt'; } catch { /* a browser that does not know it */ }
  return false;
}
async function fromHelper(n: NonNullable<Links['near']>, wait: number): Promise<Blob | null> {
  if (!/^http:\/\/127\.0\.0\.1:\d+\//.test(n.url)) return null;
  const off = new AbortController(), late = setTimeout(() => off.abort(), wait);
  try {
    const r = await fetch(n.url, { signal: off.signal, cache: 'no-store', credentials: 'omit' });
    clearTimeout(late);
    if (!r.ok) return null;
    const b = await r.blob();
    return b.size === n.size ? b : null;
  } catch { return null; } finally { clearTimeout(late); }
}
export async function clientFile(link: Links | undefined, wait = ASK_MS, asking: () => void = () => {}): Promise<Blob> {
  if (link?.near && await willAsk()) asking();
  const here = link?.near && await fromHelper(link.near, wait);
  if (here) return here;
  if (!link?.source || (link.until && link.until.toMillis() < Date.now())) throw new Error("The client's file cannot be reached now. Start the Nano helper on your PC and try again in a minute. (3 days after approval it is deleted.)");
  const got = await fetch(link.source);
  if (!got.ok) throw new Error("The client's file could not be loaded (" + got.status + ').');
  return got.blob();
}
