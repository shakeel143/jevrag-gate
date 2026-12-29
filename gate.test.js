const test=require('node:test');
const assert=require('node:assert/strict');
const {chunkDocuments,retrieveRelevantChunks,calculateDecision}=require('./gate.js');
const ok={is_grounded:{noul:true},gate_action:{choice:'pass_to_user'},faithfulness:'fully_faithful',hallucination_severity:{choice:'grounded'}};
for (const [name,fields,result] of [
 ['consistent',{},'PASS'],['contradiction',{faithfulness:'contradicted'},'BLOCK'],
 ['explicit block',{gate_action:'block_and_regenerate'},'BLOCK'],
 ['fabrication',{hallucination_severity:{choice:'pure_fabrication'}},'BLOCK'],
 ['ungrounded',{is_grounded:false},'REVIEW'],['missing severity',{hallucination_severity:null},'REVIEW'],
 ['missing action',{gate_action:undefined},'REVIEW'],['invalid severity',{hallucination_severity:0.2},'REVIEW']
])test(name,()=>assert.equal(calculateDecision({...ok,...fields}).action,result));
const chunks=chunkDocuments([{name:'policy',text:'Shipping takes two days.\n\nRefunds take 30 days.\n\nواپسي'}]);
test('unrelated',()=>assert.deepEqual(retrieveRelevantChunks(chunks,'warranty'),[]));
test('Sindhi',()=>assert.equal(retrieveRelevantChunks(chunks,'واپسي')[0].text,'واپسي'));
test('top K',()=>assert.equal(retrieveRelevantChunks(chunks,'days',1).length,1));
test('short words',()=>assert.equal(retrieveRelevantChunks(chunks,'30')[0].text,'Refunds take 30 days.'));
test('overlap',()=>assert.equal(chunkDocuments([{text:'test '.repeat(320)}],'fixed')[1].words.length,70));
test('four named choices',()=>assert.equal(calculateDecision({is_grounded:{choice:'supported'},faithfulness:{choice:'fully_faithful'},gate_action:{choice:'pass_to_user'},hallucination_severity:{choice:'grounded'}}).action,'PASS'));
test('review preserves reported grounding',()=>assert.equal(calculateDecision({...ok,gate_action:'flag_warning'}).grounding,'Supported'));
test('missing grounding is unknown',()=>assert.equal(calculateDecision({...ok,is_grounded:null}).grounding,'Unknown'));
test('explicit unsupported stays unsupported',()=>assert.equal(calculateDecision({...ok,is_grounded:{choice:'unsupported'}}).grounding,'Unsupported'));
test('legacy scores are never silently rounded',()=>{
 for(const score of [0,0.01,0.02,0.11,0.33,0.58,0.85,1,2]) assert.equal(calculateDecision({...ok,hallucination_severity:{score}}).action,'REVIEW');
});
