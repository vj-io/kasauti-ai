#!/usr/bin/env bash
# Fetch the public data into _work/ and rerun the Python reference.
#   pip install python-docx openpyxl
# Usage: bash scripts/repro.sh            results -> bench/results/reference/
#        GOLDEN=1 bash scripts/repro.sh   also regenerate golden/ (only after a deliberate change to reference/)
#                                         Use Python 3.14: older versions print one Cc header of an email differently.
set -euo pipefail
python3 -c "import docx, openpyxl" 2>/dev/null || { echo "This script reads Word and Excel files with two Python packages. Install them first: python3 -m pip install python-docx openpyxl" >&2; exit 1; }
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/_work"
IRYS_SHA="df4904836f9132288ecc110192798d59ab00f943"
LAB_SHA="5f5ff55d1cf8d90bed61d290561912efa453da44"
mkdir -p "$WORK"
if [ ! -d "$WORK/irys/.git" ]; then
  git clone --filter=blob:none --no-checkout https://github.com/dl1683/irys-stateful-swarms.git "$WORK/irys"
  git -C "$WORK/irys" sparse-checkout set --no-cone \
    '/examples/*/swarm/blackboard_iter_12_final.json' /src/swarm/section_index.py /src/swarm/models.py
  git -C "$WORK/irys" checkout "$IRYS_SHA" 2>/dev/null || git -C "$WORK/irys" checkout
fi
if [ ! -d "$WORK/lab/.git" ]; then
  git clone --filter=blob:none --no-checkout https://github.com/harveyai/harvey-labs.git "$WORK/lab"
  git -C "$WORK/lab" sparse-checkout set \
    tasks/banking-finance/compare-credit-agreement-to-commitment-letter \
    tasks/emerging-companies-venture-capital/draft-safe-agreement \
    tasks/international-trade-sanctions/extract-transaction-entity-details \
    tasks/banking-finance/extract-lien-and-debt-information-from-ucc-filings \
    tasks/antitrust-competition/compare-proposed-merger-remedies-against-precedent-commitment-decisions
  git -C "$WORK/lab" checkout "$LAB_SHA" 2>/dev/null || git -C "$WORK/lab" checkout
fi
OUT="$ROOT/bench/results/reference"; mkdir -p "$OUT"
python3 "$ROOT/reference/run_examples.py" "$WORK/irys" "$WORK/lab" "$OUT"
python3 "$ROOT/reference/quote_audit.py"  "$WORK/irys" "$WORK/lab" "$OUT/quote_audit.json"
python3 "$ROOT/reference/revision_sim.py" "$WORK/irys" "$WORK/lab" "$OUT/revision_sim.json"
if [ "${GOLDEN:-0}" = "1" ]; then python3 "$ROOT/reference/make_golden.py" "$WORK/irys" "$WORK/lab" "$ROOT/golden"; fi
# Why one reader wrote unsupported entries. Needs pandoc, which the framework itself uses to read Word files.
if command -v pandoc >/dev/null; then python3 -B "$ROOT/bench/root_cause/run.py" "$WORK/irys" "$WORK/lab"
else echo "Skipped bench/root_cause: install pandoc to run it."; fi
echo "Done. Results in $OUT"
