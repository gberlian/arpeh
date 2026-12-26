const parts = (v: string) => v.split(".").map(Number);
export function older(installed: string, latest: string) {
  const a = parts(installed),
    b = parts(latest);
  for (let i = 0; i < 3; i++)
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  return false;
}
