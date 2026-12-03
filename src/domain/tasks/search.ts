/** Normaliza texto para busca: sem acentos, minúsculas e espaços simples. */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** O título contém o termo? Ignora maiúsculas/minúsculas e acentos. Termo vazio = tudo. */
export function matchesSearch(title: string, query: string): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  return normalizeSearch(title).includes(q);
}
