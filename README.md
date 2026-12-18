# TruthCheck — AI-Based Fake Media Detection System

Final Year Project — Loganathan S (210523104054), Anto Berfin S M (210523104007), Karan T (210523104047)
Department of Computer Science and Engineering, DMI College of Engineering, Chennai

## How to run in VS Code

1. Install **Node.js** (LTS) from https://nodejs.org — one time only.
2. Unzip this folder and open it in **VS Code** (File → Open Folder).
3. Open the VS Code terminal: **Terminal → New Terminal** (or Ctrl + `).
4. Run:
   ```
   node server.js
   ```
5. Open your browser and go to: **http://localhost:3000**
6. To stop the server, press **Ctrl + C** in the terminal.

No `npm install` needed — the backend uses only built-in Node.js modules.

## Project structure

```
truthcheck-pro/
├── server.js          ← Backend (API + analysis + history storage)
├── history.json       ← Database file (created automatically)
├── public/
│   ├── index.html     ← Frontend pages + navigation
│   ├── style.css      ← Dark theme styling
│   └── app.js         ← Frontend logic + API calls
└── README.md
```

## Backend API

| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | `/api/analyze/text` | Analyze pasted text / forwarded message |
| POST | `/api/analyze/media` | Analyze uploaded image/video/audio metadata |
| GET | `/api/history` | Get all past analyses |
| DELETE | `/api/history/:id` | Delete one history item |
| DELETE | `/api/history` | Clear all history |

## Note

Analysis currently uses a prototype heuristic model (signal-based scoring).
To connect trained ML models later, replace `analyzeText()` / `analyzeMedia()`
in `server.js` with calls to a Python/FastAPI model service
(TF-IDF + Logistic Regression for text, CNN for image/video, spectrogram model for audio).

## Pro UI update
- 3D neural-core hero animation (Three.js) with orbiting Text/Image/Video/Audio nodes
- Light / Dark theme toggle (top-right, saved automatically)
- Glassmorphism cards, 3D tilt hover, scroll-reveal animations, animated score rings
- Note: 3D animation loads Three.js from CDN, so keep internet ON for full effect.

## Backend v2 (2026-12-18) — real-news fix
- Trusted-source dataset (PTI, ANI, Reuters, The Hindu, NDTV, PIB, ISRO, RBI, ministries, Tamil channels...)
- News-style signals (dateline, date, quotes, "officials said") count FOR the text
- Verified-facts dataset (Chandrayaan-3, SpaDeX...) and known-fake patterns dataset
- CAPS acronyms like ISRO/PTI/RBI no longer punished; no-source penalty only for short forwards
- Test: ISRO SpaDeX news = REAL, free ₹10,000 forward = FAKE, vague claim = UNVERIFIED

## Backend v3 (2026-12-18) — Google evidence connected
- Any text/comment you type is checked against LIVE Google News reports
  (keyword search, matching headlines + sources shown as evidence links).
- Optional: Google Fact Check Tools API — copy `.env.example` to `.env`,
  paste a free API key from console.cloud.google.com (enable Fact Check
  Tools API). Fact-check ratings then adjust the score automatically.
- Guardrails: no Google coverage = never REAL (UNVERIFIED instead);
  personal statements ("my college...") = UNVERIFIED, news cannot verify them.
- Needs internet for Google evidence; offline falls back to local analysis.
- Tested: Chandrayaan-3 REAL, TN free bus REAL, free ₹10,000 FAKE,
  NASA aliens claim UNVERIFIED, personal claim UNVERIFIED.
