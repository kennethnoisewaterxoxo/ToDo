import { useState } from "react";
import { useKitchen } from "../hooks/useKitchen";
import type { Kitchen, KitchenList } from "../types";
import shared from "./MealPlan.module.css";
import styles from "./Kitchen.module.css";

const LISTS: { group: string; lists: { key: KitchenList; title: string; hint: string }[] }[] = [
  {
    group: "This week",
    lists: [
      { key: "use_soon", title: "Use soon", hint: "Perishables to work into the next plan" },
      { key: "freezer", title: "Freezer", hint: "Use these before buying more" },
      { key: "cravings", title: "Cravings", hint: "What you're in the mood for" },
    ],
  },
  {
    group: "Pantry",
    lists: [
      { key: "out_of_stock", title: "Out of stock", hint: "Staples to buy this time" },
      { key: "staples", title: "Always stocked", hint: "Never added to the shopping list" },
    ],
  },
  {
    group: "Preferences",
    lists: [
      { key: "cuisines", title: "Cuisines", hint: "Cuisines you enjoy" },
      { key: "skip", title: "Skip", hint: "Never plan these" },
      { key: "notes", title: "Planning notes", hint: "Anything else the planner should know" },
    ],
  },
];

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function ListEditor({
  title,
  hint,
  items,
  onAdd,
  onRemove,
}: {
  title: string;
  hint: string;
  items: string[];
  onAdd: (item: string) => void;
  onRemove: (item: string) => void;
}) {
  const [text, setText] = useState("");
  return (
    <form
      className={shared.card}
      onSubmit={(e) => {
        e.preventDefault();
        const item = text.trim();
        if (item) onAdd(item);
        setText("");
      }}
    >
      <div className={shared.mealTitle}>{title}</div>
      <div className={shared.meta}>{hint}</div>
      {items.length > 0 && (
        <ul className={styles.chips}>
          {items.map((item) => (
            <li key={item} className={styles.chip}>
              <span>{item}</span>
              <button type="button" onClick={() => onRemove(item)} aria-label={`Remove ${item} from ${title}`}>✕</button>
            </li>
          ))}
        </ul>
      )}
      <div className={styles.addRow}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add…" aria-label={`Add to ${title}`} />
        <button type="submit" className={styles.addBtn} disabled={!text.trim()}>Add</button>
      </div>
    </form>
  );
}

export function Pantry({ onToggleSidebar }: { onToggleSidebar: () => void }) {
  const { kitchen, loading, saving, error, reload, update } = useKitchen();

  function add(key: KitchenList, item: string) {
    update(
      (k: Kitchen) => (k[key].some((i) => same(i, item)) ? k : { ...k, [key]: [...k[key], item] }),
      `Add ${item} to ${key}`
    );
  }

  function remove(key: KitchenList, item: string) {
    update((k: Kitchen) => ({ ...k, [key]: k[key].filter((i) => !same(i, item)) }), `Remove ${item} from ${key}`);
  }

  return (
    <div className={shared.container}>
      <header className={shared.header}>
        <div className={shared.titleRow}>
          <button className={shared.hamburger} onClick={onToggleSidebar} title="Menu">☰</button>
          <h2 className={shared.title}>Pantry</h2>
        </div>
        <div className={shared.actions}>
          {saving && <span className={shared.saving}>Saving…</span>}
          <button className={shared.iconBtn} onClick={reload} disabled={loading} title={loading ? "Refreshing…" : "Refresh"}>↺</button>
        </div>
      </header>
      {error && <div className={shared.error} role="alert">{error}</div>}
      <div className={shared.body}>
        {!kitchen && loading && <div className={shared.empty}>Loading...</div>}
        {kitchen &&
          LISTS.map(({ group, lists }) => (
            <section key={group} className={styles.group}>
              <h3 className={shared.day}>{group}</h3>
              {lists.map(({ key, title, hint }) => (
                <ListEditor
                  key={key}
                  title={title}
                  hint={hint}
                  items={kitchen[key]}
                  onAdd={(item) => add(key, item)}
                  onRemove={(item) => remove(key, item)}
                />
              ))}
            </section>
          ))}
      </div>
    </div>
  );
}
