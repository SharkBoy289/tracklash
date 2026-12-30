export interface Prompt {
  id: string;
  text: string;
  pack: "family" | "spicy" | "movies" | "throwback" | "love" | "chaos";
  type: "scenario" | "character" | "mismatch" | "personal" | "constraint" | "mood";
  final: boolean;
}

/** [id, type, text, "final" if it can carry the last round] */
export type Row = readonly [id: string, type: Prompt["type"], text: string, final?: "final"];

export const toPrompts = (pack: Prompt["pack"], rows: readonly Row[]): Prompt[] =>
  rows.map(([id, type, text, final]) => ({ id, text, pack, type, final: final === "final" }));
