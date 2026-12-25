// reply_name_check.js: A REPLY CARRIES THE NAME OF THE MODEL THAT GAVE IT
// (infrabot v0.23.10). When a model has left the catalog and another answers in
// its slot, the record, the panel, the transcript and the copied text name the
// one that answered, and that one is told its own name.
//
// Runs the whole page through tests/page_stub.js with a stand-in for the model
// provider: invented models, invented replies, no real request.
//
// Run from the repo root:   node tests/reply_name_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var stub=require('./page_stub.js');
var html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var failures=0,checks=0;
async function attempt(name,fn){
  var r;try{r=await fn();}catch(e){r=String(e&&e.message||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,300)+']'));
}
async function quiet(){for(var i=0;i<30;i++)await new Promise(function(r){setImmediate(r);});}
// The provider: the models it lists now, and what each call asked.
function provider(list){
  var s={list:list,calls:[],parked:[],hold:false};
  var answer=function(status,obj){var t=JSON.stringify(obj),a={ok:status===200,status:status,headers:{get:function(){return null;}},text:function(){return Promise.resolve(t);},json:function(){return Promise.resolve(JSON.parse(t));}};a.clone=function(){return a;};return a;};
  s.fetch=function(url,o){
    if(/\/models$/.test(url))return Promise.resolve(answer(200,{data:s.list.map(function(id){return {id:id,active:true,context_window:131072,max_completion_tokens:8192,created:1};})}));
    if(!/chat\/completions$/.test(url))return Promise.resolve(answer(404,{}));
    var b=JSON.parse(o.body);s.calls.push(b);
    var go=function(){return s.list.indexOf(b.model)<0?answer(404,{error:{message:'gone'}}):answer(200,{model:b.model,choices:[{message:{content:'Said by '+b.model}}]});};
    return s.hold?new Promise(function(r){s.parked.push(function(){r(go());});}):Promise.resolve(go());
  };
  return s;
}
var OLD_A='openai/gpt-oss-120b',OLD_B='qwen/qwen3.8-27b',NEW_A='openai/gpt-oss-240b',NEW_B='qwen/qwen4-30b';
async function open(srv){
  var b=stub.book();b.councilHistory={};b.models={a:OLD_A,b:OLD_B};b.groqKey='invented-key-for-the-check';
  var m=new Map();m.set('earthinfra_state_v01',JSON.stringify(b));var p=stub.open(html,{storage:m,fetch:srv.fetch,noDots:true});p.run('buildMap=renderMapPins');await quiet();
  p.run("openCouncil('comm','k1')");return p;
}
function fire(p,slot,text){p.el('council-prompt').value=text||'A question';p.run("fireSlot('"+slot+"')");}
function turns(p){return JSON.parse(p.run("JSON.stringify(state.councilHistory['comm:k1'].map(function(x){return x.responses[0];}))"));}
function label(p,id){return p.run('modelLabel('+JSON.stringify(id)+')');}
function opening(call){return call.messages[0].content.slice(0,60);}

(async function(){
  var srv,p;
  await attempt('N1 a model that is there: the reply carries its name',async function(){
    srv=provider([OLD_A,OLD_B]);p=await open(srv);fire(p,'a');await quiet();var t=turns(p)[0];
    return t.model===OLD_A&&t.modelLabel===label(p,OLD_A)&&t.text==='Said by '+OLD_A||JSON.stringify(t);
  });
  await attempt('N2 a model that has left, another in its slot answers: the record names the one that answered',async function(){
    srv.list=[NEW_A,OLD_B];fire(p,'a','A second question');await quiet();var t=turns(p)[1];
    return t.text==='Said by '+NEW_A&&t.model===NEW_A&&t.modelLabel===label(p,NEW_A)||JSON.stringify(t);
  });
  await attempt('N3 the transcript and the copied text say the same, and the earlier exchange stays as it was',async function(){
    var t=p.run('councilTranscriptText()');p.run("copyResponseAtIndex('a',1,null)");
    var ok=t.indexOf(label(p,OLD_A)+':\nSaid by '+OLD_A)>0&&t.indexOf(label(p,NEW_A)+':\nSaid by '+NEW_A)>0;
    return ok&&p.copied==='—'+label(p,NEW_A)+': Said by '+NEW_A&&turns(p)[0].model===OLD_A||p.copied+' // '+t.slice(-300);
  });
  await attempt('N4 the one that answers is told its own name',async function(){
    var last=srv.calls[srv.calls.length-1];return last.model===NEW_A&&opening(last).indexOf('You are '+label(p,NEW_A)+'.')===0||opening(last);
  });
  await attempt('N5 it is still so after a reload',async function(){
    var q=stub.open(html,{storage:p.storage,fetch:srv.fetch,noDots:true});await quiet();var t=turns(q)[1];return t.model===NEW_A&&t.modelLabel===label(q,NEW_A)||JSON.stringify(t);
  });
  await attempt('N6 both slots at once, both models gone: each reply carries its own slot\'s new model',async function(){
    srv=provider([OLD_A,OLD_B]);p=await open(srv);srv.list=[NEW_A,NEW_B];srv.hold=true;fire(p,'a','To one');fire(p,'b','To the other');await quiet();
    if(srv.parked.length!==2)return 'calls out: '+srv.parked.length;srv.hold=false;srv.parked.forEach(function(go){go();});await quiet();
    var t=turns(p).map(function(x){return x.slot+' '+x.model+' '+x.modelLabel+' '+x.text;}).join(' | ');
    var want=[['A',NEW_A],['B',NEW_B]].map(function(x){return x[0]+' '+x[1]+' '+label(p,x[1])+' Said by '+x[1];}).join(' | ');return t===want||t;
  });
  await attempt('N6b the same, one answered whole before the other hears that its model has left',async function(){
    srv=provider([OLD_A,OLD_B]);p=await open(srv);srv.list=[NEW_A,NEW_B];srv.hold=true;fire(p,'a','To one');fire(p,'b','To the other');await quiet();srv.hold=false;srv.parked[0]();await quiet();srv.parked[1]();await quiet();
    var t=turns(p).map(function(x){return x.model+' '+x.text;}).join(' | ');return t===NEW_A+' Said by '+NEW_A+' | '+NEW_B+' Said by '+NEW_B||t;
  });
  await attempt('N7 the catalog refreshed and the slot moved before the answer comes: the reply is the asked model\'s',async function(){
    srv=provider([OLD_A,OLD_B]);p=await open(srv);srv.hold=true;fire(p,'a');await quiet();
    var go=srv.parked.shift();p.run("state.models.a="+JSON.stringify(NEW_A)+";refreshCouncilUI()");go();await quiet();var t=turns(p)[0];
    return t.model===OLD_A&&t.modelLabel===label(p,OLD_A)&&t.text==='Said by '+OLD_A||JSON.stringify(t);
  });
  await attempt('N8 a model that has left and none to take its place: the error says so, under the name that was asked',async function(){
    srv=provider([OLD_A,OLD_B]);p=await open(srv);srv.list=[OLD_B];fire(p,'a');await quiet();var t=turns(p)[0];
    return t.error===true&&t.model===OLD_A&&/no replacement/.test(t.text)||JSON.stringify(t);
  });

  console.log('');
  console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
  if(failures)process.exitCode=1;
})().catch(function(e){console.log('FAIL  the check itself: '+e.stack);process.exitCode=1;});
