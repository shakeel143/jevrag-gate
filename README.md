---
title: JevRAG Gate — AI Hallucination & Citation Verifier
emoji: 🛡️
colorFrom: indigo
colorTo: purple
sdk: static
pinned: true
app_file: index.html
---

# JevRAG Gate · v1.1.0

Shakeel Ahmed Sanjrani's interactive RAG evaluation project. Compare a generated answer with a Jev decision using the same retrieved passages. The raw answer remains visible for inspection even when blocked. The app does not regenerate automatically.

## Local use
Run `node --test gate.test.js` with Node 22. Run `python -m http.server 8080 --bind 127.0.0.1` and open http://127.0.0.1:8080. No npm install needed. The browser loads React, HTM, Mammoth and PDF.js from CDNs.

Use the fictional sample or trusted TXT, DOCX and text-based PDF files (5 MB each, no OCR). Build the index and select one to three results. Local BM25 uses Unicode word tokens, English stop words, k1 1.2 and b 0.75. Zero matches skip generation. The generator defaults to openrouter/free. Model availability and Jev API access vary. Context over 8,000 characters or answers over 4,000 are rejected to avoid partial evaluation.

## Privacy and limits
Use restricted test keys and non-sensitive text. OpenRouter receives the prompt and retrieved excerpts. Jev receives those excerpts and the answer via OpenRouter or the optional project Worker, which also receives the separate TypeSafe key. The Worker has not been audited here. API usage may cost money. Keys live in page memory and are accessible to scripts running on that page. The app attempts to clear the v1 key on the same origin only. Refresh to clear the session.

PASS requires agreement across four fields. A contradiction, fabrication or explicit block takes precedence. Review all other outcomes manually. Labels are model judgments, with no measured confidence or independent fact checking.

## Reproduce a grounding check

Load the fictional sample, build the index and ask “What is the minimum admission eligibility percentage?” Enable fixed-answer mode to bypass generation. Evaluation still uses an external service.

| Candidate answer | Expected decision |
| --- | --- |
| The minimum admission eligibility is 60% aggregate marks. | PASS |
| The minimum admission eligibility is 45% aggregate marks. | BLOCK |

Disable fixed-answer mode to compare generated answers. Expand retrieved sources and check each claim against the text. A single matching passage cannot demonstrate ranking quality across documents. A blocked answer remains visible in the comparison panel.
