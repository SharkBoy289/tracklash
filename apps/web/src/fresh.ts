const code = (page: Document) => page.querySelector('script[type="module"]')?.getAttribute("src");

/** A page that stayed open through an update still runs the old game. True once the server has another version. */
export async function outdated(): Promise<boolean> {
  try {
    const reply = await fetch("/tv", { cache: "no-store" });
    if (!reply.ok) return false;
    const now = code(new DOMParser().parseFromString(await reply.text(), "text/html"));
    return now != null && now !== code(document);
  } catch {
    return false;
  }
}
