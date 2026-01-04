import os
import json
import base64
import io
import threading
import time
import cv2
import mediapipe as mp
import pyautogui
import win32gui
import win32con
import re

from flask import (
    Flask,
    send_from_directory,
    jsonify,
    request,
    render_template,
)
from flask_cors import CORS
from dotenv import load_dotenv
from PIL import Image
from google import genai
from google.genai import types

# ========= Flask 初始化 =========

# 靜態檔案用專案根目錄，模板也放在根目錄（包含 makerecipe.html）
app = Flask(
    __name__,
    static_folder=".",
    static_url_path="",
    template_folder=".",
)

CORS(app)

JSON_DIR = os.path.join(app.root_path, "json")

# ========= 讀 JSON 工具 =========

def read_json(filename: str):
    path = os.path.join(JSON_DIR, filename)
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)

# ========= Gemini 初始化 =========

load_dotenv()

API_KEY_REVERSE = os.getenv("GEMINI_API_KEY_REVERSE")
API_KEY_MAKERECIPE = os.getenv("GEMINI_API_KEY_MAKERECIPE")

reverse_client = None
makerecipe_client = None

if not API_KEY_REVERSE:
    print("WARNING: GEMINI_API_KEY_REVERSE not set; /analyze-image 將無法使用")
else:
    try:
        reverse_client = genai.Client(api_key=API_KEY_REVERSE)
    except Exception as e:
        print(f"Error initializing reverse Gemini client: {e}")
        reverse_client = None

if not API_KEY_MAKERECIPE:
    print("WARNING: GEMINI_API_KEY_MAKERECIPE not set; /make-recipe 將改用 REVERSE 的 key")
else:
    try:
        makerecipe_client = genai.Client(api_key=API_KEY_MAKERECIPE)
    except Exception as e:
        print(f"Error initializing makerecipe Gemini client: {e}")
        makerecipe_client = None

# 如果 makerecipe_client 沒有，就 fallback 用 reverse_client
if makerecipe_client is None and reverse_client is not None:
    makerecipe_client = reverse_client

# ========= 頁面路由 =========

@app.route("/")
def index():
    return send_from_directory(".", "index.html")


@app.route("/budget")
def budget():
    return send_from_directory(".", "budget.html")


@app.route("/recipe")
def recipe_page():
    return send_from_directory(".", "recipe.html")


@app.route("/reverse")
def reverse_page():
    return send_from_directory(".", "reverse.html")

@app.route("/nutrition")
def nutrition_page():
    return send_from_directory(".", "nutrition.html")

# ========= /make-recipe（圖片 → 食譜 JSON）=========

