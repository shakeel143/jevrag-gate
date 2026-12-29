const JevCore = (() => {
  const stop = new Set("a an and are at be by do does for from how in is it of on or the to was what when where which who why with".split(" "));
  const tokens = text => (text.normalize("NFC").toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu)||[]).filter(w=>!stop.has(w));
  function chunkDocuments(docs, strategy="paragraph") {
    const chunks=[];
    for(const doc of docs) {
      const sections = strategy==="fixed" ? [doc.text] : doc.text.split(/\n\s*\n/);
      for(const section of sections) {
        const words=section.trim().split(/\s+/);
        for(let i=0;i<words.length;i+=250){
          const text=words.slice(i,i+300).join(" ");
          if(text) chunks.push({source:doc.name,text,words:tokens(text)});
          if(i+300>=words.length) break;
        }
      }
    }
    return chunks;
  }
  function retrieveRelevantChunks(chunks,query,k=2) {
    if(!chunks.length) return [];
    const terms=[...new Set(tokens(query))];
    const avg=chunks.reduce((n,c)=>n+c.words.length,0)/chunks.length||1;
    const idf=terms.map(t=>{
      const df=chunks.filter(c=>c.words.includes(t)).length;
      return Math.log(1+(chunks.length-df+0.5)/(df+0.5));
    });
    return chunks.map(c=>{
      const norm=1.2*(0.25+0.75*c.words.length/avg);
      const score=terms.reduce((s,t,i)=>{
        const tf=c.words.filter(w=>w===t).length;
        return s+idf[i]*tf*2.2/(tf+norm);
      },0);
      return {...c,score};
    }).filter(c=>c.score>0).sort((a,b)=>b.score-a.score).slice(0,k);
  }
  function val(x){
    if(x && typeof x==="object") x=x.choice??x.noul??x.score??x.label;
    if(x && typeof x==="object") x=x.choice??x.label;
    return ["boolean","number","string"].includes(typeof x)?String(x).trim().toLowerCase().replace(/\s+/g,"_"):"unknown";
  }
  function calculateDecision(a){
    const faith=val(a?.faithfulness), action=val(a?.gate_action);
    const g=val(a?.is_grounded);
    const grounding=["supported","true"].includes(g)?"Supported":["unsupported","false"].includes(g)?"Unsupported":"Unknown";
    const s=val(a?.hallucination_severity);
    const sev=["grounded","mild_extrapolation","pure_fabrication"].includes(s)?s:"unknown";
    const recommendation=["pass_to_user","flag_warning","block_and_regenerate"].includes(action)?action:"unknown";
    const reasons=[];
    if(grounding!=="Supported") reasons.push("Grounding is "+grounding.toLowerCase());
    if(faith!=="fully_faithful") reasons.push("Faithfulness is "+faith.replace(/_/g," "));
    if(sev!=="grounded") reasons.push("Severity is "+sev.replace(/_/g," "));
    if(action!=="pass_to_user") reasons.push("Recommendation is "+recommendation.replace(/_/g," "));
    const block=action==="block_and_regenerate"||faith==="contradicted"||sev==="pure_fabrication";
    const pass=action==="pass_to_user"&&faith==="fully_faithful"&&sev==="grounded"&&grounding==="Supported";
    const status=block?["BLOCK","Answer withheld","b-block","#b91c1c"]:pass?["PASS","Evidence supports answer","b-pass","#15803d"]:["REVIEW","Insufficient or conflicting signals","b-warn","#b45309"];
    return {action:status[0],label:status[1],badgeClass:status[2],color:status[3],faith,sev,grounding,recommendation,reason:reasons.join(". ")||"All four signals agree."};
  }
  return {chunkDocuments,retrieveRelevantChunks,calculateDecision};
})();
if(typeof module!=="undefined") module.exports=JevCore;
