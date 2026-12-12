/** App update rules. Pure: no React, so they are unit-tested. */

/** True when `installed` is an older x.y.z than `minimum`. Anything unreadable never blocks. */
export function isOlder(installed: string | null | undefined, minimum: string | null | undefined): boolean {
  const parse = (v: string | null | undefined) => {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec((v ?? '').trim());
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  };
  const a = parse(installed);
  const b = parse(minimum);
  if (!a || !b) return false;
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i];
  return false;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "CUE 1.3.3" or, running an update, "CUE 1.3.3 · updated 11 Dec". */
export function versionLine(version: string | null | undefined, updatedAt: Date | null): string {
  const base = `CUE ${version ?? ''}`.trim();
  return updatedAt ? `${base} · updated ${updatedAt.getDate()} ${MONTHS[updatedAt.getMonth()]}` : base;
}
