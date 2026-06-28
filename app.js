// Grocery Planner — recipe search (Spoonacular via a private proxy) + per-day
// shopping list (localStorage).
//
// Recipes come from Spoonacular, but the app never talks to Spoonacular directly
// and never holds the API key. Instead it calls a small Val Town proxy that keeps
// the key secret and returns clean data:
//   GET PROXY?q=<term>   -> list of recipes (title, image, cook time, #ingredients)
//   GET PROXY?id=<id>    -> one recipe's full ingredients + step-by-step instructions
const PROXY_BASE = "https://dfwheel3--3aeb75ec728f11f18ff91607ee4eb77e.web.val.run";
const LIST_KEY_PREFIX = "grocery-list:";
const SAVED_KEY = "saved-recipes";

const searchForm = document.getElementById("search-form");
const searchInput = document.getElementById("search-input");
const searchStatus = document.getElementById("search-status");
const resultsEl = document.getElementById("results");
const resultControls = document.getElementById("result-controls");
const filterAllBtn = document.getElementById("filter-all");
const filterEasyBtn = document.getElementById("filter-easy");
const sortSelect = document.getElementById("sort-select");
const viewSavedBtn = document.getElementById("view-saved-btn");
const savedCountEl = document.getElementById("saved-count");
let easyOnly = false;
let viewingSaved = false;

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

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

// ---------- Recipe search ----------
//
// "Quick & easy" is derived from the recipe's real cook time and ingredient
// count: a recipe counts if it's quick to make OR has few ingredients.
const EASY_MAX_MINUTES = 35;
const EASY_MAX_INGREDIENTS = 8;

const recipeCache = new Map(); // id -> full recipe (ingredients + steps)
let lastResults = [];

function computeEasy(minutes, ingCount) {
  return (
    (minutes !== null && minutes !== undefined && minutes <= EASY_MAX_MINUTES) ||
    (ingCount > 0 && ingCount <= EASY_MAX_INGREDIENTS)
  );
}

// ---------- Saved recipes (bookmarks) ----------

function loadSaved() {
  try {
    return JSON.parse(localStorage.getItem(SAVED_KEY)) || [];
  } catch {
    return [];
  }
}

function persistSaved(arr) {
  localStorage.setItem(SAVED_KEY, JSON.stringify(arr));
  updateSavedCount();
}

function isSaved(id) {
  return loadSaved().some((r) => String(r.id) === String(id));
}

function toggleSaved(summary) {
  const arr = loadSaved();
  const idx = arr.findIndex((r) => String(r.id) === String(summary.id));
  if (idx >= 0) {
    arr.splice(idx, 1);
  } else {
    arr.unshift({
      id: summary.id,
      title: summary.title,
      image: summary.image,
      minutes: summary.minutes ?? null,
      ingCount: summary.ingCount ?? 0,
      savedAt: Date.now(),
    });
  }
  persistSaved(arr);
}

function updateSavedCount() {
  if (savedCountEl) savedCountEl.textContent = loadSaved().length;
}

function formatTime(min) {
  if (!min || min <= 0) return "";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

async function searchRecipes(query) {
  searchStatus.textContent = "Searching…";
  resultsEl.innerHTML = "";
  resultControls.classList.add("hidden");
  lastResults = [];

  try {
    const res = await fetch(`${PROXY_BASE}/?q=${encodeURIComponent(query)}`);
    const data = await res.json();

    if (data.error) {
      searchStatus.textContent = data.error;
      return;
    }
    const items = data.results || [];
    if (items.length === 0) {
      searchStatus.textContent = `No recipes found for "${query}". Try a different ingredient.`;
      return;
    }

    lastResults = items.map((m) => {
      const minutes = m.readyInMinutes || null;
      const ingCount = m.ingredientCount || 0;
      return {
        id: m.id,
        title: m.title,
        image: m.image,
        minutes,
        servings: m.servings,
        ingCount,
        isEasy: computeEasy(minutes, ingCount),
        easyScore: (minutes || 999) + ingCount * 4,
      };
    });

    const easyCount = lastResults.filter((r) => r.isEasy).length;
    searchStatus.textContent = `${lastResults.length} recipe${lastResults.length === 1 ? "" : "s"} found — tap one for the full recipe.`;
    filterAllBtn.textContent = `All (${lastResults.length})`;
    filterEasyBtn.innerHTML = `⚡ Quick &amp; easy (${easyCount})`;
    resultControls.classList.remove("hidden");
    renderResults();
  } catch (err) {
    console.error(err);
    searchStatus.textContent = "Couldn't reach the recipe service. Check your connection and try again.";
  }
}

function createRecipeCard(item) {
  const card = document.createElement("button");
  card.className = item.isEasy ? "recipe-card easy" : "recipe-card";
  card.type = "button";
  const timeStr = formatTime(item.minutes);
  const detail = `${timeStr ? `⏱ ${timeStr} · ` : ""}${item.ingCount} ingredient${item.ingCount === 1 ? "" : "s"}`;
  const saved = isSaved(item.id);
  card.innerHTML = `
    <div class="thumb-wrap">
      <img src="${item.image}" alt="${escapeHtml(item.title)}" loading="lazy" />
      ${item.isEasy ? '<span class="easy-badge">⚡ Easy</span>' : ""}
      <span class="card-heart ${saved ? "saved" : ""}" role="button" aria-label="Save recipe" title="Save recipe">${saved ? "♥" : "♡"}</span>
    </div>
    <div class="name">${escapeHtml(item.title)}</div>
    <div class="ing-count">${detail}</div>
  `;
  card.addEventListener("click", () => openRecipeModal(item.id));
  const heart = card.querySelector(".card-heart");
  heart.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleSaved(item);
    const nowSaved = isSaved(item.id);
    heart.classList.toggle("saved", nowSaved);
    heart.textContent = nowSaved ? "♥" : "♡";
    // In the saved view, removing a recipe should drop it from the grid.
    if (viewingSaved && !nowSaved) {
      card.remove();
      if (loadSaved().length === 0) showSavedRecipes();
    }
  });
  return card;
}

