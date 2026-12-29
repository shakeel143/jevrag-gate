/* JevRAG Gate — 2-Phase RAG Experimentation Studio with BM25 & Prompt Editor
   Developed by Shakeel Ahmed Sanjrani */
(() => {
const { useState } = React;
const h = htm.bind(React.createElement);
const PROXY = "https://square-dawn-54f7.shakeelahmedsanjrani.workers.dev/";
const LINKS = { hf: "https://huggingface.co/shakeel143", gh: "https://github.com/shakeel143", mail: "mailto:shakeelsanjrani143@gmail.com" };

const {chunkDocuments,retrieveRelevantChunks,calculateDecision}=JevCore;
try { localStorage.removeItem("jevrag_key"); } catch {}
const cleanKey=k=>k.trim().replace(/^bearer +/i,"");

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
    name: "Fictional_Admissions_2024.txt",
    text: `EXAMPLE UNIVERSITY (FICTIONAL) ADMISSION POLICY:
1. Eligibility: Applicants must have completed intermediate education (Pre-Engineering / Computer Science) with a minimum of 60% aggregate marks by June 2024.
2. Deadline: The university admission portal strictly closes on 30 November 2024 at 23:59 PST. Late submissions with fee fines are strictly rejected.
3. Scholarship: All open-merit students ranking in the top 10 receive a 50% tuition waiver for the first 2 semesters.
4. Hostel Allotment: Hostel rooms are assigned purely on domicile distance (>150 km) with a refundable caution deposit of Rs. 10,000.
5. Refund Policy: Tuition fees are 100% refundable if admission is withdrawn within the first week of orientation.`
  }
];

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
    throw new Error("Generator returned HTTP "+res.status);

  }
  const json = await res.json();
  const answer=json.choices?.[0]?.message?.content;
  if(typeof answer!=="string"||!answer.trim()||answer.length>4000) throw new Error("Empty or oversized answer. Try a shorter response.");
  return answer;
}

