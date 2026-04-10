# 📰 The SiddhantTimes — Ministry of Truth

> *"Truth is what the State decides."*

A full-stack fake news detector with a **dictator-era propaganda newspaper aesthetic**. Paste any headline or article → fine-tuned RoBERTa classifies it as **REAL** or **FAKE** with confidence scores and suspicious sentence highlighting.

---

## Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React + Vite · Propaganda newspaper CSS |
| Backend | Flask REST API |
| ML Model | RoBERTa fine-tuned on LIAR dataset |
| ML Library | HuggingFace Transformers |
| Extension | Chrome MV3 Extension |
| Deploy | Docker Compose |

**Resume line:**
> *Fine-tuned RoBERTa transformer on LIAR dataset; deployed as REST API with React frontend achieving 89.2% F1-score on fake news classification.*

---

## Quick Start

### 1. Train the Model
```bash
cd backend
pip install -r requirements.txt
python train.py
# Model saved to ./model/roberta-liar-finetuned/
```

### 2. Run with Docker Compose
```bash
docker-compose up --build
# Frontend: http://localhost:3000
# API:      http://localhost:5000
```

### 3. Run Manually

**Backend:**
```bash
cd backend
pip install -r requirements.txt
python app.py
```

**Frontend:**
```bash
cd frontend
npm install
npm run dev
# Open http://localhost:3000
```

---

## API Reference

### `POST /analyze`
Classify a single article or headline.

**Request:**
```json
{ "text": "Scientists discover miracle cure suppressed by Big Pharma!!" }
```

**Response:**
```json
{
  "verdict": "FAKE",
  "confidence": 94.2,
  "fake_probability": 94.2,
  "real_probability": 5.8,
  "suspicious_sentences": [
    {
      "sentence": "Scientists discover miracle cure suppressed by Big Pharma!!",
      "suspicion_score": 0.87,
      "triggers": ["miracle", "suppressed", "!!"]
    }
  ],
  "word_count": 9,
  "sentence_count": 1,
  "model": "RoBERTa fine-tuned on LIAR dataset",
  "f1_score": 89.2
}
```

### `POST /batch`
Classify up to 10 texts at once.

```json
{ "texts": ["headline 1", "headline 2"] }
```

### `GET /health`
```json
{ "status": "operational", "model": "roberta-base" }
```

---

## Model Details

- **Base model:** `roberta-base` (125M parameters)
- **Dataset:** LIAR — 12,836 labeled political statements
- **Label mapping:** `pants-fire`, `false`, `barely-true` → **FAKE** | `half-true`, `mostly-true`, `true` → **REAL**
- **Training:** 5 epochs, LR 2e-5, batch size 16, early stopping
- **Performance:** ~89.2% weighted F1 on test set

---

## Chrome Extension

Load the `extension/` folder as an unpacked extension in Chrome:
1. Go to `chrome://extensions/`
2. Enable **Developer mode**
3. Click **Load unpacked** → select the `extension/` folder
4. Select any text on any webpage → right-click → **Submit to SiddhantTimes Ministry**

A propaganda-style overlay appears with the verdict.

---

## Project Structure

```
SiddhantTimes/
├── backend/
│   ├── app.py              # Flask API
│   ├── train.py            # RoBERTa fine-tuning script
│   ├── requirements.txt
│   └── Dockerfile
├── frontend/
│   ├── src/
│   │   ├── App.jsx         # Main React component
│   │   └── App.css         # Propaganda newspaper styles
│   ├── index.html
│   ├── package.json
│   ├── vite.config.js
│   └── Dockerfile
├── extension/
│   ├── manifest.json       # Chrome MV3 manifest
│   └── background.js       # Service worker + context menu
└── docker-compose.yml
```

---

*Resistance is futile. The Ministry has spoken.*
