// Keys are decimal fractions without the leading "0." or trailing zeros. Binary
// string comparison then gives the same order as the fraction, at any depth.
export function orderBetween(left: string | null, right: string | null): string {
  if (
    (left !== null && !/^[0-9]*[1-9]$/.test(left)) ||
    (right !== null && !/^[0-9]*[1-9]$/.test(right)) ||
    (left !== null && right !== null && left >= right)
  ) {
    throw new RangeError("Invalid fractional bounds");
  }
  const a = left ?? "";
  let upper = right;
  let prefix = "";
  for (let i = 0; ; i++) {
    const low = Number(a[i] ?? 0);
    const high = upper === null ? 10 : Number(upper[i] ?? 0);
    if (high - low > 1) return prefix + Math.floor((high + low) / 2);
    prefix += low;
    if (high > low) upper = null;
  }
}
