import yaml from "js-yaml";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { GitHubClient } from "./github";
import { MEALS_DIR, addDays, ingredientSchema, json, parsePlan, sourceSchema, type MealPlan } from "./meals";

// The recipe box (one YAML file per recipe at recipes/{slug}.yaml) and the kitchen
// file (pantry and food preferences at food/kitchen.yaml), in the same repo as the
// tasks and meal plans. The PWA reads recipes and edits the kitchen file directly;
// pwa/src/types.ts mirrors these shapes.

const RECIPES_DIR = "recipes";
const KITCHEN_PATH = "food/kitchen.yaml";

const slugSchema = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase words joined by hyphens")
  .describe("The recipe's id, e.g. 'lemon-herb-baked-salmon'.");

// Ingredients, steps, source and times match a meal in a plan, so a saved recipe
// can be copied straight into one.
const recipeFields = z.object({
  title: z.string().min(1),
  description: z.string().default("").describe("One or two sentences."),
  protein: z.string().optional().describe("Main protein, e.g. 'Salmon' or 'Meatless (cheddar)'."),
  cuisine: z.string().optional(),
  meal_type: z.string().optional().describe("e.g. 'Quick weeknight' or 'Weekend'."),
  season: z.string().optional().describe("When to cook it, if it depends on seasonal produce."),
  serves: z.string().optional().describe("e.g. '4' or '2–3'. The ingredient amounts are for this many."),
  active_time: z.string().optional().describe("Hands-on time, e.g. '~25 min'."),
  total_time: z.string().optional().describe("Start to finish, e.g. '~65 min'."),
  favourite: z.boolean().default(false).describe("true for a meal to repeat regularly."),
  tags: z.array(z.string()).default([]),
  source: sourceSchema.optional().describe("Where the recipe originally came from."),
  ingredients: z.array(ingredientSchema).min(1),
  steps: z.array(z.string()).min(1),
  notes: z.string().default("").describe("Markdown: tips, verdicts, when it was cooked."),
});

export const recipeSchema = recipeFields.extend({
  created: z.string().nullable().default(null),
  updated: z.string().nullable().default(null),
});

export type Recipe = z.infer<typeof recipeSchema>;

const items = z.array(z.string()).default([]);
const cookingFor = z.number().int().min(1).max(30);
export const kitchenSchema = z.object({
  cooking_for: cookingFor.default(4),
  staples: items,
  out_of_stock: items,
  use_soon: items,
  freezer: items,
  cravings: items,
  cuisines: items,
  skip: items,
  notes: items,
});

type Kitchen = z.infer<typeof kitchenSchema>;
const kitchenList = z.enum(["staples", "out_of_stock", "use_soon", "freezer", "cravings", "cuisines", "skip", "notes"]);

const load = (text: string) => yaml.load(text, { schema: yaml.CORE_SCHEMA });

export function serializeRecipe(recipe: Recipe): string {
  return yaml.dump(recipe, { lineWidth: -1, skipInvalid: true });
}

export function makeSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "");
}

const recipePath = (slug: string) => `${RECIPES_DIR}/${slug}.yaml`;

async function readRecipe(gh: GitHubClient, slug: string): Promise<{ recipe: Recipe; sha: string } | null> {
  const file = await gh.readFile(recipePath(slug));
  return file ? { recipe: recipeSchema.parse(load(file.text)), sha: file.sha } : null;
}

// Parse every file in a folder; one malformed file is skipped, not fatal.
async function readAll<T>(gh: GitHubClient, dir: string, parse: (text: string) => T): Promise<{ name: string; value: T }[]> {
  const out: { name: string; value: T }[] = [];
  for (const file of await gh.readDir(dir)) {
    if (!file.name.endsWith(".yaml")) continue;
    try {
      out.push({ name: file.name.slice(0, -".yaml".length), value: parse(file.text) });
    } catch (err) {
      console.warn(`Skipping malformed file ${dir}/${file.name}:`, err);
    }
  }
  return out;
}

