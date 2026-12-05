// Fragments address sections of one fetched document. Paths, queries and case
// can distinguish different resources on the same host.
export function sourceDocument(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    !/^https?:\/\//i.test(value) ||
    /[\s\\]/u.test(value)
  )
    return null;
  try {
    const parsed = new URL(value);
    if (!parsed.hostname || parsed.username || parsed.password) return null;
    parsed.hash = "";
    return parsed.href;
  } catch {
    return null;
  }
}

export function sourceFilter(addresses: readonly string[]) {
  const denied = new Set(addresses.map(sourceDocument));
  return (value: unknown): value is string => {
    const document = sourceDocument(value);
    return !!document && !denied.has(document);
  };
}

export function quarantinedDocuments(
  observations: readonly {
    url: string;
    final_url: string;
    http_status: number | null;
  }[],
) {
  return [
    ...new Set(
      observations.flatMap((entry) =>
        entry.http_status === 404 ? [entry.url, entry.final_url] : [],
      ),
    ),
  ];
}
