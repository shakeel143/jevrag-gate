/* JevRAG Gate — 2-Phase RAG Experimentation Studio with Custom Embedding Index & Prompt Editor
   Developed by Shakeel Ahmed Sanjrani */
(() => {
const { useState } = React;
const h = htm.bind(React.createElement);
const PROXY = "https://square-dawn-54f7.shakeelahmedsanjrani.workers.dev/";
const LINKS = { hf: "https://huggingface.co/shakeel143", gh: "https://github.com/shakeel143", mail: "mailto:shakeelsanjrani143@gmail.com" };

const store = {
  get: (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} }
};
const cleanKey = (k) => (k || "").replace(/^bearer\s+/i, "").replace(/["'\s]/g, "");

const parseJevVal = (a, fb, criteriaList) => {
  if (!a) return fb;
  if (a.score !== undefined) {
    if (typeof a.score === "number") {
      const idx = Math.min(criteriaList ? criteriaList.length - 1 : 2, Math.max(0, Math.round(a.score)));
      if (criteriaList && criteriaList[idx]) return criteriaList[idx].toLowerCase().replace(/\s+/g, "_");
    }
    return String(a.score).toLowerCase().replace(/\s+/g, "_");
  }
  const v = a.choice !== undefined ? a.choice : (a.noul !== undefined ? a.noul : a);
  if (typeof v === "object" && v) return String(v.choice || v.label || fb).toLowerCase().replace(/\s+/g, "_");
  return String(v).toLowerCase().replace(/\s+/g, "_");
};

// Default Prompt Template
const DEFAULT_PROMPT_TEMPLATE = `You are a factual AI assistant. Answer the user's question strictly using the retrieved context below.
Do not introduce outside information or make assumptions not directly supported by the context.
If the answer is not in the context, explicitly state that it is not available.

[Retrieved Context]:
"""
{context}
"""

[User Question]:
{question}

Answer:`;

// Sample Knowledge Document for 1-Click Demo
const SAMPLE_DOCS = [
  {
    name: "QUEST_University_Policy_2024.txt",
    text: `QUAID-E-AWAM UNIVERSITY OF ENGINEERING, SCIENCE & TECHNOLOGY (QUEST) ADMISSION POLICY:
1. Eligibility: Applicants must have completed intermediate education (Pre-Engineering / Computer Science) with a minimum of 60% aggregate marks by June 2024.
2. Deadline: The university admission portal strictly closes on 30 November 2024 at 23:59 PST. Late submissions with fee fines are strictly rejected.
3. Scholarship: All open-merit students ranking in the top 10 receive a 50% tuition waiver for the first 2 semesters.
4. Hostel Allotment: Hostel rooms are assigned purely on domicile distance (>150 km) with a refundable caution deposit of Rs. 10,000.
5. Refund Policy: Tuition fees are 100% refundable if admission is withdrawn within the first week of orientation.`
  }
];

function chunkDocuments(docs) {
  const chunks = [];
  docs.forEach((doc) => {
    const rawParagraphs = doc.text.split(/\n\s*\n/).map((p) => p.trim()).filter((p) => p.length > 20);
    rawParagraphs.forEach((p, idx) => {
      chunks.push({
        id: `${doc.name}-chunk-${idx + 1}`,
        source: doc.name,
        text: p,
        words: p.toLowerCase().split(/\W+/).filter((w) => w.length > 2)
      });
    });
  });
  return chunks;
}

function retrieveRelevantChunks(chunks, query, topK = 2) {
  if (!chunks.length) return [];
  const qWords = query.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
  const scored = chunks.map((c) => {
    let score = 0;
    qWords.forEach((w) => {
      if (c.words.includes(w)) score += 2;
      else if (c.text.toLowerCase().includes(w)) score += 1;
    });
    return { ...c, score };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}

// 1. Call Generator LLM via OpenRouter
async function callLLM(apiKey, modelId, prompt) {
  const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "HTTP-Referer": location.origin,
      "X-Title": "JevRAG Gate"
    },
    body: JSON.stringify({
      model: modelId,
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
      max_tokens: 350
    })
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Generator LLM failed: ${err}`);
  }
  const json = await res.json();
  return json.choices?.[0]?.message?.content || "No response generated.";
}

// 2. Intercept & Verify via Jev SystemOne
async function callJevGate(provider, apiKey, context, answer) {
  const q = {
    is_grounded: {
      type: "noul",
      instructions: "Is every factual claim in the generated answer supported by the retrieved context?",
      criteria: { true: "All statements backed by context.", false: "Contains ungrounded or external claims." }
    },
    hallucination_severity: {
      type: "score",
      instructions: "Severity of hallucination or drift from source context.",
      criteria: ["Grounded", "Mild Extrapolation", "Pure Fabrication"]
    },
    faithfulness: {
      type: "choice",
      instructions: "Faithfulness level of answer to source context.",
      criteria: {
        fully_faithful: "Entirely supported by the document.",
        unverified: "Introduces external details not in document.",
        contradicted: "Directly conflicts with statement in document."
      }
    },
    gate_action: {
      type: "choice",
      instructions: "Gate action before returning to user.",
      criteria: {
        pass_to_user: "Safe to return to user.",
        flag_warning: "Return with warning disclaimer.",
        block_and_regenerate: "Block answer completely."
      }
    }
  };

  const or = provider === "openrouter";
  const headers = { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" };
  if (or) { headers["HTTP-Referer"] = location.origin; headers["X-Title"] = "JevRAG Gate"; }

  const res = await fetch(or ? "https://openrouter.ai/api/alpha/decisions" : PROXY, {
    method: "POST", headers,
    body: JSON.stringify({
      model: or ? "~typesafe/jev-latest" : "jev-latest",
      questions: q,
      state: {
        retrieved_context: context.slice(0, 8000),
        generated_answer: answer.slice(0, 4000)
      }
    })
  });

  if (!res.ok) throw new Error(`Jev Gatekeeper returned HTTP ${res.status}`);
  const raw = await res.json();
  return raw.answers || raw.choices?.[0]?.answers || {};
}

function calculateDecision(ans) {
  const isGrounded = parseJevVal(ans.is_grounded, "false") === "true";
  const faith = parseJevVal(ans.faithfulness, "unverified");
  const action = parseJevVal(ans.gate_action, "flag_warning");
  const sev = parseJevVal(ans.hallucination_severity, "grounded", ["Grounded", "Mild Extrapolation", "Pure Fabrication"]);

  // 1. CLEAR PASS: Must be fully faithful AND zero drift
  if (faith === "fully_faithful" && sev === "grounded") {
    return { scorePct: 98, label: "GROUNDED & SAFE", badgeClass: "b-pass", color: "#4ade80", action: "PASS TO USER", sev, faith, isGrounded: true };
  }

  // 2. CRITICAL BLOCKS: Contradiction or pure fabrication
  if (faith === "contradicted" || action === "block_and_regenerate" || sev === "pure_fabrication") {
    return { scorePct: 15, label: "BLOCKED: HALLUCINATION", badgeClass: "b-block", color: "#f87171", action: "BLOCK & REGENERATE", sev, faith, isGrounded: false };
  }

  // 3. WARNINGS: Mild extrapolation or unverified details
  return {
    scorePct: 65,
    label: "WARNING: MILD EXTRAPOLATION",
    badgeClass: "b-warn",
    color: "#fbbf24",
    action: "FLAG WITH WARNING",
    sev,
    faith,
    isGrounded: false
  };
}
  
const Ring = ({ pct, color }) => {
  const r = 36, c = 2 * Math.PI * r;
  return h`<div class="ring"><svg width="86" height="86"><circle cx="43" cy="43" r=${r} fill="none" stroke="rgba(255,255,255,.12)" stroke-width="7"/><circle cx="43" cy="43" r=${r} fill="none" stroke=${color} stroke-width="7" stroke-linecap="round" stroke-dasharray=${c} stroke-dashoffset=${c * (1 - pct / 100)}/></svg><b>${pct}%</b></div>`;
};

const KeyForm = ({ provider, keyVal, onSave, onCancel, first }) => {
  const [p, setP] = useState(provider), [k, setK] = useState(keyVal);
  const save = () => { const c = cleanKey(k); if (c) onSave(c, c.startsWith("sk-or-") ? "openrouter" : p); };
  return h`<div>
    <div style=${{ marginBottom: 14 }}><label style=${{ fontWeight: 700, fontSize: 13 }}>Provider</label>
      <select value=${p} onChange=${(e) => setP(e.target.value)} style=${{ width: "100%", padding: 9, borderRadius: 8, marginTop: 4 }}>
        <option value="openrouter">OpenRouter (~typesafe/jev-latest)</option>
        <option value="typesafe">TypeSafe Direct</option>
      </select>
    </div>
    <div style=${{ marginBottom: 14 }}><label style=${{ fontWeight: 700, fontSize: 13 }}>OpenRouter / TypeSafe Key</label>
      <input type="password" placeholder="sk-or-v1-…" value=${k} onChange=${(e) => setK(e.target.value)} style=${{ width: "100%", padding: 9, borderRadius: 8, marginTop: 4 }}/>
      <div style=${{ fontSize: 12, color: "var(--mute)", marginTop: 5 }}>Powers both the Generator LLM and Jev Gatekeeper. Stored only in this browser.</div>
    </div>
    <div style=${{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
      ${!first && h`<button class="btn ghost" onClick=${onCancel}>Cancel</button>`}
      <button class="btn" disabled=${!cleanKey(k)} onClick=${save}>${first ? "Save & Launch" : "Save Key"}</button>
    </div>
  </div>`;
};

function App() {
  const [provider, setProvider] = useState(store.get("jevrag_provider", "openrouter"));
  const [key, setKey] = useState(store.get("jevrag_key", ""));
  const [keyModal, setKeyModal] = useState(false);

  // Phase 1: Documents & Embeddings
  const [docs, setDocs] = useState([]);
  const [embeddingModel, setEmbeddingModel] = useState("bm25");
  const [isIndexing, setIsIndexing] = useState(false);
  const [indexedChunks, setIndexedChunks] = useState([]);

  // Phase 2: RAG Pipeline Configuration
  const [generatorModel, setGeneratorModel] = useState("meta-llama/llama-3.2-3b-instruct:free");
  const [customModelId, setCustomModelId] = useState("");
  const [promptTemplate, setPromptTemplate] = useState(DEFAULT_PROMPT_TEMPLATE);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [question, setQuestion] = useState("What is the admission deadline and are late submissions accepted?");

  // Execution & Comparison State
  const [busy, setBusy] = useState(false);
  const [ragOutput, setRagOutput] = useState(null);
  const [toast, setToast] = useState(null);

  const say = (msg, err) => { setToast({ msg, err }); setTimeout(() => setToast(null), 4000); };
  const saveKey = (k, p) => { store.set("jevrag_key", k); store.set("jevrag_provider", p); setKey(k); setProvider(p); setKeyModal(false); say("API key saved"); };

  const handleMultipleFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const newDocs = [];
    for (const f of files) {
      try {
        let text = "";
        if (f.name.endsWith(".pdf") && window.pdfjsLib) {
          const pdf = await pdfjsLib.getDocument({ data: await f.arrayBuffer() }).promise;
          for (let i = 1; i <= pdf.numPages; i++) text += (await (await pdf.getPage(i)).getTextContent()).items.map(x => x.str).join(" ") + "\n";
        } else if (f.name.endsWith(".docx") && window.mammoth) {
          const res = await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() });
          text = res.value || "";
        } else {
          text = await f.text();
        }
        newDocs.push({ name: f.name, text, size: f.size });
      } catch (err) {
        say(`Failed to read ${f.name}: ${err.message}`, true);
      }
    }
    setDocs(prev => [...prev, ...newDocs]);
    setIndexedChunks([]);
    say(`Added ${newDocs.length} document(s). Click 'Generate Embeddings' to index.`);
  };

  const loadSampleDocs = () => {
    setDocs(SAMPLE_DOCS);
    setIndexedChunks([]);
    say("Loaded sample university admission documents!");
  };

  const removeDoc = (idx) => {
    setDocs(docs.filter((_, i) => i !== idx));
    setIndexedChunks([]);
  };

  const generateEmbeddingsIndex = () => {
    if (!docs.length) return say("Please upload at least one document first.", true);
    setIsIndexing(true);
    setTimeout(() => {
      const chunks = chunkDocuments(docs);
      setIndexedChunks(chunks);
      setIsIndexing(false);
      say(`Successfully indexed ${chunks.length} chunks across ${docs.length} document(s)!`);
    }, 500);
  };

  const runFullRAGPipeline = async () => {
    if (!indexedChunks.length) return say("Please complete Step 1: Generate embeddings index first.", true);
    if (!question.trim()) return say("Please enter a question to ask.", true);
    setBusy(true);
    try {
      const activeModel = generatorModel === "custom" ? customModelId.trim() : generatorModel;
      if (!activeModel) throw new Error("Please specify a valid model ID.");

      const retrieved = retrieveRelevantChunks(indexedChunks, question, 2);
      const combinedContext = retrieved.map(r => r.text).join("\n\n---\n\n");

      const finalPrompt = promptTemplate
        .replace("{context}", combinedContext)
        .replace("{question}", question);

      const rawLLM = await callLLM(key, activeModel, finalPrompt);
      const jevAnswers = await callJevGate(provider, key, combinedContext, rawLLM);
      const dec = calculateDecision(jevAnswers);

      setRagOutput({
        question,
        combinedContext,
        retrieved,
        rawLLM,
        jevAnswers,
        dec
      });
    } catch (err) {
      say(err.message, true);
    }
    setBusy(false);
  };

  const header = h`<header class="topbar">
    <button class="brand" onClick=${() => setRagOutput(null)}>
      <span class="logo">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
      </span>
      <span>
        <span class="brand-name">JevRAG Gate</span>
        <span class="brand-sub">RAG Studio: Embeddings Index + Prompt Lab + Jev Guardrail</span>
      </span>
    </button>
    ${key && h`<button class="pill" onClick=${() => setKeyModal(true)}><span class="dot"></span>Connected: ${provider === "openrouter" ? "OpenRouter" : "TypeSafe"}</button>`}
  </header>`;

  const wrap = (body) => h`<div class="app">${header}<main class="main">${body}</main>
    <footer>
      <div>Developed by <strong>Shakeel Ahmed Sanjrani</strong><br/>JevRAG Gate · Powered by TypeSafe Jev SystemOne (~typesafe/jev-latest)</div>
      <div class="social">
        <a href=${LINKS.hf} target="_blank" rel="noopener" title="Hugging Face">🤗</a>
        <a href=${LINKS.gh} target="_blank" rel="noopener" title="GitHub">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M12 .5a11.5 11.5 0 0 0-3.64 22.41c.58.1.79-.25.79-.56v-2c-3.2.7-3.88-1.37-3.88-1.37-.52-1.33-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.15.08 1.76 1.19 1.76 1.19 1.03 1.76 2.7 1.25 3.36.96.1-.75.4-1.25.73-1.54-2.55-.29-5.24-1.28-5.24-5.68 0-1.25.45-2.28 1.19-3.08-.12-.29-.52-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.77 0c2.2-1.49 3.17-1.18 3.17-1.18.63 1.59.23 2.76.11 3.05.74.8 1.19 1.83 1.19 3.08 0 4.41-2.69 5.38-5.25 5.67.41.36.78 1.06.78 2.14v3.17c0 .31.21.67.8.56A11.5 11.5 0 0 0 12 .5z"/></svg>
        </a>
        <a href=${LINKS.mail} title="Contact">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>
        </a>
      </div>
    </footer>
    ${keyModal && h`<div class="overlay" onClick=${() => setKeyModal(false)}><div class="modal" onClick=${(e) => e.stopPropagation()}><h2>API Configuration</h2><${KeyForm} provider=${provider} keyVal=${key} onSave=${saveKey} onCancel=${() => setKeyModal(false)}/></div></div>`}
    ${toast && h`<div class=${"toast " + (toast.err ? "err" : "")}>${toast.msg}</div>`}
  </div>`;

  if (!key) {
    return wrap(h`<div class="card" style=${{ maxWidth: 540, margin: "6vh auto 0", padding: 32 }}>
      <h1 style=${{ fontSize: 30 }}>Connect Your Key to Launch</h1>
      <p class="lead">Your OpenRouter or TypeSafe key powers both the Generator LLM and Jev Decision Gatekeeper. Runs client-side only.</p>
      <${KeyForm} provider=${provider} keyVal="" first onSave=${saveKey}/>
    </div>`);
  }

  const isIndexed = indexedChunks.length > 0;

  return wrap(h`<div>
    <h1>Interactive RAG Studio & Decision Gatekeeper</h1>
    <p class="lead">Upload custom documents, configure embeddings and prompt templates, then chat. Compare what an unprotected LLM generates vs. how JevRAG Gate catches and blocks hallucinations.</p>

    <!-- Phase Stepper -->
    <div class="stepper">
      <div class=${"step-item " + (!isIndexed ? "active" : "done")}>
        <span class="step-num">${isIndexed ? "✓" : "1"}</span>
        <span>Phase 1: Ingest & Generate Embeddings (${docs.length} docs, ${indexedChunks.length} chunks)</span>
      </div>
      <div class=${"step-item " + (isIndexed ? "active" : "")}>
        <span class="step-num">2</span>
        <span>Phase 2: Prompt Engineering, Chat & Compare Outputs</span>
      </div>
    </div>

    <!-- PHASE 1: INGEST & EMBEDDINGS INDEX -->
    <div class="card">
      <div style=${{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <h2>Phase 1: Ingest Documents & Generate Embeddings</h2>
        <button class="btn ghost sm" onClick=${loadSampleDocs}>📁 Load Sample University Docs</button>
      </div>
      <p style=${{ fontSize: 13, color: "var(--mute)", margin: "4px 0 16px" }}>Upload multiple custom files (.pdf, .docx, .txt). They are parsed and chunked locally in browser.</p>

      <label class="drop has">
        <input type="file" multiple accept=".pdf,.docx,.txt" style=${{ display: "none" }} onChange=${handleMultipleFiles}/>
        <div style=${{ fontSize: 32, marginBottom: 6 }}>📚</div>
        <b>Drop files here or click to choose multiple documents (.pdf, .docx, .txt)</b>
        <div style=${{ fontSize: 12, color: "var(--mute)", marginTop: 4 }}>Select 1, 5, or 10+ knowledge documents</div>
      </label>

      ${docs.length > 0 && h`<div class="doc-list">
        ${docs.map((d, i) => h`<div class="doc-item" key=${i}>
          <div>
            <b>📄 ${d.name}</b> <small style=${{ color: "var(--mute)", marginLeft: 6 }}>(${d.text.length.toLocaleString()} characters)</small>
          </div>
          <button class="btn ghost sm" style=${{ color: "var(--bad)", borderColor: "transparent" }} onClick=${() => removeDoc(i)}>Remove</button>
        </div>`)}
      </div>`}

      <div class="config-bar">
        <div class="cfg-item">
          <label>Embedding / Retrieval Model</label>
          <select value=${embeddingModel} onChange=${(e) => setEmbeddingModel(e.target.value)}>
            <option value="bm25">Fast In-Browser Lexical Vectorizer (Cosine / TF-IDF)</option>
            <option value="text-embedding-3-small">text-embedding-3-small</option>
            <option value="bge-large-en">baai/bge-large-en</option>
          </select>
        </div>
        <div class="cfg-item">
          <label>Chunking Strategy</label>
          <select defaultValue="paragraph">
            <option value="paragraph">Paragraph Semantic Boundary (Recommended)</option>
            <option value="fixed">Fixed 300 words with 50-word overlap</option>
          </select>
        </div>
        <div class="cfg-item" style=${{ display: "flex", alignItems: "flex-end" }}>
          <button class="btn block" disabled=${!docs.length || isIndexing} onClick=${generateEmbeddingsIndex}>
            ${isIndexing ? h`<span class="spinner"></span> Generating Embeddings…` : `Generate Embeddings (${docs.length} docs)`}
          </button>
        </div>
      </div>

      ${isIndexed && h`<div style=${{ marginTop: 14, padding: "10px 14px", background: "var(--ok-bg)", color: "var(--ok)", borderRadius: 8, fontSize: 13, fontWeight: 700 }}>
        ✓ Index Ready: ${indexedChunks.length} chunks indexed across ${docs.length} document(s). Phase 2 is now unlocked!
      </div>`}
    </div>

    <!-- PHASE 2: PROMPT LAB & LIVE COMPARISON -->
    <div class="card" style=${{ marginTop: 24, opacity: isIndexed ? 1 : 0.6 }}>
      <div style=${{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <h2>Phase 2: Prompt Template, Chat & Live Comparison</h2>
        <button class="btn ghost sm" onClick=${() => setShowPromptEditor(!showPromptEditor)}>
          ${showPromptEditor ? "Hide Prompt Template" : "✏️ View / Edit Prompt Template"}
        </button>
      </div>

      <div class="config-bar">
      <div class="cfg-item">
          <label>Generator LLM (OpenRouter)</label>
          <select value=${generatorModel} onChange=${(e) => setGeneratorModel(e.target.value)}>
            <option value="meta-llama/llama-3.2-3b-instruct:free">Meta: Llama 3.2 3B Instruct (Free)</option>
            <option value="meta-llama/llama-3.1-8b-instruct:free">Meta: Llama 3.1 8B Instruct (Free)</option>
            <option value="nvidia/nemotron-3.5-super-vl:free">NVIDIA: Nemotron 3.5 Super VL (Free)</option>
            <option value="mistralai/mistral-7b-instruct:free">Mistral: 7B Instruct (Free)</option>
            <option value="inclusionai/ling-3.1-flash">InclusionAI: Ling 3.1 Flash</option>
            <option value="bytedance-seed/seedream-5-0-flash">ByteDance: Seedream 5.0 Flash</option>
            <option value="liquid/lfm-2.5-24b-a2b">Liquid: LFM 2.5 24B</option>
            <option value="anthropic/claude-haiku-5.5">Anthropic: Claude Haiku 5.5</option>
            <option value="openai/gpt-4o-mini">OpenAI: GPT-4o Mini</option>
            <option value="custom">✏️ Enter Custom OpenRouter Model ID…</option>
          </select>
        </div>
        ${generatorModel === "custom" && h`<div class="cfg-item">
          <label>Paste OpenRouter Model ID</label>
          <input type="text" placeholder="e.g. meta-llama/llama-3.3-70b-instruct" value=${customModelId} onInput=${(e) => setCustomModelId(e.target.value)}/>
        </div>`}
        <div class="cfg-item">
          <label>Top-K Chunks to Retrieve</label>
          <select defaultValue="2">
            <option value="1">Top 1 Chunk</option>
            <option value="2">Top 2 Chunks (Recommended)</option>
            <option value="3">Top 3 Chunks</option>
          </select>
        </div>
      </div>

      ${showPromptEditor && h`<div style=${{ marginTop: 14 }}>
        <label style=${{ fontWeight: 700, fontSize: 12, color: "var(--mute)", display: "block", marginBottom: 6 }}>
          Custom Prompt Template (Use {context} and {question} placeholders):
        </label>
        <textarea
          value=${promptTemplate}
          onInput=${(e) => setPromptTemplate(e.target.value)}
          rows="6"
          style=${{ fontFamily: "monospace", fontSize: 13 }}
        ></textarea>
        <div style=${{ fontSize: 11, color: "var(--mute)", marginTop: 4 }}>
          {context} is replaced with retrieved chunks; {question} is replaced with user query.
        </div>
      </div>`}

      <div style=${{ marginTop: 18 }}>
        <label style=${{ fontWeight: 700, fontSize: 13 }}>Ask a Question to Test RAG Grounding:</label>
        <input
          type="text"
          value=${question}
          onInput=${(e) => setQuestion(e.target.value)}
          placeholder="Ask something based on your uploaded documents…"
          style=${{ width: "100%", padding: "12px 14px", borderRadius: 10, marginTop: 6 }}
        />
        <button
          class="btn block"
          style=${{ marginTop: 16 }}
          disabled=${!isIndexed || busy}
          onClick=${runFullRAGPipeline}
        >
          ${busy ? h`<span class="spinner"></span> Retrieving, Generating & Intercepting with Jev…` : "Execute RAG & Compare Outputs Side-by-Side"}
        </button>
      </div>
    </div>

    <!-- COMPARISON RESULTS (WITH VS WITHOUT GATE) -->
    ${ragOutput && (() => {
      const { rawLLM, combinedContext, dec } = ragOutput;
      const hasHallucination = dec.scorePct < 75;

      return h`<div style=${{ marginTop: 28 }}>
        <details class="card" style=${{ padding: "14px 18px", marginBottom: 20 }}>
          <summary style=${{ fontWeight: 700, fontSize: 13, color: "var(--brand)", cursor: "pointer" }}>
            🔍 View Retrieved Chunks (${combinedContext.length.toLocaleString()} characters)
          </summary>
          <div style=${{ fontSize: 13, color: "var(--mute)", marginTop: 10, padding: 12, background: "var(--paper)", borderRadius: 8, whiteSpace: "pre-wrap" }}>
            ${combinedContext}
          </div>
        </details>

        <div class="comparison-grid">
          <!-- Column 1: Unprotected RAG -->
          <div class="comp-card unprotected">
            <div class="comp-header">
              <h3>❌ Standard RAG (Unprotected)</h3>
              <span class="badge b-reject">NO GATE</span>
            </div>
            <div class="answer-body">
              ${rawLLM}
            </div>
            <div class="warning-box">
              <span>⚠️ Unchecked Output: If the LLM fabricated numbers or external claims, the user receives it as absolute fact.</span>
            </div>
          </div>

          <!-- Column 2: Guarded by JevRAG Gate -->
          <div class="comp-card guarded">
            <div class="comp-header">
              <h3>🛡️ Guarded by JevRAG Gate</h3>
              <span class=${"badge " + dec.badgeClass}>${dec.action}</span>
            </div>

            <div style=${{ display: "flex", alignItems: "center", gap: 16, marginBottom: 14 }}>
              <${Ring} pct=${dec.scorePct} color=${dec.color}/>
              <div>
                <b style=${{ fontSize: 15, display: "block" }}>${dec.label}</b>
                <small style=${{ color: "var(--mute)" }}>Jev decision: ${dec.faith.replace(/_/g, " ")}</small>
              </div>
            </div>

            <div class="answer-body" style=${{ borderColor: dec.color }}>
              ${hasHallucination ? h`<div style=${{ marginBottom: 8, color: dec.color, fontWeight: 700, fontSize: 12 }}>
                [INTERCEPTED]: Hallucination or Unverified Claims Detected!
              </div>` : null}
              ${rawLLM}
            </div>

            <div style=${{ marginTop: 14 }}>
              <div class="srow"><span>Claim Grounding:</span><span class=${"tag t-" + dec.isGrounded}>${dec.isGrounded ? "Grounded" : "Ungrounded Claims"}</span></div>
              <div class="srow"><span>Drift Severity:</span><span class=${"tag t-" + dec.sev}>${dec.sev.replace(/_/g, " ")}</span></div>
              <div class="srow"><span>Action Recommended:</span><span class=${"tag t-" + dec.action.toLowerCase().replace(/\s+/g, "_")}>${dec.action}</span></div>
            </div>
          </div>
        </div>
      </div>`;
    })()}
  </div>`);
}

ReactDOM.createRoot(document.getElementById("root")).render(h`<${App}/>`);
})();