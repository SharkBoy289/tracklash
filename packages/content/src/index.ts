import { family } from "./family.ts";
import { toPrompts, type Prompt } from "./prompt.ts";
import { spicy } from "./spicy.ts";

export type { Prompt } from "./prompt.ts";

export const prompts: readonly Prompt[] = [...toPrompts("family", family), ...toPrompts("spicy", spicy)];
