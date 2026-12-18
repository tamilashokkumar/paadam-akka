# Paadam Akka — Class 8 Study Buddy

A private, ad-free, mobile-first study companion for Class 8 Tamil Nadu students:
- **Voice & tone:** Softer, gentle **Thanjavur / Delta** spoken Tamil (*caring Akka*)
- **Display script:** **Pure Tanglish** (Latin letters only) with **bold exact English exam keywords**
- **Audio reading:** Uses a separate hidden natural **Tamil script** field (`speechText`) for explanations so Android Text-to-Speech sounds warm and clear, and `en-IN` / `ta-IN` voices for dictation
- **Textbooks:**
  - **Tamil & English:** TN Samacheer Kalvi Class 8 (free official PDFs from [textbookcorp.tn.gov.in](https://www.textbookcorp.tn.gov.in))
  - **Science:** **Collins Science Now 8 (2026 edition)**
  - **Maths & Social:** Collins placeholders — update exact names anytime inside the **Books** tab

---

## Project Layout

```text
study-buddy/
├── app/       Installable PWA frontend (HTML/CSS/ES Modules, zero build step)
├── worker/    Cloudflare Worker (serves app/ + secure Gemini API proxy)
└── books/     Your private textbook folder (gitignored — PDFs/scans stay local)
```

---

## 1. Sourcing & Adding Textbooks

1. **Class 8 Tamil & English:** Download official PDFs from `https://www.textbookcorp.tn.gov.in` into `books/tamil/` and `books/english/`.
2. **Collins Science Now 8 (2026):** Scan **one current chapter at a time** (Adobe Scan / Google Drive Scan / Microsoft Lens, under ~9.5 MB per PDF) into `books/science/`.
3. Inside the app's **Books** tab:
   - Tap **Snap Contents Page** once to auto-fill the chapter dropdown.
   - Tap **Upload Chapter PDF** to store a chapter privately in her phone's IndexedDB.
   - Or skip PDFs for quick doubts and just tap **Snap Page** in the **Doubt** tab!

---

## 2. Quick Setup (Free Tier Gemini + Cloudflare Worker)

1. Get a free **Gemini API key** from Google AI Studio (`https://aistudio.google.com/`).
2. Install dependencies inside `worker/`:
   ```powershell
   cd worker
   npm install
   npm run types
   ```
3. **Test locally on PC & home Wi-Fi:**
   ```powershell
   Copy-Item .dev.vars.example .dev.vars
   # Edit .dev.vars and paste GEMINI_API_KEY (and optional APP_ACCESS_PIN)
   npx wrangler dev --ip 0.0.0.0
   ```
   Open `http://localhost:8787` on PC (or `http://<your-PC-IP>:8787` on her phone on the same Wi-Fi).
   *(Without `GEMINI_API_KEY`, the app runs cleanly in **Demo Mode** so you can preview every screen.)*

4. **Deploy privately to Cloudflare Workers (HTTPS for Android PWA install + camera/mic):**
   ```powershell
   cd worker
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put APP_ACCESS_PIN   # recommended: 4-6 digit family PIN
   npm run deploy
   ```
   Open the printed `https://paadam-akka.<your-subdomain>.workers.dev` URL on her Android Chrome, enter the **Family PIN** once under **Books → Parent & Settings**, then tap **⋮ → Add to Home screen / Install app**.

---

## 3. Security & Privacy Notes

- `GEMINI_API_KEY` stays strictly inside Cloudflare Worker secrets (never in frontend code or phone APKs).
- All textbook files, chat history, and the **Parent Activity Log** stay on the phone itself (`IndexedDB` + `localStorage`).
- `.gitignore` excludes `.dev.vars`, `.env*`, and all PDFs/images inside `books/`.
- **APP_ACCESS_PIN** is verified with constant-time SHA-256 comparison (`crypto.subtle.timingSafeEqual`).
- To change the Gemini model later, edit `GEMINI_MODEL` in `worker/wrangler.jsonc`.

---

## 4. Packaging as a Standalone Android `.apk` Later

Because `app/` is already a standard responsive PWA and your machine has Android `cmdline-tools` / `build-tools` / `jdk-25`, once you've tested the live Worker for a week with your daughter, we can wrap the exact same app into a signed private `.apk` using **Bubblewrap (TWA)** or **Capacitor** with no rewrite needed.
