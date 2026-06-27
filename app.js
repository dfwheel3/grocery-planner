// Grocery Planner — recipe search (TheMealDB) + per-day shopping list (localStorage)

const API_BASE = "https://www.themealdb.com/api/json/v1/1";
const LIST_KEY_PREFIX = "grocery-list:";

const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const searchStatus = document.getElementById("search-status");
const resultsEl = document.getElementById("results");
const resultControls = document.getElementById("result-controls");
const filterAllBtn = document.getElementById("filter-all");
const filterEasyBtn = document.getElementById("filter-easy");
const sortSelect = document.getElementById("sort-select");
let easyOnly = false;

const datePicker = document.getElementById("date-picker");
const shoppingListEl = document.getElementById("shopping-list");
const manualAddForm = document.getElementById("manual-add-form");
const manualAddInput = document.getElementById("manual-add-input");
const clearCheckedBtn = document.getElementById("clear-checked");
const clearAllBtn = document.getElementById("clear-all");

const modalBackdrop = document.getElementById("modal-backdrop");
const modalContent = document.getElementById("modal-content");
const modalClose = document.getElementById("modal-close");

function todayISO() {
  const d = new Date();
  const offset = d.getTimezoneOffset();
  const local = new Date(d.getTime() - offset * 60000);
  return local.toISOString().slice(0, 10);
}

function normalizeName(name) {
  return name.trim().toLowerCase();
}

function listKey(date) {
  return LIST_KEY_PREFIX + date;
}

