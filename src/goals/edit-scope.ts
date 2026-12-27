// Match only the standalone restriction used to enable the scoped writer.
export function exclusiveFile(text: string) {
  const clauses = [
    ...text.matchAll(
      /(?:^|[.!?]\s+|\n)\s*(?:edit|modify|update) only [`"']?([a-z0-9_][a-z0-9_.-]*[a-z0-9_-]|[a-z0-9_])[`"']?(?=\.(?:\s|$)|$)/gi,
    ),
  ];
  return clauses.length === 1 ? clauses[0][1] : undefined;
}
