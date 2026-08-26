/** Проверка `[переменных]` перед Apply (паритет legacy-диалогов, урок №3). */

export function extractVars(text: string): string[] {
  return [...text.matchAll(/\[.*?\]/g)].map((m) => m[0]);
}

export function varsChanged(source: string, candidate: string): boolean {
  const a = extractVars(source).sort();
  const b = extractVars(candidate).sort();
  if (a.length !== b.length) return true;
  return a.some((v, i) => v !== b[i]);
}
