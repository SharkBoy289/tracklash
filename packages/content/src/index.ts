import { chaos } from "./chaos.ts";
import { family } from "./family.ts";
import { love } from "./love.ts";
import { movies } from "./movies.ts";
import { toPrompts, type Prompt } from "./prompt.ts";
import { spicy } from "./spicy.ts";
import { throwback } from "./throwback.ts";

export type { Prompt } from "./prompt.ts";

export const prompts: readonly Prompt[] = [
  ...toPrompts("family", family),
  ...toPrompts("spicy", spicy),
  ...toPrompts("movies", movies),
  ...toPrompts("throwback", throwback),
  ...toPrompts("love", love),
  ...toPrompts("chaos", chaos),
];