// 2. Intercept & Verify via Jev SystemOne
async function callJevGate(provider, apiKey, context, answer) {
  const q = {
    is_grounded: {
      type: "choice",
      instructions: "Is every factual claim in the generated answer supported by the retrieved context?",
      criteria: { supported: "All statements backed by context.", unsupported: "Contains ungrounded or external claims." }
    },
    hallucination_severity: {
      type: "choice",
      instructions: "Severity of hallucination or drift from source context.",
      criteria: {grounded:"All claims supported", mild_extrapolation:"Adds unsupported detail", pure_fabrication:"Fabricated answer"}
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

const KeyForm=({onSave,onCancel,first})=>{
 const [gen,G]=useState(""), [gate,K]=useState(""), [direct,D]=useState(false);
 const ok=/^sk-or-\S+$/.test(cleanKey(gen))&&(!direct||(cleanKey(gate)&&!cleanKey(gate).startsWith("sk-or-")));
 return h`<div>
 <label>OpenRouter key for generation<input type="password" autoComplete="off" value=${gen} onInput=${e=>G(e.target.value)}/></label>
 <label><input type="checkbox" checked=${direct} onChange=${e=>D(e.target.checked)}/> Use a separate TypeSafe key via the project's Cloudflare Worker</label>
 ${direct&&h`<label>TypeSafe key<input type="password" autoComplete="off" value=${gate} onInput=${e=>K(e.target.value)}/></label>`}
 <p>OpenRouter receives the prompt and excerpts. The evaluator receives excerpts and the answer via OpenRouter or the selected Worker. Only use sample data. Refresh to clear keys.</p>
 <button class="btn" disabled=${!ok} onClick=${()=>onSave(cleanKey(gen),direct?cleanKey(gate):"")}>Use for this session</button>
 ${!first&&h`<button class="btn ghost" onClick=${onCancel}>Cancel</button>`}
 </div>`;
};

function App() {
  const [key,setKey]=useState(""),[evalKey,setEvalKey]=useState("");
  const provider=evalKey?"typesafe":"openrouter";

  const [keyModal, setKeyModal] = useState(false);

  // Phase 1: Documents & retrieval
  const [docs, setDocs] = useState([]);
  const [strategy,pick]=useState("paragraph"),[topK,limit]=useState(2);

  const [indexedChunks, setIndexedChunks] = useState([]);

  // Phase 2: RAG Pipeline Configuration
  const [generatorModel, setGeneratorModel] = useState("openrouter/free");
  const [customModelId, setCustomModelId] = useState("");
  const [promptTemplate, setPromptTemplate] = useState(DEFAULT_PROMPT_TEMPLATE);
  const [showPromptEditor, setShowPromptEditor] = useState(false);
  const [question, setQuestion] = useState("What is the admission deadline and are late submissions accepted?");

  // Execution & Comparison State
  const [manual,mode]=useState(false),[draft,write]=useState("");
  const [busy, setBusy] = useState(false);
  const [ragOutput, setRagOutput] = useState(null);
  const [toast, setToast] = useState(null);

  const say = (msg, err) => { setToast({ msg, err }); setTimeout(() => setToast(null), 4000); };
  const saveKey=(k,g)=>{setKey(k);setEvalKey(g);setKeyModal(false);setRagOutput(null);};

  const handleMultipleFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const newDocs = [];
    for (const f of files) {
      try {
        let text = "";
        if(f.size>5000000) throw new Error("Maximum 5 MB per file.");
        const name=f.name.toLowerCase();
        if(name.endsWith(".pdf")){
          const base="https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/";
          const pdfjsLib=await import(base+"pdf.min.mjs");
          pdfjsLib.GlobalWorkerOptions.workerSrc=base+"pdf.worker.min.mjs";
          const pdf=await pdfjsLib.getDocument({data:await f.arrayBuffer(),isEvalSupported:false}).promise;
          for (let i = 1; i <= pdf.numPages; i++) text += (await (await pdf.getPage(i)).getTextContent()).items.map(x => x.str).join(" ") + "\n";
        } else if(name.endsWith(".docx")){
          const res = await mammoth.extractRawText({ arrayBuffer: await f.arrayBuffer() });
          text = res.value || "";
        } else if(name.endsWith(".txt")) text=await f.text();
        else throw new Error("Unsupported format");
        if(!text.trim()) throw new Error("No text found. Scanned files need OCR.");

        newDocs.push({ name: f.name, text, size: f.size });
      } catch (err) {
        return say("Could not read "+f.name+" — "+err.message,true);
      }
    }
    setDocs(prev => [...prev, ...newDocs]);
    setIndexedChunks([]);setRagOutput(null);
    say(`Added ${newDocs.length} document(s). Click 'Build index' to index.`);
  };

  const loadSampleDocs = () => {
    setDocs(SAMPLE_DOCS);
    setIndexedChunks([]);setRagOutput(null);
    say("Loaded fictional admissions example.");
  };

  const removeDoc = (idx) => {
    setDocs(docs.filter((_, i) => i !== idx));
    setIndexedChunks([]);setRagOutput(null);
  };

  const buildIndex = () => {
    if (!docs.length) return say("Please upload at least one document first.", true);
    const chunks=chunkDocuments(docs,strategy);
    setIndexedChunks(chunks);
    setRagOutput(null);
    say(chunks.length+" chunks indexed");

  };

  const runFullRAGPipeline = async () => {
    if (!indexedChunks.length) return say("Please complete Step 1: Build index first.", true);
    if (!question.trim()) return say("Please enter a question to ask.", true);
    setRagOutput(null); setBusy(true);
    try {
      const activeModel = generatorModel === "custom" ? customModelId.trim() : generatorModel;
      if (!manual && !activeModel) throw new Error("Please specify a valid model ID.");

      const retrieved=retrieveRelevantChunks(indexedChunks,question,topK);
      if(!retrieved.length) throw new Error("No matching evidence. No API call made.");
      const combinedContext = retrieved.map(r => r.text).join("\n\n---\n\n");

      if(combinedContext.length>8000) throw new Error("Reduce top K or shorten the documents.");
      if(!manual && (!promptTemplate.includes("{context}")||!promptTemplate.includes("{question}"))) throw new Error("Both template placeholders are required.");
      const finalPrompt=promptTemplate.replace(/[{](context|question)[}]/g,(_,k)=>k==="context"?combinedContext:question);

      if(manual&&!draft.trim()) throw new Error("Enter an answer to evaluate.");
      const rawLLM = manual ? draft.trim() : await callLLM(key, activeModel, finalPrompt);
      const jevAnswers=await callJevGate(provider,evalKey||key,combinedContext,rawLLM);
      const dec = calculateDecision(jevAnswers);

      setRagOutput({
        question,
        combinedContext,
        retrieved,
        rawLLM,
        manual,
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
        <span class="brand-sub">RAG Studio: BM25 index + Prompt Lab + Jev Guardrail</span>
      </span>
    </button>
    ${key && h`<button class="pill" onClick=${() => setKeyModal(true)}><span class="dot"></span>Key set · ${provider === "openrouter" ? "OpenRouter" : "TypeSafe"}</button>`}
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
      <p class="lead">Keys stay in page memory. Live requests may cost credits.</p>
      <${KeyForm} provider=${provider} keyVal="" first onSave=${saveKey}/>
    </div>`);
  }

  const isIndexed = indexedChunks.length > 0;

  return wrap(h`<div>
    <h1>Interactive RAG Studio & Decision Gatekeeper</h1>
    <p class="lead">Rank passages locally with BM25 and check the generated answer against the retrieved text.</p>

    <!-- Phase Stepper -->
    <div class="stepper">
      <div class=${"step-item " + (!isIndexed ? "active" : "done")}>
        <span class="step-num">${isIndexed ? "✓" : "1"}</span>
        <span>Phase 1: Ingest & Build index (${docs.length} docs, ${indexedChunks.length} chunks)</span>
      </div>
      <div class=${"step-item " + (isIndexed ? "active" : "")}>
        <span class="step-num">2</span>
        <span>Phase 2: Prompt Engineering, Chat & Compare Outputs</span>
      </div>
    </div>

    <!-- PHASE 1: INGEST & BM25 INDEX -->
    <div class="card">
      <div style=${{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
        <h2>Phase 1: Ingest Documents & Build index</h2>
        <button class="btn ghost sm" onClick=${loadSampleDocs}>📁 Load Sample University Docs</button>
      </div>
      <p style=${{ fontSize: 13, color: "var(--mute)", margin: "4px 0 16px" }}>Upload multiple custom files (.pdf, .docx, .txt). They are parsed and chunked locally in browser.</p>

      <label class="drop has">
        <input type="file" multiple accept=".pdf,.docx,.txt" style=${{ display: "none" }} onChange=${handleMultipleFiles}/>
        <div style=${{ fontSize: 32, marginBottom: 6 }}>📚</div>
        <b>Click to choose multiple documents (.pdf, .docx, .txt)</b>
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
          <label>Retrieval</label><p>BM25 · local keyword ranking</p>

        </div>
        <div class="cfg-item">
          <label>Chunking Strategy</label>
          <select value=${strategy} onChange=${e=>{pick(e.target.value);setIndexedChunks([]);setRagOutput(null)}}>
            <option value="paragraph">Paragraph Semantic Boundary (Recommended)</option>
            <option value="fixed">Fixed 300 words with 50-word overlap</option>
          </select>
        </div>
        <div class="cfg-item" style=${{ display: "flex", alignItems: "flex-end" }}>
          <button class="btn block" disabled=${!docs.length} onClick=${buildIndex}>
            Build index (${docs.length} docs)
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
            <option value="openrouter/free">OpenRouter free model router</option>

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
          <select value=${topK} onChange=${e=>limit(Number(e.target.value))}>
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
          disabled=${busy} value=${question}
          onInput=${(e) => {setQuestion(e.target.value);setRagOutput(null)}}
          placeholder="Ask something based on your uploaded documents…"
          style=${{ width: "100%", padding: "12px 14px", borderRadius: 10, marginTop: 6 }}
        />
        <div style=${{marginTop:14}}>
          <label><input type="checkbox" checked=${manual} disabled=${busy} onChange=${e=>{mode(e.target.checked);setRagOutput(null)}}/> Test a fixed answer · skip generator</label>
          ${manual&&h`<textarea aria-label="Fixed answer" placeholder="Answer for Jev to check against the retrieved evidence" rows="3" maxLength="4000" value=${draft} disabled=${busy} onInput=${e=>{write(e.target.value);setRagOutput(null)}} style=${{width:"100%"}}/>`}
        </div>
        <button
          class="btn block"
          style=${{ marginTop: 16 }}
          disabled=${!isIndexed || busy}
          onClick=${runFullRAGPipeline}
        >
          ${busy ? h`<span class="spinner"></span> Evaluating…` : manual ? "Evaluate fixed answer" : "Execute RAG & Compare Outputs Side-by-Side"}
        </button>
      </div>
    </div>

    <!-- COMPARISON RESULTS (WITH VS WITHOUT GATE) -->
    ${ragOutput && (() => {
      const { rawLLM, combinedContext, dec } = ragOutput;

      return h`<div style=${{ marginTop: 28 }}>
        <details class="card" style=${{ padding: "14px 18px", marginBottom: 20 }}>
          <summary style=${{ fontWeight: 700, fontSize: 13, color: "var(--brand)", cursor: "pointer" }}>
            Retrieved sources · ${ragOutput.retrieved.map(r=>r.source).join(", ")}
          </summary>
          <div style=${{ fontSize: 13, color: "var(--mute)", marginTop: 10, padding: 12, background: "var(--paper)", borderRadius: 8, whiteSpace: "pre-wrap" }}>
            ${combinedContext}
          </div>
        </details>

        <div class="comparison-grid">
          <!-- Column 1: Unprotected RAG -->
          <div class="comp-card unprotected">
            <div class="comp-header">
              <h3>${ragOutput.manual?"Fixed test answer":"Generator output"}</h3>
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

              <div>
                <b style=${{ fontSize: 15, display: "block" }}>${dec.label}</b>
                <small style=${{ color: "var(--mute)" }}>Faithfulness · ${dec.faith.replace(/_/g, " ")}</small>
              </div>
            </div>

            <div class="answer-body" style=${{ borderColor: dec.color }}>
              ${dec.action==="PASS" ? rawLLM : "Answer withheld. Review the evidence and raw output before using it."}

            </div>

            <div style=${{ marginTop: 14 }}>
              <div class="srow"><span>Claim grounding</span><strong>${dec.grounding}</strong></div>
              <div class="srow"><span>Drift severity</span><strong>${dec.sev.replace(/_/g," ")}</strong></div>
              <div class="srow"><span>Evaluator recommendation</span><strong>${dec.recommendation.replace(/_/g," ")}</strong></div>
              <div class="srow"><span>Local decision</span><strong>${dec.action}</strong></div>
              <p>${dec.reason}</p>
            </div>
          </div>
        </div>
      </div>`;
    })()}
  </div>`);
}

ReactDOM.createRoot(document.getElementById("root")).render(h`<${App}/>`);
})();
