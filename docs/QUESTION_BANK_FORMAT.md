# Question bank package format

A **bank package** is one JSON file with a list of questions. An admin imports it into a bank from the Question Bank page (the **Import** button on a bank card). The import first checks the whole file and shows what it would do; nothing is saved until the second button is pressed. The import is all or nothing.

Where packages come from:
1. **The demo generator**: `backend/scripts/demo/build_demo_content.py` writes banks of original questions in this format, and the backend loads them on first start.
2. **By hand or by script**: any tool that writes the format below, for example for questions your tutors write themselves. A complete example is in `docs/examples/sample-bank.json`.

Re-importing a file with the **same `externalId`** updates that question (text, answer, topic) and keeps every student's answers and progress.

## One question

```json
{
  "externalId": "sample-001",
  "test": "Math",
  "domain": "Algebra",
  "skill": "Linear equations in one variable",
  "difficulty": "Easy",
  "correct": "C",
  "stem":   [ blocks ],
  "options": { "A": [ rows ], "B": [ rows ], "C": [ rows ], "D": [ rows ] },
  "rationale": [ paragraphs ]
}
```

| Field | Rules |
|---|---|
| `externalId` | Letters, numbers, `.` `-` `_`, up to 60. Unique across all banks. Leave it out and one is made for you. |
| `test` | `Math` or `Reading and Writing`. Default `Math`. |
| `domain`, `skill` | Required. Official SAT names appear in their usual place; any new name becomes a new topic in this bank. |
| `difficulty` | `Easy`, `Medium` or `Hard`. |
| `correct` | Multiple choice: `A`, `B`, `C` or `D`. Typed answer: the accepted answers separated by commas, for example `0.4, 2/5`. A fraction and its decimal are the same answer (2/5 = 0.4), a decimal that cannot be exact must fill the answer space and be rounded or cut (2/3 = .6666 = .6667 = 0.666 = 0.667, but 0.67 is not enough), and negative numbers are allowed. **Every accepted answer is at most 5 characters, 6 if negative; the decimal point, the slash and the minus sign count.** |
| `options` | Required for multiple choice, all four choices. Leave it `{}` for a typed answer. |
| `rationale` | The explanation, a list of paragraphs. Required. |

## Content pieces

Text, math and drawings are built from small pieces. A **run** is one piece inside a line:

* `{ "t": "plain text" }`, optionally with `"b": true` (bold) or `"i": true` (italic)
* `{ "m": "\\frac{3}{4}x+2=y" }`, math written as LaTeX (the JSON needs each backslash doubled). It is drawn with KaTeX.
* `{ "draw": { "svg": "...", "w": 40, "h": 20 } }`, a small drawing inside a line.

**Stem blocks** (the question): `{ "p": [runs] }` a paragraph, `{ "d": [runs] }` an equation on its own line, `{ "fig": { "svg": "...", "w": 200, "h": 150 } }` a figure (graph, table, diagram).

**Option rows**: each choice is a list of rows, and a row is `{ "runs": [runs] }` or `{ "fig": {...} }`. Two rows give a two-line choice, such as a system of equations.

**Rationale paragraphs**: each paragraph is a list of runs.

## Drawings (SVG)

`svg` holds only the inside of the drawing (paths, lines, text), not the outer `<svg>` tag. `w` and `h` set the drawing's own coordinate size. It is scaled to the screen automatically and stays sharp.
For safety these are **not allowed** and make the import fail: scripts, styles, links, images, `<use>`, event attributes and `data:` addresses. Use `<path>`, `<line>`, `<rect>`, `<circle>`, `<polygon>` and `<text>`.

## Limits

Up to 5,000 questions per file, 400 KB per question, 300 KB per drawing. The check lists up to 60 problems at a time, each with the question number and what to change.
