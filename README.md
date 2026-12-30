# The Siddhant Times

**An evidence desk that runs in your browser.** Check an English claim, read the retrieved passages and see how the result changes when you edit a detail or remove a source.

[Open the desk](https://siddhantdct.github.io/SiddhantTimes/) · [Try blind review](https://siddhantdct.github.io/SiddhantTimes/#review/85066) · [Offline download](https://github.com/SiddhantDCT/SiddhantTimes/releases/latest/download/SiddhantTimes.zip) · [Inspect 6,000 predictions](https://siddhantdct.github.io/SiddhantTimes/#audit) · [Benchmarks](https://siddhantdct.github.io/SiddhantTimes/#research) · [Reproduce the experiments](docs/experiments.md)

[![The Siddhant Times evidence desk with the Apollo 11 example](docs/desk.png)](https://siddhantdct.github.io/SiddhantTimes/)

## Try a date change

1. Run the opening claim about Apollo 11. Compare the dates in the linked NASA summaries.
2. Choose **Test a change** and replace **1969** with **1970**. Inspect the score changes and both versions of the claim.
3. Choose **Test each passage**. The desk removes one passage at a time and searches again. Inspect a trial, compare the two readers and open **Dates in context** to see which event each year describes.
4. Open **Benchmarks**, click an error in the confusion matrix and replay a real failure from the test set.

The first check downloads roughly 126 MB in full mode or 41 MB with the compact reader. A modern desktop browser with WebAssembly SIMD is recommended. You can explore the archive and benchmark results without loading the transformers.

![A counterfactual check after changing the Moon landing date](docs/change.png)

## What improved

The combined reader classified claims more accurately than the smaller reader but picked worse citations. A separate pairwise ranking model now chooses the first citation while keeping the classifier fixed. In a closed pool of 9,891 Wikipedia passages, it moved the annotated passage into first place for **645** previously missed claims and displaced it for **137**.

| Citation method | Recall at one on 4,000 verifiable claims |
|---|---:|
| Original NLI margin | 74.825% |
| BM25 + MiniLM search | 77.625% |
| Compact reader | 84.350% |
| Pairwise citation ranker | **87.525%** |

The gain over the original selector was **12.70 percentage points** with a paired page-bootstrap 95% interval of +11.22 to +14.32. It changes citation order only.

| Classification on 6,000 balanced FEVER-derived claims | Accuracy | Macro F1 |
|---|---:|---:|
| Claim-only TF-IDF and logistic regression | 50.67% | 0.507 |
| Compact evidence reader | 60.18% | 0.602 |
| Frozen NLI on the first search result | 69.93% | 0.689 |
| Combined evidence reader | **71.92%** | **0.715** |

**Where it fails.** The search pool was selected from benchmark annotations. These are internal Python measurements for a single-passage subset. They cannot establish open-web accuracy. On 1,381 CLIMATE-FEVER claims with five supplied candidate passages each, combined macro F1 dropped to **0.334**. The browser matched 58 of 60 archived Python labels in a separate replay. Scores can vary by runtime. Review the sources before drawing conclusions.

[Classifier metrics](web/data/report.json) · [Citation metrics](web/data/ranking-report.json) · [Transfer results](web/data/transfer.json) · [Browser replay](web/data/replay.json) · [Protocol and limitations](docs/experiments.md)

## Which mistakes should a person review?

[Try a case](https://siddhantdct.github.io/SiddhantTimes/#review/85066) before looking at either answer. Read three passages, choose a label and compare it with the model and the recorded annotation. Use **Readers disagree** or **Sensitive to removal** to practice difficult cases. Challenge links contain only a public FEVER ID.

The [benchmark dashboard](https://siddhantdct.github.io/SiddhantTimes/#research) lets you assign a fixed review budget. Sending the 1,500 lowest-confidence predictions to a reviewer left **924 errors in the remaining 4,500 predictions**. Prioritizing disagreements left 1,073. Prioritizing changes after evidence removal left 1,008. These numbers describe an offline simulation. Human review outcomes have not been measured.

[![Review budget and error versus coverage curves](docs/review.png)](https://siddhantdct.github.io/SiddhantTimes/#research)

## How it works

- **Article selection.** Paste an article and choose up to eight sentences. A TF-IDF classifier trained on English CheckThat! examples prioritizes check-worthy sentences. It achieved 0.775 positive-class F1 on 318 test examples.
- **Search.** A Web Worker combines BM25 and cosine similarity over quantized 384-dimensional MiniLM embeddings. The default collection adds 13 linked editorial summaries to the historical archive. You can also supply personal passages and restrict retrieval to a publication cutoff.
- **Verification.** Three trained neural heads consume frozen transformer features, token alignments and lexical features. The full reader adds a frozen NLI cross-encoder. A logistic layer aggregates three passages. A 42-feature ranker orders citations independently. The interface flags weak matches, conflicting evidence and uncertain scores for review.
- **Investigation.** Inspect a claim-to-passage graph, edit the claim, exclude evidence, compare readers, save a local notebook entry or export JSON and printable reports. The interactive audit exposes the original labels, errors, citation changes and confidence versus coverage.

## Run locally

Python 3.12 can restore and serve the web app without a package install. The setup downloads pinned model files and checks their SHA-256 hashes.

~~~sh
git clone --single-branch https://github.com/SiddhantDCT/SiddhantTimes.git
cd SiddhantTimes
python research/runtime.py
python research/check.py
python launch.py
~~~

Alternatively, run `docker compose up --build` after restoring the runtime. The read-only container serves the app with unprivileged Nginx at http://127.0.0.1:8096. Stop any other server on that port first. GitHub Pages serves the static build from the `gh-pages` branch.

**Offline edition and extension.** Download the [offline edition](https://github.com/SiddhantDCT/SiddhantTimes/releases/latest) or run `python research/package.py` after restoring the runtime. Extract `dist/SiddhantTimes.zip` and run `python launch.py` there, or load the extracted `desk` directory as an unpacked Manifest V3 extension where browser policy permits. Select text on a page and use the context menu to open the desk. The extension requests only context menu and storage permissions.

**Privacy.** Inference and pasted text stay in the browser. The host receives normal static file requests. Source links navigate to external sites. Saved reports include the text and sources used and are stored unencrypted in the browser's local storage. Other apps on the same web origin can access them. Use a separate offline browser profile for sensitive material. The site does not scrape live news.

## Optional Python API

The loopback API runs the archive-only reader. It returns raw class scores, both lead IDs and the three passages. The public site runs independently in the browser.

~~~sh
python -m pip install -r requirements.txt
python -m uvicorn app:app --host 127.0.0.1 --port 8097
~~~

~~~sh
curl http://127.0.0.1:8097/api/verify \
  -H 'Content-Type: application/json' \
  -d '{"claim":"Oscar Isaac acted in Twilight.","exclude":[]}'
~~~

Add a returned passage ID to `exclude` to repeat retrieval without it. This local API limits requests to 8 KiB, validates inputs and rejects simultaneous inference. It has no public authentication layer.

## Tests

With Python dependencies and model files restored, run the following using Node 24. For browser tests, first serve the site on the default port with `npm start` in another terminal.

~~~sh
npm ci
npm test
python -m unittest discover -s tests -v
npx playwright install chromium
npm run e2e
~~~

The browser suite exercises both readers, the article and source flows, evidence removal, report export, storage, audit filters and touch layouts from 360 to 1440 pixels. Run `npm run extension` separately after packaging on a browser that supports unpacked extensions.

## Project history and credits

An earlier prototype described RoBERTa fine-tuning on LIAR and reported 89.2% F1 without a reproducible training run. Those claims are withdrawn. This version uses frozen MiniLM encoders with supervised classifier and ranking layers. [Data, models, attribution and licenses](web/licenses/SOURCES.md).

Built by [Siddhant Bhuyar](https://github.com/SiddhantDCT).
