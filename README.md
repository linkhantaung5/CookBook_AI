# Testrecipe

This project contains recipe pages.

CookBook is an AI-powered cooking assistant. Users can upload a food/ingredient photo to generate a usable recipe draft, reverse-engineer an existing dish into ingredients + steps, and run nutrition analysis for quick health insights. The recipe page also supports hands-free page turning via hand-gesture long press.

## Project overview
- **AI recipe generation (/make-recipe):** send an image + prompt and get a draft containing dish name, ingredients/amounts, step-by-step instructions, cooking time/heat, and taste/texture notes.
- **Reverse engineering (/analyze-image):** upload a dish photo and let the model infer ingredients + dish name and propose possible cooking steps.
- **Nutrition analysis:** analyze calories/macros (e.g., protein/fat/carbs) from selected recipes or uploaded images.
- **Hands-free recipe browsing:** MediaPipe Hands tracks the index fingertip; hold on the left/right side for 1.5s to turn to previous/next step.
- **Local recipe database & budget flow:** recipes are stored in local JSON and rendered by frontend JS; budget page filters/sorts recipes by cost.

## Architecture
- **Frontend:** HTML/CSS/JS pages (home, make-recipe, reverse, nutrition, budget, recipe viewer).
- **Backend:** Flask REST API; decodes base64 images and calls Gemini (`gemini-2.5-flash`) for generation/analysis.
- **Data:** local JSON files for recipe cards/details; some flows write/read `data.json` for the recipe viewer.

## Dev API (backend)
- `POST /make-recipe` — image + prompt → recipe draft
- `POST /analyze-image` — image (+ optional prompt) → analysis text
- `POST /nutrition-from-ingredients` — image/recipe context → nutrition summary

## Run locally with uv
1. Install Python 3.10+ and [uv](https://github.com/astral-sh/uv):
   ```bash
   uv venv --python 3.12
   ```
2. From the project root, install dependencies (uses `pyproject.toml` / `uv.lock`):
   ```bash
   uv sync
   ```
3. Create `.env` with your Gemini keys (you can use our key, but it may become invalid if overused):
   ```
   GEMINI_API_KEY_REVERSE=your_key
   GEMINI_API_KEY_MAKERECIPE=your_key_or_same_as_above
   ```
4. Start the app:
   ```bash
   uv run python app.py
   ```
   The server runs at http://127.0.0.1:5000/.
5. If MediaPipe errors about `solutions`, ensure the pinned version installs:
   ```bash
   uv pip uninstall mediapipe   # answer y
   uv add "mediapipe==0.10.14"
   uv sync
   ```
## Summary of setup
setup after unzip:
   - Install Python 3.10+ and uv.
   - Run `uv sync`.
   - Add their own `.env` with Gemini keys.
   - Run `uv run python app.py`.