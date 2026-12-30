# Experiments and reproduction

## How much can a citation help?

A reader can predict the right label while pointing to an unrelated passage. The combined reader increased classification accuracy over the smaller reader, yet its original lead citation matched a gold passage **less** often. This experiment separates the two objectives.

For each of 2,000 verifiable validation queries, compare every annotated passage in the retrieved top three with each unannotated alternative. Queries without both kinds of passage contribute zero comparisons. Fit a shared linear scorer to 3,758 within-query differences and their sign-reversed counterparts. Logistic regression uses C = 0.1 and no intercept. The 42 inputs comprise eight alignment statistics, two retrieval scores, 29 lexical features and three margin features from the compact reader. No FEVER label, claim identifier or page identifier is an inference feature.

| First passage selected by | Annotated first, out of 4,000 | Joint success, out of 6,000 |
|---|---:|---:|
| Frozen NLI margin | 74.825% | 61.70% |
| Hybrid search | 77.625% | 61.73% |
| Compact reader | 84.350% | 65.40% |
| Pairwise ranker | **87.525%** | **66.95%** |

Every row uses the combined reader's original predictions. Joint success requires a correct class and an annotated first passage for supported or refuted claims. Insufficient-evidence claims need only the correct class. We score single-passage annotations. This differs from the official FEVER score.

The ranker recovered 645 citations the NLI margin missed and lost 137 it had found. The net gain of 508/4,000 is 12.70 percentage points. A paired bootstrap with 2,000 resamples, clustered by the first reference page, gives a 95% interval of +11.22 to +14.32 points. The gain over the stronger compact selector is 3.175 points. These intervals quantify sampling variation under this split. The original results informed the design, so an independent test is still needed.

## Protocol

- **Data.** Select individual sentence annotations from CopenLU's FEVER export. Group by original claim ID, normalize markup, block overlapping normalized page titles and deduplicate normalized claims across splits. Use 24,000 training claims, 3,000 validation claims and a balanced 6,000-claim test. An insufficient-evidence annotation supplies a distractor and gets no positive citation credit.
- **Retrieval.** Search 9,891 unique passages from 4,813 historical English Wikipedia pages selected using validation and test annotations. This gives the system an easier, closed candidate pool. The 13 linked editorial summaries and all personal notes are excluded. A normalized BM25 score contributes 48% and cosine similarity from MiniLM contributes 52%. The archive stores 384-dimensional signed 8-bit vectors. On the 4,000 verifiable cases, recall at three is 91.225% for BM25, 94.700% for MiniLM and 94.975% for hybrid search.
- **Training.** Each training claim contributes a supplied pair and one difficult, unannotated match. Treating unannotated matches as negative evidence for relevance is weak supervision and may penalize valid alternative sources. Three PyTorch multilayer perceptrons use frozen encoder outputs, token alignment and lexical features. Each uses 80 and 32 hidden units, dropout, class-weighted cross-entropy, AdamW and 10 epochs. Seeds are 7, 19 and 42.
- **Aggregation.** A logistic model combines pooled pair scores on the validation set. The full model adds a second frozen NLI cross-encoder and fits a separate 18-feature logistic model on validation. These are learned prediction layers over frozen transformers. Top-score expected calibration error uses ten equal-width bins. The interactive review rules are excluded from these scores.
- **Ablation.** Remove the original NLI lead, admit the fourth search result and rerun the stack. Accuracy falls from 71.92% to 52.72% and 43.25% of predictions change. This measures sensitivity to evidence replacement. The interactive experiment lets the user exclude any passage and start retrieval again.
- **Transfer.** Use all 1,381 non-disputed CLIMATE-FEVER examples with no additional fitting. Rank each example's five provided passages with archive IDF and fresh dense embeddings, then score the best three. Combined macro F1 falls to 0.334 and ECE rises to 0.402. First-passage NLI scores 0.377 macro F1. Always predicting the most common label would achieve 47.36% accuracy, above the combined reader's 41.35%. Domain, class priors and retrieval conditions all change. These results do not support deploying the model for news or scientific decisions.
- **Sentence selection.** Deduplicate the English CheckThat! 2024 examples by token sequence with priority given to test, then development. Train TF-IDF logistic regression on 22,386 examples. Pick C and the decision threshold on 1,031 development examples. On 318 test examples the check-worthy class scores 0.892 precision, 0.685 recall and 0.775 F1. This prioritizes sentences and cannot resolve pronouns or decompose compound statements.
- **Browser replay.** The first 20 archived cases per class are replayed in Chromium using the FEVER-only setting. The raw prediction and the first citation each agree with Python on 58 of 60. The largest absolute score difference is 0.327. Tokenization, precision and dynamic quantization across batches can affect the result. The ten manually chosen edit pairs are smoke tests with the separate editorial pack. Eight produced both intended labels.

