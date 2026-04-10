"""
Fake News Detection using RoBERTa (Inference Only Version)

- Loads pretrained RoBERTa
- Loads LIAR dataset
- Runs prediction WITHOUT training
"""

import numpy as np
from datasets import load_dataset
from transformers import (
    RobertaTokenizer,
    RobertaForSequenceClassification,
    TrainingArguments,
    Trainer,
)
from sklearn.metrics import classification_report

# -------------------------------
# CONFIGURATION
# -------------------------------

MODEL_NAME = "roberta-base"
MAX_LENGTH = 128   # smaller → faster on CPU
BATCH_SIZE = 8

# Label mapping (Fake vs Real)
LIAR_LABEL_MAP = {
    "pants-fire": 0,
    "false": 0,
    "barely-true": 0,
    "half-true": 1,
    "mostly-true": 1,
    "true": 1,
}

# -------------------------------
# DATA PREPARATION
# -------------------------------

def binarize_label(example):
    """
    Convert LIAR dataset labels into binary:
    Fake (0) vs Real (1)
    """
    label_str = example["label"]

    if isinstance(label_str, int):
        example["binary_label"] = 0 if label_str <= 1 else 1
    else:
        example["binary_label"] = LIAR_LABEL_MAP.get(label_str, 0)

    return example


def load_and_prepare_data():
    """
    Load LIAR dataset and preprocess labels
    """
    print("Loading LIAR dataset...")
    
    dataset = load_dataset("liar", trust_remote_code=True)

    # Convert labels to binary
    dataset = dataset.map(binarize_label)

    print(f"Train: {len(dataset['train'])} | Val: {len(dataset['validation'])} | Test: {len(dataset['test'])}")
    
    return dataset


def tokenize_data(dataset, tokenizer):
    """
    Convert text into tokens for RoBERTa
    """
    def tokenize(example):
        return tokenizer(
            example["statement"],
            truncation=True,
            padding="max_length",
            max_length=MAX_LENGTH,
        )

    tokenized = dataset.map(tokenize, batched=True)

    # Rename label column to 'labels' (required by Trainer)
    tokenized = tokenized.rename_column("binary_label", "labels")

    # Convert to PyTorch tensors
    tokenized.set_format(
        type="torch",
        columns=["input_ids", "attention_mask", "labels"]
    )

    return tokenized


# -------------------------------
# MAIN FUNCTION
# -------------------------------

def run_inference():
    """
    Run model WITHOUT training (fast + interview-friendly)
    """

    print(f"Loading tokenizer and model: {MODEL_NAME}")

    # Load pretrained tokenizer + model
    tokenizer = RobertaTokenizer.from_pretrained(MODEL_NAME)
    model = RobertaForSequenceClassification.from_pretrained(
        MODEL_NAME, num_labels=2
    )

    # Load dataset
    dataset = load_and_prepare_data()

    # Tokenize dataset
    tokenized = tokenize_data(dataset, tokenizer)

    # Minimal args required by Trainer
    training_args = TrainingArguments(
        output_dir="./temp",
        per_device_eval_batch_size=BATCH_SIZE,
        report_to="none",
    )

    # Create Trainer (no training)
    trainer = Trainer(
        model=model,
        args=training_args,
    )

    print("\nRunning inference without training...\n")

    # Run prediction
    preds_output = trainer.predict(tokenized["test"])

    preds = np.argmax(preds_output.predictions, axis=-1)

    # ✅ FIXED LABEL EXTRACTION
    labels = list(tokenized["test"]["labels"])

    # Print results
    print("Classification Report:\n")
    print(classification_report(labels, preds, target_names=["Fake", "Real"]))


# -------------------------------
# ENTRY POINT
# -------------------------------

if __name__ == "__main__":
    run_inference()