async function readKitchen(gh: GitHubClient): Promise<{ kitchen: Kitchen; sha?: string }> {
  const file = await gh.readFile(KITCHEN_PATH);
  return { kitchen: kitchenSchema.parse((file && load(file.text)) ?? {}), sha: file?.sha };
}

// The latest night each saved recipe was planned for, by slug.
function lastPlanned(plans: MealPlan[]): Map<string, string> {
  const latest = new Map<string, string>();
  for (const day of plans.flatMap((p) => p.days)) {
    const source = day.meal?.source;
    // Plans from before recipes moved here point at 'recipes/{slug}' in the label.
    const slug = source?.recipe ?? source?.label?.match(/^recipes\/([a-z0-9-]+)$/)?.[1];
    if (slug && day.date > (latest.get(slug) ?? "")) latest.set(slug, day.date);
  }
  return latest;
}

export function registerKitchenTools(server: McpServer, gh: GitHubClient, today: () => string): void {
  server.registerTool(
    "list_recipes",
    {
      description:
        "List the saved recipes (the user's own recipe box) without their ingredients and steps. " +
        "last_planned is the latest night each one appears in a meal plan. Use get_recipe for the full recipe.",
      inputSchema: {
        query: z.string().optional().describe("Match text in the title, description, protein, cuisine, tags or ingredients."),
        favourites_only: z.boolean().default(false),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ query, favourites_only }) => {
      const [recipes, plans] = await Promise.all([
        readAll(gh, RECIPES_DIR, (t) => recipeSchema.parse(load(t))),
        readAll(gh, MEALS_DIR, parsePlan),
      ]);
      const planned = lastPlanned(plans.map((p) => p.value));
      const q = query?.toLowerCase();
      return json(
        recipes
          .filter(({ value: r }) => !favourites_only || r.favourite)
          .filter(
            ({ value: r }) =>
              !q ||
              [r.title, r.description, r.protein, r.cuisine, ...r.tags, ...r.ingredients.map((i) => i.name)]
                .join("\n")
                .toLowerCase()
                .includes(q)
          )
          .map(({ name, value: { ingredients, steps, notes, source, created, updated, ...summary } }) => ({
            slug: name,
            ...summary,
            last_planned: planned.get(name) ?? null,
          }))
      );
    }
  );

  server.registerTool(
    "get_recipe",
    {
      description:
        "Return one saved recipe in full. Its ingredients and steps have the same shape as a meal in save_meal_plan; " +
        "when planning it, scale the amounts and set the meal's source to { type: 'saved', recipe: slug }.",
      inputSchema: { slug: slugSchema },
      annotations: { readOnlyHint: true },
    },
    async ({ slug }) => {
      const stored = await readRecipe(gh, slug);
      return json(stored ? { slug, ...stored.recipe } : { error: `No recipe '${slug}'` });
    }
  );

  server.registerTool(
    "save_recipe",
    {
      description:
        "Save a recipe to the user's recipe box, or replace an existing one. " +
        "To edit a recipe, get it first and send it back whole with overwrite: true. " +
        "Write steps from published recipes in your own words and keep the link in source.url.",
      inputSchema: {
        recipe: recipeFields,
        slug: slugSchema.optional().describe("Omit for a new recipe to derive it from the title."),
        overwrite: z.boolean().default(false).describe("Must be true to replace a recipe that already exists."),
      },
    },
    async ({ recipe, slug, overwrite }) => {
      const target = slug ?? makeSlug(recipe.title);
      if (!target) return json({ error: "Could not derive a slug from the title; pass one." });
      const existing = await readRecipe(gh, target);
      if (existing && !overwrite) {
        return json({ error: `Recipe '${target}' already exists. Pass overwrite: true to replace it.` });
      }
      const saved: Recipe = { ...recipe, created: existing?.recipe.created ?? today(), updated: today() };
      await gh.writeFile(
        recipePath(target),
        serializeRecipe(saved),
        `${existing ? "Update" : "Add"} recipe: ${recipe.title}`,
        existing?.sha
      );
      return json({ saved: target, title: recipe.title, replaced: !!existing });
    }
  );

  server.registerTool(
    "delete_recipe",
    {
      description: "Permanently delete a saved recipe. Only when the user asks for it.",
      inputSchema: { slug: slugSchema },
      annotations: { destructiveHint: true },
    },
    async ({ slug }) => {
      // Not parsed, so a malformed recipe can be deleted too.
      const file = await gh.readFile(recipePath(slug));
      if (!file) return json({ error: `No recipe '${slug}'` });
      await gh.deleteFile(recipePath(slug), `Delete recipe: ${slug}`, file.sha);
      return json({ deleted: slug });
    }
  );

  server.registerTool(
    "get_kitchen",
    {
      description:
        "Return the pantry and food preferences used for meal planning and shopping. " +
        "cooking_for: how many people each dinner should serve; scale recipes to it. " +
        "staples: always on hand, never buy. out_of_stock: staples to buy this time. use_soon: perishables to work into the plan. " +
        "freezer: stock to use before buying more. cravings: what the user is in the mood for. " +
        "cuisines: cuisines they enjoy. skip: never plan these. notes: general planning preferences.",
      annotations: { readOnlyHint: true },
    },
    async () => json((await readKitchen(gh)).kitchen)
  );

  server.registerTool(
    "update_kitchen",
    {
      description:
        "Set how many people dinners are for, and/or add items to or remove items from one list in the pantry and food preferences. " +
        "See get_kitchen for what each list means.",
      inputSchema: {
        cooking_for: cookingFor.optional().describe("New number of people to cook for."),
        list: kitchenList.optional().describe("The list that add and remove apply to."),
        add: z.array(z.string().trim().min(1)).default([]),
        remove: z.array(z.string().trim().min(1)).default([]).describe("Items to remove, as get_kitchen returns them (case-insensitive)."),
      },
    },
    async ({ cooking_for, list, add, remove }) => {
      if (!list && (add.length || remove.length)) return json({ error: "Say which list to add to or remove from." });
      if (!list && cooking_for === undefined) return json({ error: "Nothing to update." });
      const { kitchen, sha } = await readKitchen(gh);
      const next: Kitchen = { ...kitchen, cooking_for: cooking_for ?? kitchen.cooking_for };
      const not_found: string[] = [];
      if (list) {
        const key = (s: string) => s.trim().toLowerCase();
        const removing = new Set(remove.map(key));
        const had = new Set(kitchen[list].map(key));
        next[list] = kitchen[list].filter((i) => !removing.has(key(i)));
        for (const item of add) if (!next[list].some((i) => key(i) === key(item))) next[list].push(item);
        not_found.push(...remove.filter((i) => !had.has(key(i))));
      }
      if (JSON.stringify(next) !== JSON.stringify(kitchen)) {
        const what = [cooking_for !== undefined && `cooking for ${cooking_for}`, list].filter(Boolean).join(", ");
        await gh.writeFile(KITCHEN_PATH, yaml.dump(next, { lineWidth: -1 }), `Update kitchen: ${what}`, sha);
      }
      return json({
        cooking_for: next.cooking_for,
        ...(list ? { [list]: next[list] } : {}),
        ...(not_found.length ? { not_found } : {}),
      });
    }
  );

  server.registerTool(
    "get_meal_history",
    {
      description: "Return the dinners in recent meal plans, newest week first, without recipes. Use it to avoid repeating meals.",
      inputSchema: { weeks: z.number().int().min(1).max(52).default(4).describe("How many weeks back from today to include.") },
      annotations: { readOnlyHint: true },
    },
    async ({ weeks }) => {
      const since = addDays(today(), -7 * weeks);
      const plans = (await readAll(gh, MEALS_DIR, parsePlan)).map((p) => p.value);
      return json(
        plans
          // A week counts if any of its nights fall in the window.
          .filter((p) => addDays(p.week, 6) >= since)
          .sort((a, b) => b.week.localeCompare(a.week))
          .map((p) => ({
            week: p.week,
            status: p.status,
            dinners: p.days
              .filter((d) => d.meal)
              .map((d) => ({ date: d.date, title: d.meal!.title, protein: d.meal!.protein, source: d.meal!.source })),
          }))
      );
    }
  );
}