## Fixed review budgets

[Recompute the curves](../research/review.py) with the Python standard library. Sort the 6,000 saved combined predictions in three ways. The first policy sends low scores to review. The second prioritizes cases where compact and combined predictions disagree. The third prioritizes cases where removing the original NLI lead changed the combined prediction. In the latter two, use lower combined scores first within each group. Break exact score ties by numeric claim ID. No gold labels enter the sort.

| Review policy | Errors among 4,500 retained | Verdict or citation errors among 4,500 | Area under label risk–coverage curve |
|---|---:|---:|---:|
| Lowest confidence first | 924 | 1,153 | 0.146 |
| Reader disagreements first | 1,073 | 1,290 | 0.158 |
| Changes after removal first | 1,008 | 1,256 | 0.183 |

The table uses a 25% review budget. The last column averages the error fraction across all 6,000 nonempty retained prefixes. Lower values indicate fewer errors across budgets. The [dashboard data](../web/data/review.json) also contains one point per percentage of retained claims. The simulation uses rounded Python outputs and the original NLI removal experiment. It measures the error burden that remains after deferral. It cannot tell us how often a human would fix a deferred error.

The interactive removal test is separate. It repeats retrieval and both scoring stages after excluding each displayed passage in turn. It holds any earlier exclusions fixed. Percentage point changes track the original top class even when another class wins. Warnings can also change the displayed verdict. No stress-test results enter the learned models.

## Audit files

Each row in [audit.json](../web/data/audit.json) contains the original claim ID, text, gold class and gold passage IDs, then two triplets for the compact and full readers. Each triplet contains the original lead passage ID, three scores and the predicted class after lead removal. Class order is supported, refuted, insufficient evidence. [citations.json](../web/data/citations.json) is aligned by row and lists the reranked passage IDs. IDs index [passages.json](../web/data/passages.json). The browser worker never loads the audit or citation answer files.

## Reproduce

Use Python 3.12, Node 24 and a clean checkout. Starting with the shipped models, the commands below re-fit the citation and triage models and rerun transfer without retraining the neural heads. The first run downloads pinned models and datasets and can take a long time on CPU. Use a fresh cache when changing data, code or models.

~~~sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
export OPENBLAS_NUM_THREADS=1
python research/runtime.py
python research/data.py
python research/citations.py
python research/triage.py
python research/transfer.py
python research/review.py
python research/check.py
~~~

For a complete rebuild, install the same dependencies and run this sequence in a separate fresh checkout. The scripts write into `web/data`. A rebuild may differ slightly across hardware and library versions. Regenerate the browser report after changing any model.

~~~sh
python -m pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
export OPENBLAS_NUM_THREADS=1
for stage in data embed retrieve train evaluate export second combine citations triage transfer review runtime
do
  python research/$stage.py || exit 1
done
~~~

From the repository root, use `npm ci` and `npx playwright install chromium`. Serve the site with `npm start` and run `npm run parity` in a second terminal to refresh `web/data/replay.json`. Finish with `python research/check.py`. To use a supported system browser for these tests, set `CHROMIUM_PATH` to its executable.

[Training code](../research/train.py) · [Citation experiment](../research/citations.py) · [Transfer experiment](../research/transfer.py) · [Browser replay](../tests/replay.mjs) · [Data sources](../web/licenses/SOURCES.md)