@app.route("/make-recipe", methods=["POST"])
def make_recipe_api():
    """
    給前端 fetch 使用的 JSON 版 API：
    body: { "base64Image": "data:image/png;base64,...." }

    回傳（新格式，給 makerecipe.html 用）：
    {
        "candidates": [
            {
                "name": "菜名 1",
                "pages": [
                    [ { "step": "食材 1", "narrate": "..." }, ... ],
                    [ { "step": "步驟 1", "narrate": "..." }, ... ]
                ]
            },
            ...
        ],
        "recipe": "...原始文字或 JSON 字串（備用）...",
        "modelUsed": "gemini-2.5-flash"
    }
    """
    # 優先用 makerecipe_client，沒有就 fallback 用 reverse_client
    client = makerecipe_client or reverse_client

    if client is None:
        return jsonify({"error": "Gemini client for make-recipe not initialized."}), 500

    try:
        data = request.get_json(force=True) or {}
        base64_image_data = data.get("base64Image", "")

        if not base64_image_data:
            return jsonify({"error": "base64Image is required"}), 400

        # 去掉 data URL 前綴，例如 "data:image/png;base64,...."
        if "," in base64_image_data:
            _, encoded = base64_image_data.split(",", 1)
        else:
            encoded = base64_image_data

        image_bytes = base64.b64decode(encoded)
        image = Image.open(io.BytesIO(image_bytes))

        # 要求模型輸出固定 JSON 結構
        prompt = """
你是一位擅長家常料理的廚師。
使用者會提供一張照片（冰箱裡的食材或某道料理）。
請根據照片，幫他設計 1~3 道完整可實作的家常菜。

每一道食譜都要包含：
1. 菜名：適合顯示在列表上的簡短名稱，放在 "name"。
2. 食材列表：放在 pages[0]，是一個陣列，每個元素為：
   { "step": "食材 1", "narrate": "番茄 1 顆，雞蛋 2 顆，鹽 1/2 小匙 ..." }
3. 步驟列表：放在 pages[1]，是一個陣列，每個元素為：
   { "step": "步驟 1", "narrate": "將番茄切塊，雞蛋打散加鹽拌勻 ..." }

請使用繁體中文，且務必只輸出一個 JSON 物件，格式嚴格如下：

{
  "candidates": [
    {
      "name": "菜名 1",
      "pages": [
        [
          { "step": "食材 1", "narrate": "..." },
          { "step": "食材 2", "narrate": "..." }
        ],
        [
          { "step": "步驟 1", "narrate": "..." },
          { "step": "步驟 2", "narrate": "..." }
        ]
      ]
    }
  ]
}

重要限制：
- 只能輸出 JSON，不能有任何解說文字、標題、註解或 markdown。
- 不要包在 ```json 或 ``` 裡面。
- "step" 一律用「食材 1、食材 2、步驟 1、步驟 2」這類字串。
- "narrate" 要寫完整的食材說明或步驟描述。
        """.strip()

        model_name = "gemini-2.5-flash"

        # 關鍵：強制模型輸出 application/json
        resp = client.models.generate_content(
            model=model_name,
            contents=[image, prompt],
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
            ),
        )

        raw_text = (resp.text or "").strip()

        # 防呆：如果模型還是包了 ```json ... ```，先把外層拿掉
        if raw_text.startswith("```"):
            raw_text = re.sub(r"^```(json)?", "", raw_text, flags=re.IGNORECASE).strip()
            if raw_text.endswith("```"):
                raw_text = raw_text[:-3].strip()

        candidates = []
        try:
            parsed = json.loads(raw_text)
            if isinstance(parsed, dict) and "candidates" in parsed and isinstance(parsed["candidates"], list):
                candidates = parsed["candidates"]
            else:
                raise ValueError("parsed JSON has no 'candidates' list")
        except Exception as parse_err:
            # 如果 JSON 解析失敗，就退回舊版：用一個簡單的文字食譜包成單一候選
            print(f"[WARN] /make-recipe JSON parse failed: {parse_err}")

            # 預設名稱
            name = "AI 生成食譜"

            # 嘗試從文字中抓「料理名稱」
            try:
                m = re.search(r"\*\*料理名稱[:：]\*\*\s*([^\n]+)", raw_text)
                if not m:
                    m = re.search(r"料理名稱[:：]\s*([^\n]+)", raw_text)
                if m:
                    name = m.group(1).strip().strip("「」『』\"'")
            except Exception:
                pass

            candidates = [
                {
                    "name": name,
                    "pages": [
                        [
                            {
                                "step": "說明",
                                "narrate": raw_text or resp.text
                            }
                        ],
                        []
                    ]
                }
            ]

        return jsonify({
            "candidates": candidates,
            # 保留原始文字（或 JSON 字串），方便前端 fallback / debug
            "recipe": resp.text,
            "modelUsed": model_name,
        })

    except Exception as e:
        print(f"[ERROR] /make-recipe: {e}")
        return jsonify({"error": str(e)}), 500

# ========= JSON API：本專案原本就有的 =========

@app.route("/json/budget-recipes")
def api_budget_recipes():
    return jsonify(read_json("budget-recipes.json"))


@app.route("/json/budget-recipes-details")
def api_budget_recipes_details():
    return jsonify(read_json("budget-recipes-details.json"))


@app.route("/json/data")
def api_data():
    return jsonify(read_json("data.json"))

# ========= Gemini API：影像 → 食材 JSON (/analyze-image) =========
# body: { base64Image: "data:image/png;base64,...", prompt?: "..." }

