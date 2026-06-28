# Grocery Planner

Search recipes by ingredient (e.g. "chicken", "ground beef"), pick the ones you like, and the app
builds a deduplicated shopping list for the day. No backend, no build step — just static
HTML/CSS/JS.

Recipes come from [Spoonacular](https://spoonacular.com/food-api). The website never holds the API
key: it calls a small [Val Town](https://www.val.town) proxy (`dfwheel3/recipe-api`) that keeps the
`SPOONACULAR_KEY` secret in an environment variable, normalizes the data, and caches results to
protect the daily quota. Each recipe includes a real cook time and step-by-step instructions; the
app flags "quick & easy" recipes (≤35 min or ≤8 ingredients) and can filter/sort by them.

Live site: https://dfwheel3.github.io/grocery-planner/

## Run it

From this folder:

```
node server.js
```

Then open **http://localhost:3000** in your browser.

(No Node? `python -m http.server 3000` works too, then open the same URL.)

## Use it on your phone

1. Make sure your phone is on the same WiFi as this computer.
2. Find this computer's local IP — `server.js` will need it. In PowerShell: `ipconfig` and look
   for "IPv4 Address" (something like `192.168.1.42`).
3. On your phone's browser, go to `http://<that IP>:3000`.

## How it works

- **Find recipe ideas**: type an ingredient/theme and hit Search. Tap a result to see its full
  ingredient list, then "Add ingredients to today's list".
- **Shopping list**: items from recipes are merged and deduped by ingredient name; each item shows
  which recipe(s) and quantity it came from. Check items off as you shop, or add your own items
  manually.
- **Daily lists**: use the date picker to switch days — each day has its own saved list. Lists are
  stored in your browser's localStorage, so they persist across reloads but are local to this
  browser/device only.

## Notes

- All data lives in localStorage — clearing browser data wipes your saved lists.
- No login, no server-side storage — keep it simple for v1.