function renderResults() {
  viewingSaved = false;
  viewSavedBtn.classList.remove("active");
  let items = [...lastResults];
  if (easyOnly) items = items.filter((r) => r.isEasy);
  if (sortSelect.value === "easiest") items = items.sort((a, b) => a.easyScore - b.easyScore);

  resultsEl.innerHTML = "";
  if (items.length === 0) {
    resultsEl.innerHTML = `<p class="empty-msg">No quick &amp; easy recipes in this batch — tap "All" to see everything.</p>`;
    return;
  }
  for (const item of items) resultsEl.appendChild(createRecipeCard(item));
}

function showSavedRecipes() {
  viewingSaved = true;
  viewSavedBtn.classList.add("active");
  resultControls.classList.add("hidden");
  const saved = loadSaved();
  resultsEl.innerHTML = "";
  if (saved.length === 0) {
    searchStatus.textContent = "";
    resultsEl.innerHTML = `<p class="empty-msg">You haven't saved any recipes yet. Tap the ♡ on any recipe (or "Save recipe" inside a recipe) to keep it here.</p>`;
    return;
  }
  searchStatus.textContent = `Your saved recipes (${saved.length}) — tap one to view, or tap ♥ to remove.`;
  for (const r of saved) {
    resultsEl.appendChild(
      createRecipeCard({
        id: r.id,
        title: r.title,
        image: r.image,
        minutes: r.minutes ?? null,
        ingCount: r.ingCount ?? 0,
        isEasy: computeEasy(r.minutes, r.ingCount),
      })
    );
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
viewSavedBtn.addEventListener("click", showSavedRecipes);

function renderSteps(steps) {
  if (!steps || steps.length === 0) {
    return '<p class="empty-msg">No step-by-step instructions provided for this recipe. Use the "View original recipe" link below.</p>';
  }
  return `<ol class="steps">${steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol>`;
}

async function openRecipeModal(id) {
  modalContent.innerHTML = "<p>Loading…</p>";
  modalBackdrop.classList.remove("hidden");

  let recipe = recipeCache.get(id);
  if (!recipe) {
    try {
      const res = await fetch(`${PROXY_BASE}/?id=${encodeURIComponent(id)}`);
      recipe = await res.json();
      if (recipe.error) {
        modalContent.innerHTML = `<p>${escapeHtml(recipe.error)}</p>`;
        return;
      }
      recipeCache.set(id, recipe);
    } catch (err) {
      modalContent.innerHTML = "<p>Couldn't load this recipe. Check your connection and try again.</p>";
      return;
    }
  }

  const ingredients = recipe.ingredients || [];
  const metaParts = [];
  const timeStr = formatTime(recipe.readyInMinutes);
  if (timeStr) metaParts.push(`⏱ ${timeStr}`);
  if (recipe.servings) metaParts.push(`${recipe.servings} serving${recipe.servings === 1 ? "" : "s"}`);
  const meta = metaParts.join(" · ");

  const links = [];
  if (recipe.sourceUrl) {
    links.push(`<a class="recipe-link" href="${escapeHtml(recipe.sourceUrl)}" target="_blank" rel="noopener">View original recipe</a>`);
  }

  const savedNow = isSaved(recipe.id);
  modalContent.innerHTML = `
    <h3>${escapeHtml(recipe.title)}</h3>
    ${meta ? `<p class="meal-meta">${meta}</p>` : ""}
    <img src="${recipe.image}" alt="${escapeHtml(recipe.title)}" />
    <button class="save-recipe-btn ${savedNow ? "saved" : ""}" type="button">${savedNow ? "♥ Saved" : "♥ Save recipe"}</button>
    <h4>Ingredients</h4>
    <ul>
      ${ingredients.map((ing) => `<li>${escapeHtml(ing.original || `${ing.measure} ${ing.name}`.trim())}</li>`).join("")}
    </ul>
    <button class="add-to-list-btn" type="button">Add ingredients to today's list</button>
    <h4>How to make it</h4>
    ${renderSteps(recipe.steps)}
    ${links.length ? `<div class="recipe-links">${links.join("")}</div>` : ""}
  `;
  modalContent.querySelector(".add-to-list-btn").addEventListener("click", () => {
    addRecipeToList(recipe.title, ingredients);
    closeModal();
  });
  const saveBtn = modalContent.querySelector(".save-recipe-btn");
  saveBtn.addEventListener("click", () => {
    toggleSaved({
      id: recipe.id,
      title: recipe.title,
      image: recipe.image,
      minutes: recipe.readyInMinutes ?? null,
      ingCount: (recipe.ingredients || []).length,
    });
    const s = isSaved(recipe.id);
    saveBtn.classList.toggle("saved", s);
    saveBtn.textContent = s ? "♥ Saved" : "♥ Save recipe";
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
    if (!key) continue;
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
        <span class="item-name">${escapeHtml(item.name)}</span>
        ${item.details.map((d) => `<span class="item-detail">${escapeHtml(d)}</span>`).join("")}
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
updateSavedCount();