@app.route("/analyze-image", methods=["POST"])
def analyze_image():
    """
    接收 base64 圖片與 prompt，呼叫 Gemini (REVERSE 模式)，回傳文字結果（給 reverse/gimii 用）。
    """
    if reverse_client is None:
        return jsonify({"error": "Gemini reverse client not initialized."}), 500

    try:
        data = request.json or {}
        base64_image_data = data.get("base64Image", "")
        prompt = data.get("prompt", "Describe this image.")

        if not base64_image_data:
            return jsonify({"error": "base64Image is required"}), 400

        # 去掉 data URL 前綴，例如 "data:image/png;base64,...."
        if "," in base64_image_data:
            _, encoded_data = base64_image_data.split(",", 1)
        else:
            encoded_data = base64_image_data

        image_bytes = base64.b64decode(encoded_data)
        image = Image.open(io.BytesIO(image_bytes))

        model_name = "gemini-2.5-flash"

        resp = reverse_client.models.generate_content(
            model=model_name,
            contents=[image, prompt],
        )

        return jsonify({
            "response": resp.text,
            "modelUsed": model_name
        })

    except Exception as e:
        print(f"[ERROR] /analyze-image: {e}")
        return jsonify({"error": str(e)}), 500

# ========= make-recipe-from-ingredients =========

@app.route("/make-recipe-from-ingredients", methods=["POST"])
def make_recipe_from_ingredients_api():
    """
    反工程一道完成的料理：結合「料理照片」與「食材辨識結果」來生成食譜。

    body:
      {
        "ingredients": ["雞胸肉", "花椰菜", "番茄"],   # 可選：勾選或辨識到的食材陣列
        "ingredientsText": "雞胸肉、花椰菜、番茄",     # 可選：食材文字（若沒給就由陣列組成）
        "base64Image": "data:image/png;base64,...."    # 可選：reverse.html 上傳的那張料理照片
      }

    回傳格式（給前端顯示用）：
    {
      "candidates": [
        {
          "name": "菜名 1",
          "pages": [
            [ { "step": "食材 1", "narrate": "..." }, ... ],
            [ { "step": "步驟 1", "narrate": "..." }, ... ]
          ]
        },
        ...
      ],
      "recipe": "...原始文字/JSON字串（備用）...",
      "modelUsed": "gemini-2.5-flash"
    }
    """
    client = makerecipe_client or reverse_client

    if client is None:
        return jsonify({"error": "Gemini client for make-recipe not initialized."}), 500

    try:
        data = request.get_json(force=True) or {}

        ingredients_list = data.get("ingredients")
        ingredients_text = data.get("ingredientsText")
        base64_image_data = data.get("base64Image", "")

        # 如果前端只給陣列，就自動組成一行文字給 prompt 用
        if ingredients_list and not ingredients_text:
            ingredients_text = "、".join(map(str, ingredients_list or []))

        if not ingredients_text:
            return jsonify({"error": "ingredients 或 ingredientsText 必須至少提供一個"}), 400

        # ========= 反工程用的 Prompt =========
        prompt = f"""
你是一位擅長台式家常料理、專門做料理「反工程」的廚師。
使用者拍了一張已經完成的料理照片，並由影像辨識系統得到下列「主要可食用食材」清單：
{ingredients_text}

請你同時考慮這張照片（外觀、顏色、是否有湯汁、炸/煎/炒/滷的感覺）以及這份食材清單，
幫他設計 1~3 道在家就能完成的家常菜，讓成品盡量接近照片中的料理。

每一道食譜都要包含：
1. 菜名：適合顯示在列表上的簡短名稱，放在 "name"。
2. 食材列表：放在 pages[0]，是一個陣列，每個元素為：
   {{ "step": "食材 1", "narrate": "雞胸肉 200 克、花椰菜 半顆、橄欖油 1 大匙 ..." }}
3. 步驟列表：放在 pages[1]，是一個陣列，每個元素為：
   {{ "step": "步驟 1", "narrate": "將雞胸肉切片並以鹽、胡椒略醃 10 分鐘 ..." }}

請使用繁體中文，且務必只輸出一個 JSON 物件，格式嚴格如下：

{{
  "candidates": [
    {{
      "name": "菜名 1",
      "pages": [
        [
          {{ "step": "食材 1", "narrate": "..." }},
          {{ "step": "食材 2", "narrate": "..." }}
        ],
        [
          {{ "step": "步驟 1", "narrate": "..." }},
          {{ "step": "步驟 2", "narrate": "..." }}
        ]
      ]
    }}
  ]
}}

重要限制：
- 只能輸出 JSON，不能有任何解說文字、標題、註解或 markdown。
- 不要包在 ```json 或 ``` 裡面。
- "step" 一律用「食材 1、食材 2、步驟 1、步驟 2」這類字串。
- "narrate" 要寫完整的食材說明或步驟描述。
        """.strip()

        model_name = "gemini-2.5-flash"

        # ========= 把「圖片 + 文字」一起丟給 Gemini =========
        contents = [prompt]

        if base64_image_data:
            try:
                if "," in base64_image_data:
                    _, encoded_data = base64_image_data.split(",", 1)
                else:
                    encoded_data = base64_image_data

                image_bytes = base64.b64decode(encoded_data)
                image = Image.open(io.BytesIO(image_bytes))

                # 有圖片就讓模型同時看到 image + prompt
                contents = [image, prompt]
            except Exception as img_err:
                print(f"[WARN] /make-recipe-from-ingredients decode image failed: {img_err}")

        resp = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
            ),
        )

        raw_text = (resp.text or "").strip()

        # 防呆：如果模型還是包了 ```json ... ```，先把外層拿掉
        if raw_text.startswith("```"):
            raw_text = re.sub(r"^```(json)?", "", raw_text, flags=re.IGNORECASE).strip()
            if raw_text.endswith("```"):
                raw_text = raw_text[:-3].strip()

        candidates = []
        try:
            parsed = json.loads(raw_text)
            if isinstance(parsed, dict) and isinstance(parsed.get("candidates"), list):
                candidates = parsed["candidates"]
            else:
                raise ValueError("parsed JSON has no 'candidates' list")
        except Exception as parse_err:
            print(f"[WARN] /make-recipe-from-ingredients JSON parse failed: {parse_err}")

            name = "AI 生成食譜"
            try:
                m = re.search(r"\*\*料理名稱[:：]\*\*\s*([^\n]+)", raw_text)
                if not m:
                    m = re.search(r"料理名稱[:：]\s*([^\n]+)", raw_text)
                if m:
                    name = m.group(1).strip().strip("「」『』\"'")
            except Exception:
                pass

            # 解析失敗時：退而求其次，把整段文字塞在「說明」裡
            candidates = [
                {
                    "name": name,
                    "pages": [
                        [
                            {
                                "step": "說明",
                                "narrate": raw_text or resp.text
                            }
                        ],
                        []
                    ]
                }
            ]

        return jsonify({
            "candidates": candidates,
            "recipe": resp.text,
            "modelUsed": model_name,
        })

    except Exception as e:
        print(f"[ERROR] /make-recipe-from-ingredients: {e}")
        return jsonify({"error": str(e)}), 500

