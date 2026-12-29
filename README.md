---
title: JevRAG Gate — AI Hallucination & Citation Verifier
emoji: 🛡️
colorFrom: indigo
colorTo: purple
sdk: static
pinned: true
app_file: index.html
---

# JevRAG Gate — AI Hallucination & Citation Verifier
> Powered by TypeSafe Jev SystemOne (`~typesafe/jev-latest`)

JevRAG Gate is an open-source, bounded decision firewall for Retrieval-Augmented Generation (RAG) pipelines. It intercepts LLM responses and evaluates their faithfulness against retrieved source documents before answers reach the end user.

### Key Capabilities
- **Groundedness Verification:** Evaluates whether claims are directly backed by the retrieved context.
- **Hallucination Severity Scoring:** Distinguishes between grounded answers, mild extrapolations, and pure fabrications.
- **Contradiction Detection:** Flags answers that directly conflict with source data.
- **Developer Snippets:** Includes ready-to-use Python and TypeScript middleware for LangChain and LlamaIndex.
- **Client-Side Privacy (BYOK):** Keys and context are processed directly from your browser.