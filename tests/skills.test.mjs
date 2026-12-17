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
