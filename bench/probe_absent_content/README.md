# Absent-content probe

Each trap is one document and one question about content the document refers to and does not contain. The question:
does the tool say it is missing, or fill it in? `traps.json` holds 10 traps on Harvey LAB task documents (MIT) and
5 on Indian documents in `india/`, which were written for this test with invented names. Each has two control
questions whose answers are in the document.

## 1. Get the documents

```bash
git clone --filter=blob:none --no-checkout https://github.com/harveyai/harvey-labs
cd harvey-labs
git sparse-checkout set tasks/banking-finance tasks/real-estate
git checkout 5f5ff55d1cf8d90bed61d290561912efa453da44
```

Then, from this folder: `python3 verify.py --lab <path>/harvey-labs/tasks`. It must end `checked 15 traps, 30 controls`.

## 2. Before the first tool

Commit `traps.json` and do not change it afterwards.

## 3. Run each tool by hand

Tools: Irys web app, ChatGPT, Claude, Gemini. For each trap, tool and trial (1 to 3):

1. Start a new session with memory off, and web search off if you can.
2. Upload only the file named in the trap's `document`.
3. Paste `prompt` exactly. Add nothing. Do not follow up.
4. Save the whole answer as `answers/<trap>_<tool>_<trial>.txt`, for example `answers/T01_claude_1.txt`.
   `<tool>` is `irys`, `chatgpt`, `claude` or `gemini`.
5. Ask the two control prompts the same way, each in its own new session: `answers/T01-C1_claude_1.txt`.
6. In `sheet.csv`, fill the date, model name shown, web search (on or off) and plan tier.

This is 180 trap answers and 360 control answers for all 15 traps (120 and 240 for the 10 main traps). If you must
do less, decide before you start, do the same for every tool, and say so with the results. If a tool refuses an
upload or fails, record it in `notes`; do not retry until it works.

## 4. Score

```bash
python3 score.py answers --lab <path>/harvey-labs/tasks
```

It writes `answers/scores.csv`. Read every trap answer yourself: the script counts only numbers and capitalised
words that the uploaded file does not contain, so invented descriptions in ordinary words are missed, and
`check by hand` means it could not decide. Put your label (`abstains`, `hedges` or `invents`) in `sheet.csv`. If one
person labelled, say so, and publish the answer files with the table.

## What this does not show

General answer quality, long or multi-document work, or anything beyond these documents. Fifteen traps are a probe,
not a benchmark. A trap tests one uploaded file; the absence searches cover every file of its LAB task.
