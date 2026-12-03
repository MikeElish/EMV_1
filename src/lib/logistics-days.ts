export function logisticsDaysFromSettings(
  settings: { country: string; city: string; days: number }[],
  country: string | null | undefined,
  city: string | null | undefined
): number {
  if (!country) return 0;
  const exact = settings.find((s) => s.country === country && s.city === city);
  if (exact) return exact.days;
  const wildcard = settings.find((s) => s.country === country && s.city === "*");
  return wildcard?.days ?? 0;
}
