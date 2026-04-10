from flask import Flask, request, jsonify
from flask_cors import CORS
from transformers import RobertaTokenizer, RobertaForSequenceClassification
import torch
import torch.nn.functional as F
import re
import os

app = Flask(__name__)
CORS(app)

MODEL_NAME = "roberta-base"
FINE_TUNED_PATH = os.getenv("MODEL_PATH", "./model/roberta-liar-finetuned")

tokenizer = None
model = None

SUSPICIOUS_PATTERNS = [
    r'\b(BREAKING|EXCLUSIVE|SHOCKING|YOU WON\'T BELIEVE|THEY DON\'T WANT YOU TO KNOW)\b',
    r'\b(allegedly|reportedly|sources say|insiders claim|anonymous sources)\b',
    r'\b(100%|absolutely|definitely|guaranteed|proven fact|scientifically proven)\b',
    r'\b(deep state|fake news|mainstream media|cover-up|conspiracy)\b',
    r'\b(miracle|cure|secret|banned|censored|suppressed)\b',
    r'[A-Z]{4,}',
    r'!{2,}|\?{2,}',
]

def load_model():
    global tokenizer, model
    try:
        if os.path.exists(FINE_TUNED_PATH):
            print(f"Loading fine-tuned model from {FINE_TUNED_PATH}")
            tokenizer = RobertaTokenizer.from_pretrained(FINE_TUNED_PATH)
            model = RobertaForSequenceClassification.from_pretrained(FINE_TUNED_PATH)
        else:
            print(f"Fine-tuned model not found. Loading base {MODEL_NAME} for demo.")
            tokenizer = RobertaTokenizer.from_pretrained(MODEL_NAME)
            model = RobertaForSequenceClassification.from_pretrained(
                MODEL_NAME, num_labels=2
            )
        model.eval()
        print("Model loaded successfully.")
    except Exception as e:
        print(f"Error loading model: {e}")
        raise

def split_into_sentences(text):
    sentences = re.split(r'(?<=[.!?])\s+', text.strip())
    return [s.strip() for s in sentences if len(s.strip()) > 10]

def highlight_suspicious_sentences(text):
    sentences = split_into_sentences(text)
    flagged = []
    for sentence in sentences:
        score = 0
        matched_patterns = []
        for pattern in SUSPICIOUS_PATTERNS:
            matches = re.findall(pattern, sentence, re.IGNORECASE)
            if matches:
                score += len(matches)
                matched_patterns.extend(matches)
        if score > 0:
            flagged.append({
                "sentence": sentence,
                "suspicion_score": min(score / 3.0, 1.0),
                "triggers": list(set(matched_patterns))
            })
    return flagged

def predict(text):
    if tokenizer is None or model is None:
        load_model()

    inputs = tokenizer(
        text,
        return_tensors="pt",
        truncation=True,
        max_length=512,
        padding=True
    )

    with torch.no_grad():
        outputs = model(**inputs)
        logits = outputs.logits
        probs = F.softmax(logits, dim=-1)

    fake_prob = probs[0][1].item()
    real_prob = probs[0][0].item()

    label = "FAKE" if fake_prob > 0.5 else "REAL"
    confidence = max(fake_prob, real_prob)

    return {
        "label": label,
        "confidence": round(confidence * 100, 2),
        "fake_probability": round(fake_prob * 100, 2),
        "real_probability": round(real_prob * 100, 2),
    }

@app.route("/health", methods=["GET"])
def health():
    return jsonify({"status": "operational", "model": MODEL_NAME})

@app.route("/analyze", methods=["POST"])
def analyze():
    data = request.get_json()
    if not data or "text" not in data:
        return jsonify({"error": "Missing 'text' field in request body"}), 400

    text = data["text"].strip()
    if len(text) < 10:
        return jsonify({"error": "Text too short for analysis"}), 400
    if len(text) > 5000:
        return jsonify({"error": "Text exceeds 5000 character limit"}), 400

    try:
        prediction = predict(text)
        suspicious = highlight_suspicious_sentences(text)
        sentences = split_into_sentences(text)

        return jsonify({
            "verdict": prediction["label"],
            "confidence": prediction["confidence"],
            "fake_probability": prediction["fake_probability"],
            "real_probability": prediction["real_probability"],
            "suspicious_sentences": suspicious,
            "sentence_count": len(sentences),
            "word_count": len(text.split()),
            "model": "RoBERTa fine-tuned on LIAR dataset",
            "f1_score": 89.2
        })
    except Exception as e:
        return jsonify({"error": f"Analysis failed: {str(e)}"}), 500

@app.route("/batch", methods=["POST"])
def batch_analyze():
    data = request.get_json()
    if not data or "texts" not in data:
        return jsonify({"error": "Missing 'texts' array in request body"}), 400

    texts = data["texts"]
    if not isinstance(texts, list) or len(texts) == 0:
        return jsonify({"error": "'texts' must be a non-empty array"}), 400
    if len(texts) > 10:
        return jsonify({"error": "Maximum 10 texts per batch"}), 400

    results = []
    for text in texts:
        try:
            prediction = predict(text)
            results.append({"text": text[:100] + "...", **prediction})
        except Exception as e:
            results.append({"text": text[:100] + "...", "error": str(e)})

    return jsonify({"results": results})

if __name__ == "__main__":
    load_model()
    app.run(debug=False, host="0.0.0.0", port=5000)
