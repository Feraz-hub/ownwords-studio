import {test} from "node:test";
import assert from "node:assert/strict";
import {voiceMatch,wordsKept,meaningChecks,learnSkills,buildRewriteRequest,BROWSER_MODEL} from "../ui/voice-ai.js";
const samples=["school","work"].map(place=>({text:("i think we might take the bus to "+place+" today. ").repeat(9)}));
const state={samples,edits:[],preferences:""};
test("repeated voice habits can be muted independently",()=>{
 const draft={text:"We leave tomorrow.",mode:"Everyday"};
 const prompt=s=>buildRewriteRequest(s,draft,BROWSER_MODEL).messages[0].content;
 assert.match(prompt(state),/lowercase sentence/);
 assert.doesNotMatch(prompt({...state,disabledSkills:["lower"]}),/lowercase sentence/);
 assert.equal(learnSkills({...state,samples:samples.slice(0,1)}).length,0);
});
test("style comparison requires evidence and rewards shared sentence patterns",()=>{
 const similar="i think we might take the bus to town today. ".repeat(4);
 assert.equal(voiceMatch(samples,[],"Too short."),null);
 assert.equal(voiceMatch([samples[0]],[],similar),null);
 const close=voiceMatch(samples,[],similar).percent;
 assert.ok(close>voiceMatch(samples,[],"Why are strangers waiting outside? ".repeat(8)).percent && close<=100);
});
test("meaning checks and retention are distinct from voice similarity",()=>{
 assert.deepEqual(meaningChecks("I might not pay 500.","I will pay 50."),["numbers","negation","certainty"]);
 assert.deepEqual(wordsKept("I like it.","I like like like."),{kept:2,total:3});
});

import {sections, protectedChanges, argumentHabits} from "../ui/voice-ai.js";
test("long research sections reassemble without losing spacing or citations",()=>{
 const text=("  Why does this matter? For example, the study might be wrong [7].\n\n").repeat(1000);
 for(const limit of [1500,4000]){
  const parts=sections(text,limit);
  assert.ok(parts.length>10 && parts.every(p=>p.body.length<=limit));
  assert.equal(parts.map(p=>p.prefix+p.body+p.suffix).join(""),text);
 }
 assert.ok(protectedChanges("A claim (Lee, 2020).","A claim (Ali, 2020).").includes("citations or quotations"));
});
test("argument flow needs separate examples and respects muted skills",()=>{
 const samples=[{text:"Is that fair? For example, consider the cost."},{text:"Why wait? For instance, the bridge is closed."}];
 assert.equal(argumentHabits(samples.slice(0,1),[]).length,0);
 const skill=argumentHabits(samples,[])[0];
 assert.match(skill.rule,/question → example/);
 const draft={text:"The next issue.",previous:"Previous paragraph.",mode:"Everyday"};
 const prompt=buildRewriteRequest({samples,edits:[],preferences:"",disabledSkills:[skill.id]},draft,BROWSER_MODEL).messages[0].content;
 assert.doesNotMatch(prompt,/question → example/);
 assert.match(prompt,/Previous paragraph/);
});
