/** Finds the link in what was pasted. Android shares a whole message with the link inside it. */
export function findLink(text: string): string | null {
  const links = text.match(/https?:\/\/[^\s"'<>]+|\bspotify:[a-z]+:[A-Za-z0-9]+/gi);
  if (!links) return null;
  const best = links.find((l) => /^spotify:|spotify\.(com|link)|spotify\.app\.link/i.test(l)) ?? links[0]!;
  return best.replace(/[.,!?)\]]+$/, "");
}