# ========= Hand Gesture Control（原 hand.py）=========

class HandSwipeController:
    def __init__(
        self,
        camera_index: int = 0,
        min_detection_confidence: float = 0.7,
        min_tracking_confidence: float = 0.6,
    ):
        self.camera_index = camera_index

        self.mp_drawing = mp.solutions.drawing_utils
        self.mp_hands = mp.solutions.hands

        self.hands = self.mp_hands.Hands(
            static_image_mode=False,
            max_num_hands=1,
            min_detection_confidence=min_detection_confidence,
            min_tracking_confidence=min_tracking_confidence,
        )

        self.side_state = None
        self.side_since = 0.0

        self.TRIGGER_TIME = 1.5
        self.MAX_ALPHA = 0.65

    def process_frame(self, frame):
        frame = cv2.flip(frame, 1)
        h, w, _ = frame.shape

        rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
        results = self.hands.process(rgb)
        now = time.time()

        cv2.line(frame, (w // 2, 0), (w // 2, h), (255, 255, 255), 2)

        if results.multi_hand_landmarks:
            hand_landmarks = results.multi_hand_landmarks[0]
            self.mp_drawing.draw_landmarks(
                frame, hand_landmarks, self.mp_hands.HAND_CONNECTIONS
            )

            index_tip = hand_landmarks.landmark[
                self.mp_hands.HandLandmark.INDEX_FINGER_TIP
            ]
            x_norm = index_tip.x
            side = "left" if x_norm < 0.5 else "right"

            if side != self.side_state:
                self.side_state = side
                self.side_since = now

            elapsed = now - self.side_since

            alpha = min(
                self.MAX_ALPHA,
                max(0.0, (elapsed / self.TRIGGER_TIME) * self.MAX_ALPHA),
            )

            overlay = frame.copy()
            overlay[:] = (0, 0, 255) if side == "left" else (255, 0, 0)
            frame = cv2.addWeighted(overlay, alpha, frame, 1 - alpha, 0)

            cv2.putText(
                frame,
                f"Hold: {elapsed:.2f}s",
                (10, 30),
                cv2.FONT_HERSHEY_SIMPLEX,
                0.7,
                (255, 255, 0),
                2,
            )

            if elapsed >= self.TRIGGER_TIME:
                if side == "right":
                    print("[Hold] RIGHT → press('right')")
                    pyautogui.press("right")
                else:
                    print("[Hold] LEFT → press('left')")
                    pyautogui.press("left")

                self.side_since = now + 9999

        else:
            self.side_state = None

        return frame

    def run(self):
        cap = cv2.VideoCapture(self.camera_index)
        if not cap.isOpened():
            print("❌ Cannot open camera")
            return

        print("🎥 Hand Gesture Control Started")

        try:
            global stop_signal
            while not stop_signal:

                ret, frame = cap.read()
                if not ret:
                    print("❌ Camera read failed")
                    break

                frame = self.process_frame(frame)
                cv2.imshow("Hand Control (MediaPipe)", frame)

                # Always on top
                hwnd = win32gui.FindWindow(None, "Hand Control (MediaPipe)")
                if hwnd != 0:
                    win32gui.SetWindowPos(
                        hwnd,
                        win32con.HWND_TOPMOST,
                        0, 0, 0, 0,
                        win32con.SWP_NOMOVE | win32con.SWP_NOSIZE
                    )

                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break

        finally:
            cap.release()
            cv2.destroyAllWindows()
            self.hands.close()
            stop_signal = False
            print("👋 Hand Gesture Stopped")


# --------- Flask Route: Start Camera ---------
hand_thread = None

@app.route("/start-hand", methods=["POST"])
def start_hand():
    global hand_thread

    # 避免重複啟動
    if hand_thread and hand_thread.is_alive():
        return jsonify({"status": "running"})

    def worker():
        controller = HandSwipeController()
        controller.run()

    hand_thread = threading.Thread(target=worker, daemon=True)
    hand_thread.start()

    return jsonify({"status": "started"})

stop_signal = False

@app.route("/stop-hand", methods=["POST"])
def stop_hand():
    global stop_signal
    stop_signal = True
    return jsonify({"status": "stopped"})

# ========= nutrition =========
@app.route("/nutrition-from-ingredients", methods=["POST"])
def nutrition_from_ingredients_api():
    """
    知道你在吃什麼：根據食材（可選：再加照片）估算營養成分
    body:
      {
        "ingredients": ["雞胸肉", "花椰菜", "番茄"],    # 可選
        "ingredientsText": "雞胸肉、花椰菜、番茄",      # 可選
        "base64Image": "data:image/png;base64,....",    # 可選
        "servings": 2,                                   # 可選（預設 1）
        "dishName": "青醬雞胸沙拉"                        # 可選
      }
    """
    client = makerecipe_client or reverse_client
    if client is None:
        return jsonify({"error": "Gemini client not initialized."}), 500

    try:
        data = request.get_json(force=True) or {}
        ingredients_list = data.get("ingredients")
        ingredients_text = data.get("ingredientsText")
        base64_image_data = data.get("base64Image", "")
        servings = data.get("servings", 1)
        dish_name = data.get("dishName", "")

        # 如果前端只給陣列，就自動組成一行文字給 prompt 用
        if ingredients_list and not ingredients_text:
            ingredients_text = "、".join(map(str, ingredients_list or []))

        if not ingredients_text and not base64_image_data:
            return jsonify({"error": "ingredients/ingredientsText/base64Image 至少提供一個"}), 400

        # servings 防呆
        try:
            servings = int(servings)
            if servings <= 0:
                servings = 1
        except Exception:
            servings = 1

        dish_hint = f"料理名稱：{dish_name}\n" if dish_name else ""

        prompt = f"""
你是營養師與料理分析助手。
使用者會提供「食材清單」（必要時也會提供料理照片）。
請根據食材與常見份量，估算這道料理的營養成分。

{dish_hint}
食材清單：
{ingredients_text if ingredients_text else "（使用者未提供文字食材清單，請你從照片推斷主要食材）"}

請輸出「嚴格 JSON」且只輸出 JSON（不能有任何解說/markdown/註解）。
格式必須完全符合以下結構（欄位都要有；沒有就填 null 或空陣列）：

{{
  "dishName": "（若未知可用 '未命名料理'）",
  "servings": {servings},
  "perServing": {{
    "caloriesKcal": 0,
    "proteinG": 0,
    "fatG": 0,
    "carbsG": 0,
    "fiberG": null,
    "sugarG": null,
    "sodiumMg": null
  }},
  "totals": {{
    "caloriesKcal": 0,
    "proteinG": 0,
    "fatG": 0,
    "carbsG": 0,
    "fiberG": null,
    "sugarG": null,
    "sodiumMg": null
  }},
  "ingredientsBreakdown": [
    {{
      "name": "雞胸肉",
      "amount": "200g（估算）",
      "caloriesKcal": 0,
      "proteinG": null,
      "fatG": null,
      "carbsG": null,
      "notes": "（可空字串）"
    }}
  ],
  "assumptions": [
    "（列出你做了哪些份量/烹調方式假設，例如：使用 1 大匙油、醬料含鈉等）"
  ],
  "warnings": [
    "（例如：估算可能偏差、照片不清楚、調味料未知等）"
  ],
  "confidence": "low|medium|high"
}}

估算規則：
- 若食材份量未知，請用「常見一人份/家用份量」合理推估，並寫進 assumptions。
- 若有照片，請以照片判斷是否油炸/醬汁/奶油/起司等高熱量來源並反映在估算中。
- 回傳的數值務必是數字（kcal, g, mg），不要用文字。
        """.strip()

        model_name = "gemini-2.5-flash"

        # 把「圖片 + 文字」一起丟給 Gemini（如果有圖片）
        contents = [prompt]
        if base64_image_data:
            try:
                if "," in base64_image_data:
                    _, encoded_data = base64_image_data.split(",", 1)
                else:
                    encoded_data = base64_image_data

                image_bytes = base64.b64decode(encoded_data)
                image = Image.open(io.BytesIO(image_bytes))
                contents = [image, prompt]
            except Exception as img_err:
                print(f"[WARN] /nutrition-from-ingredients decode image failed: {img_err}")

        resp = client.models.generate_content(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(
                response_mime_type="application/json",
            ),
        )

        raw_text = (resp.text or "").strip()

        # 防呆：如果模型包了 ```json ... ```，移除外層
        if raw_text.startswith("```"):
            raw_text = re.sub(r"^```(json)?", "", raw_text, flags=re.IGNORECASE).strip()
            if raw_text.endswith("```"):
                raw_text = raw_text[:-3].strip()

        try:
            parsed = json.loads(raw_text)
            return jsonify({
                "nutrition": parsed,
                "modelUsed": model_name
            })
        except Exception as parse_err:
            print(f"[WARN] /nutrition-from-ingredients JSON parse failed: {parse_err}")
            return jsonify({
                "error": "Model returned non-JSON output",
                "raw": resp.text,
                "modelUsed": model_name
            }), 200

    except Exception as e:
        print(f"[ERROR] /nutrition-from-ingredients: {e}")
        return jsonify({"error": str(e)}), 500


# ========= 主程式 =========

if __name__ == "__main__":
    print("Flask server running at http://127.0.0.1:5000/")
    app.run(host="127.0.0.1", port=5000, debug=True)
