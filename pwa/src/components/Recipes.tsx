import { useCallback, useEffect, useState } from "react";
import { fetchRecipes } from "../github";
import type { SavedRecipe } from "../types";
import { Markdown, Recipe, SOURCE_LABEL } from "./MealPlan";
import shared from "./MealPlan.module.css";
import styles from "./Kitchen.module.css";

function matches(r: SavedRecipe, query: string): boolean {
  const text = [r.title, r.description, r.protein, r.cuisine, ...(r.tags ?? []), ...r.ingredients.map((i) => i.name)].join("\n");
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.toLowerCase().includes(word));
}

function RecipeCard({ recipe }: { recipe: SavedRecipe }) {
  const [open, setOpen] = useState(false);
  const meta = [
    recipe.protein,
    recipe.cuisine,
    recipe.active_time && `${recipe.active_time} active`,
    recipe.total_time && `${recipe.total_time} total`,
  ]
    .filter(Boolean)
    .join(" · ");
  const { source } = recipe;
  return (
    <div className={shared.card}>
      <div className={shared.mealTitle}>
        {recipe.favourite && <span className={styles.star} title="Favourite" role="img" aria-label="Favourite">★ </span>}
        {recipe.title}
      </div>
      {meta && <div className={shared.meta}>{meta}</div>}
      {recipe.season && <div className={shared.meta}>Season: {recipe.season}</div>}
      {recipe.description && <p className={shared.description}>{recipe.description}</p>}
      <button className={shared.linkBtn} onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "Hide recipe" : "Show recipe"}
      </button>
      {open && (
        <>
          <Recipe meal={recipe} />
          {recipe.notes && (
            <>
              <div className={shared.recipeLabel}>Notes</div>
              <Markdown text={recipe.notes} />
            </>
          )}
          {source?.url && (
            <div className={shared.meta}>
              Source:{" "}
              <a href={source.url} target="_blank" rel="noreferrer">{source.label ?? SOURCE_LABEL[source.type]}</a>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function Recipes({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const [recipes, setRecipes] = useState<SavedRecipe[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRecipes(await fetchRecipes());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load recipes");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const shown = recipes?.filter((r) => matches(r, query.trim())) ?? [];

  return (
    <div className={shared.container}>
      <header className={shared.header}>
        <div className={shared.titleRow}>
          <button className={shared.hamburger} onClick={onToggleSidebar} title="Menu">☰</button>
          <h2 className={shared.title}>Recipes</h2>
        </div>
        <div className={shared.actions}>
          <button className={shared.iconBtn} onClick={load} disabled={loading} title={loading ? "Refreshing…" : "Refresh"}>↺</button>
        </div>
      </header>
      {error && <div className={shared.error} role="alert">{error}</div>}
      <div className={shared.body}>
        {!recipes && loading && <div className={shared.empty}>Loading...</div>}
        {recipes?.length === 0 && <div className={shared.empty}>No recipes yet. Ask Claude to save one.</div>}
        {!!recipes?.length && (
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, ingredient or tag"
            aria-label="Search recipes"
          />
        )}
        {!!recipes?.length && shown.length === 0 && <div className={shared.empty}>No recipes match.</div>}
        {shown.map((r) => <RecipeCard key={r.slug} recipe={r} />)}
      </div>
    </div>
  );
}