function loadList(date) {
  try {
    const raw = localStorage.getItem(listKey(date));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveList(date, items) {
  localStorage.setItem(listKey(date), JSON.stringify(items));
}

// ---------- Recipe search ----------
//
// TheMealDB's filter-by-ingredient only matches one exact ingredient name, which
// caps results around 12-19 for a typical search. To surface more options we:
//  1. Look up every ingredient/category/area name that relates to the query
//     (e.g. "chicken" -> Chicken, Chicken Breast, Chicken Thighs, Chicken Wings, ...)
//  2. Query filter.php for all of those plus a recipe-name search, in parallel
//  3. Merge + dedupe by recipe id
// "Easy" is a derived signal (TheMealDB has no difficulty field): a recipe counts
// as easy if it has few ingredients and short instructions.

const SYNONYMS = {
  eggplant: ["aubergine"],
  "bell pepper": ["pepper"],
  "powdered sugar": ["icing sugar"],
};

const MAX_INGREDIENT_MATCHES = 10;
const MAX_CATEGORY_MATCHES = 3;
const MAX_AREA_MATCHES = 4;
const MAX_CANDIDATES = 50;
const EASY_MAX_INGREDIENTS = 9;
const EASY_MAX_WORDS = 180;

let metadataPromise = null;
const recipeDetailCache = new Map();
let lastResults = [];

function loadMetadata() {
  if (!metadataPromise) {
    metadataPromise = Promise.all([
      fetch(`${API_BASE}/list.php?i=list`).then((r) => r.json()),
      fetch(`${API_BASE}/list.php?c=list`).then((r) => r.json()),
      fetch(`${API_BASE}/list.php?a=list`).then((r) => r.json()),
    ]).then(([ing, cat, area]) => ({
      ingredients: ing.meals.map((m) => m.strIngredient),
      categories: cat.meals.map((m) => m.strCategory),
      areas: area.meals.map((m) => m.strArea),
    }));
  }
  return metadataPromise;
}

function matchTerms(names, terms, cap) {
  return names
    .filter((name) => {
      const n = name.toLowerCase();
      return terms.some((t) => n.includes(t) || t.includes(n));
    })
    .slice(0, cap);
}

async function fetchRecipeDetail(id) {
  const res = await fetch(`${API_BASE}/lookup.php?i=${encodeURIComponent(id)}`);
  const data = await res.json();
  return data.meals ? data.meals[0] : null;
}

function extractIngredients(meal) {
  const items = [];
  for (let i = 1; i <= 20; i++) {
    const name = meal[`strIngredient${i}`];
    const measure = meal[`strMeasure${i}`];
    if (name && name.trim()) {
      items.push({ name: name.trim(), measure: (measure || "").trim() });
    }
  }
  return items;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// TheMealDB's strInstructions is free text — usually newline-separated steps,
// sometimes one long paragraph. Turn it into a clean numbered list.
function renderInstructions(text) {
  if (!text || !text.trim()) {
    return '<p class="empty-msg">No step-by-step instructions provided for this recipe.</p>';
  }
  let steps = text.split(/\r?\n+/).map((s) => s.trim()).filter(Boolean);
  // If it came as one block, split into sentences as a fallback.
  if (steps.length <= 1) {
    steps = text
      .replace(/([.!?])\s+(?=[A-Z0-9])/g, "$1\n")
      .split(/\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  // Strip any "STEP 1" / "1." prefixes the source already included.
  steps = steps.map((s) => s.replace(/^(step\s*\d+[:.)]?\s*|\d+[.)]\s*)/i, "").trim()).filter(Boolean);
  return `<ol class="steps">${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>`;
}

async function searchRecipes(query) {
  const normalized = normalizeName(query);
  searchStatus.textContent = "Searching…";
  resultsEl.innerHTML = "";
  resultControls.classList.add("hidden");
  lastResults = [];

  try {
    const meta = await loadMetadata();
    const terms = [normalized, ...(SYNONYMS[normalized] || [])];

    const ingredientMatches = matchTerms(meta.ingredients, terms, MAX_INGREDIENT_MATCHES);
    const categoryMatches = matchTerms(meta.categories, terms, MAX_CATEGORY_MATCHES);
    const areaMatches = matchTerms(meta.areas, terms, MAX_AREA_MATCHES);

    const fetches = [
      fetch(`${API_BASE}/search.php?s=${encodeURIComponent(query)}`).then((r) => r.json()).then((d) => d.meals || []),
      ...ingredientMatches.map((name) =>
        fetch(`${API_BASE}/filter.php?i=${encodeURIComponent(name)}`).then((r) => r.json()).then((d) => d.meals || [])
      ),
      ...categoryMatches.map((name) =>
        fetch(`${API_BASE}/filter.php?c=${encodeURIComponent(name)}`).then((r) => r.json()).then((d) => d.meals || [])
      ),
      ...areaMatches.map((name) =>
        fetch(`${API_BASE}/filter.php?a=${encodeURIComponent(name)}`).then((r) => r.json()).then((d) => d.meals || [])
      ),
    ];

    const resultArrays = await Promise.all(fetches);
    const merged = new Map();
    for (const arr of resultArrays) {
      for (const meal of arr) {
        if (!merged.has(meal.idMeal)) merged.set(meal.idMeal, meal);
      }
    }

    if (merged.size === 0) {
      searchStatus.textContent = `No recipes found for "${query}". Try a different ingredient.`;
      return;
    }

    const candidates = [...merged.values()].slice(0, MAX_CANDIDATES);
    searchStatus.textContent = `Found ${merged.size} recipe${merged.size === 1 ? "" : "s"} — loading details for ${candidates.length}…`;

    const details = await Promise.all(
      candidates.map(async (meal) => {
        if (recipeDetailCache.has(meal.idMeal)) return recipeDetailCache.get(meal.idMeal);
        const full = await fetchRecipeDetail(meal.idMeal);
        if (full) recipeDetailCache.set(meal.idMeal, full);
        return full;
      })
    );

    lastResults = details.filter(Boolean).map((meal) => {
      const ingCount = extractIngredients(meal).length;
      const words = (meal.strInstructions || "").trim().split(/\s+/).filter(Boolean).length;
      return {
        id: meal.idMeal,
        name: meal.strMeal,
        thumb: meal.strMealThumb,
        ingCount,
        easyScore: ingCount + words / 15,
        isEasy: ingCount <= EASY_MAX_INGREDIENTS && words <= EASY_MAX_WORDS,
      };
    });

    const easyCount = lastResults.filter((r) => r.isEasy).length;
    searchStatus.textContent = `${lastResults.length} recipe${lastResults.length === 1 ? "" : "s"} found — tap one for ingredients.`;
    filterAllBtn.textContent = `All (${lastResults.length})`;
    filterEasyBtn.innerHTML = `⚡ Quick &amp; easy (${easyCount})`;
    resultControls.classList.remove("hidden");
    renderResults();
  } catch (err) {
    console.error(err);
    searchStatus.textContent = "Couldn't reach the recipe service. Check your connection and try again.";
  }
}

function renderResults() {
  let items = [...lastResults];
  if (easyOnly) items = items.filter((r) => r.isEasy);
  if (sortSelect.value === "easiest") items = items.sort((a, b) => a.easyScore - b.easyScore);

  resultsEl.innerHTML = "";
  if (items.length === 0) {
    resultsEl.innerHTML = `<p class="empty-msg">No quick &amp; easy recipes in this batch — tap "All" to see everything.</p>`;
    return;
  }
  for (const item of items) {
    const card = document.createElement("button");
    card.className = item.isEasy ? "recipe-card easy" : "recipe-card";
    card.type = "button";
    card.innerHTML = `
      <div class="thumb-wrap">
        <img src="${item.thumb}/preview" alt="${item.name}" loading="lazy" />
        ${item.isEasy ? '<span class="easy-badge">⚡ Easy</span>' : ""}
      </div>
      <div class="name">${item.name}</div>
      <div class="ing-count">${item.ingCount} ingredients</div>
    `;
    card.addEventListener("click", () => openRecipeModal(item.id));
    resultsEl.appendChild(card);
  }
}

function setEasyOnly(value) {
  easyOnly = value;
  filterAllBtn.classList.toggle("active", !easyOnly);
  filterEasyBtn.classList.toggle("active", easyOnly);
  renderResults();
}

filterAllBtn.addEventListener("click", () => setEasyOnly(false));
filterEasyBtn.addEventListener("click", () => setEasyOnly(true));
sortSelect.addEventListener("change", renderResults);

async function openRecipeModal(id) {
  modalContent.innerHTML = "<p>Loading…</p>";
  modalBackdrop.classList.remove("hidden");
  let meal = recipeDetailCache.get(id);
  if (!meal) {
    meal = await fetchRecipeDetail(id);
    if (meal) recipeDetailCache.set(id, meal);
  }
  if (!meal) {
    modalContent.innerHTML = "<p>Couldn't load this recipe.</p>";
    return;
  }
  const ingredients = extractIngredients(meal);
  const meta = [meal.strCategory, meal.strArea].filter(Boolean).join(" · ");
  const links = [];
  if (meal.strYoutube) {
    links.push(`<a class="recipe-link" href="${escapeHtml(meal.strYoutube)}" target="_blank" rel="noopener">▶ Watch the video</a>`);
  }
  if (meal.strSource) {
    links.push(`<a class="recipe-link" href="${escapeHtml(meal.strSource)}" target="_blank" rel="noopener">View original recipe</a>`);
  }
  modalContent.innerHTML = `
    <h3>${escapeHtml(meal.strMeal)}</h3>
    ${meta ? `<p class="meal-meta">${escapeHtml(meta)}</p>` : ""}
    <img src="${meal.strMealThumb}/preview" alt="${escapeHtml(meal.strMeal)}" />
    <h4>Ingredients</h4>
    <ul>
      ${ingredients.map((ing) => `<li>${ing.measure ? `${escapeHtml(ing.measure)} ` : ""}${escapeHtml(ing.name)}</li>`).join("")}
    </ul>
    <button class="add-to-list-btn" type="button">Add ingredients to today's list</button>
    <h4>How to make it</h4>
    ${renderInstructions(meal.strInstructions)}
    ${links.length ? `<div class="recipe-links">${links.join("")}</div>` : ""}
  `;
  modalContent.querySelector(".add-to-list-btn").addEventListener("click", () => {
    addRecipeToList(meal.strMeal, ingredients);
    closeModal();
  });
}

function closeModal() {
  modalBackdrop.classList.add("hidden");
  modalContent.innerHTML = "";
}

modalClose.addEventListener("click", closeModal);
modalBackdrop.addEventListener("click", (e) => {
  if (e.target === modalBackdrop) closeModal();
});

// ---------- Shopping list ----------

let currentDate = todayISO();

function addRecipeToList(recipeName, ingredients) {
  const items = loadList(currentDate);
  for (const ing of ingredients) {
    const key = normalizeName(ing.name);
    const detail = ing.measure ? `${ing.measure} — ${recipeName}` : recipeName;
    const existing = items.find((it) => it.key === key);
    if (existing) {
      if (!existing.details.includes(detail)) existing.details.push(detail);
    } else {
      items.push({
        id: `${key}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        key,
        name: ing.name,
        details: detail ? [detail] : [],
        checked: false,
      });
    }
  }
  saveList(currentDate, items);
  renderShoppingList();
}

function addManualItem(text) {
  const trimmed = text.trim();
  if (!trimmed) return;
  const items = loadList(currentDate);
  const key = normalizeName(trimmed);
  const existing = items.find((it) => it.key === key);
  if (existing) {
    existing.checked = false;
  } else {
    items.push({
      id: `${key}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      key,
      name: trimmed,
      details: [],
      checked: false,
    });
  }
  saveList(currentDate, items);
  renderShoppingList();
}

function toggleChecked(id) {
  const items = loadList(currentDate);
  const item = items.find((it) => it.id === id);
  if (item) item.checked = !item.checked;
  saveList(currentDate, items);
  renderShoppingList();
}

function removeItem(id) {
  const items = loadList(currentDate).filter((it) => it.id !== id);
  saveList(currentDate, items);
  renderShoppingList();
}

function clearChecked() {
  const items = loadList(currentDate).filter((it) => !it.checked);
  saveList(currentDate, items);
  renderShoppingList();
}

function clearAll() {
  if (!confirm(`Clear the entire list for ${currentDate}?`)) return;
  saveList(currentDate, []);
  renderShoppingList();
}

function renderShoppingList() {
  const items = loadList(currentDate);
  shoppingListEl.innerHTML = "";

  if (items.length === 0) {
    shoppingListEl.innerHTML = `<li class="empty-msg" style="border:none;background:none;">No items yet for this day — search a recipe above or add one below.</li>`;
    return;
  }

  // unchecked first, then checked
  const sorted = [...items].sort((a, b) => Number(a.checked) - Number(b.checked));

  for (const item of sorted) {
    const li = document.createElement("li");
    li.className = item.checked ? "checked" : "";
    li.innerHTML = `
      <input type="checkbox" ${item.checked ? "checked" : ""} />
      <span class="item-text">
        <span class="item-name">${item.name}</span>
        ${item.details.map((d) => `<span class="item-detail">${d}</span>`).join("")}
      </span>
      <button type="button" class="remove-item" aria-label="Remove">&times;</button>
    `;
    li.querySelector("input[type=checkbox]").addEventListener("change", () => toggleChecked(item.id));
    li.querySelector(".remove-item").addEventListener("click", () => removeItem(item.id));
    shoppingListEl.appendChild(li);
  }
}

// ---------- Wiring ----------

searchForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const query = searchInput.value.trim();
  if (query) searchRecipes(query);
});

manualAddForm.addEventListener("submit", (e) => {
  e.preventDefault();
  addManualItem(manualAddInput.value);
  manualAddInput.value = "";
  manualAddInput.focus();
});

clearCheckedBtn.addEventListener("click", clearChecked);
clearAllBtn.addEventListener("click", clearAll);

datePicker.addEventListener("change", () => {
  currentDate = datePicker.value || todayISO();
  renderShoppingList();
});

datePicker.value = currentDate;
renderShoppingList();
