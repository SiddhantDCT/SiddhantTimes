# The Siddhant Times · Evidence desk

**Development checkpoint.** The Python experiment has run. The browser application is incomplete. The static shell still needs its controller, integration tests and deployment. The older root-level Flask, React and extension files belong to the first prototype. Its training and 89.2% F1 claims are unverified and should not be quoted.

## What you can inspect now

[Measured results](web/data/report.json) · [Per-claim audit](web/data/audit.json) · [Sources and license notes](web/licenses/SOURCES.md)

We compared text-only prediction with retrieval and supervised pair scoring on a balanced subset of 6,000 FEVER-derived claims. The search pool contains 9,891 passages from 4,813 historical Wikipedia pages selected from validation and test annotations. This is closed-corpus evaluation. It does not measure full-Wikipedia retrieval or reliability on current news.

| Method | Accuracy | Macro F1 |
|---|---:|---:|
| Claim-only TF-IDF + logistic regression | 50.67% | 0.507 |
| Compact evidence stack | 60.18% | 0.602 |
| Frozen NLI on the first retrieved passage | 69.93% | 0.689 |
| Combined evidence stack | 71.92% | 0.715 |

The combined stack selected an annotated lead passage for 74.83% of the 4,000 verifiable claims, versus 84.35% for the compact stack. Accuracy alone misses this regression. The browser models and their tokenization have not yet been verified against Python.

## Continue development

The trained heads, index and audit rows are checked in under web/data. Run the following from this checkout with Python 3.12 to fetch only the missing browser runtime. No training is needed to restore the model files.

~~~sh
python research/runtime.py
python research/check.py
~~~

For a complete rebuild, work from a clean checkout with an empty .cache directory. Recreate all steps in order. The research stack was tested with Python 3.12 and PyTorch 2.16.0+cpu.

~~~sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r research/requirements.txt
python -m pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
export OPENBLAS_NUM_THREADS=1
for stage in data embed retrieve train evaluate export second combine runtime check
do
  python research/$stage.py || exit 1
done
~~~

The rows in web/data/audit.json are [claim ID, claim, label, evidence IDs, compact lead ID, compact probabilities, compact label after lead removal, combined lead ID, combined probabilities, combined label after lead removal]. The class order is supports, refutes, not enough information. No audit rows should enter the inference pipeline.
