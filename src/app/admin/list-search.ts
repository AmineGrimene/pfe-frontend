function normalize(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

export function searchTerms(query: string): string[] {
  return normalize(query).split(/\s+/).filter(Boolean);
}

export function matchesSearch(terms: string[], text: string): boolean {
  if (!terms.length) return true;
  const normalized = normalize(text);
  return terms.every(term => normalized.includes(term));
}
