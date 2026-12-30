// one_wait_check.js: ONE WAIT (infrabot v0.23.21). A tab that waits in a question of the browser goes on reading the store as
// it was when the question opened. A save made right after the answer wrote that old book over what another tab had saved since.
//
// Whole pages through tests/page_stub.js on one shared store, with its stand-in for a tab that waits (opts.asking), and a
// stand-in for the second store. Invented records only; no browser, no server.
// Run from the repo root:   node tests/one_wait_check.js
// Optional first argument: a path to a different infrabot.html to measure. Exit 0 on pass; exit 1 on any failure.
var stub=require('./page_stub.js'),html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var KEY='earthinfra_state_v01',LOCK='earthinfra_lock_v01',failures=0,checks=0;
async function attempt(name,fn){
  var r;try{r=await fn();}catch(e){r=String(e&&e.stack||e);}
  checks++;if(r!==true)failures++;console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,300)+']'));
}
var quiet=async function(){for(var i=0;i<12;i++)await new Promise(function(r){setImmediate(r);});}; // below: the second store, one for both tabs; mute, it never answers a read
function second(){
  var s={kept:new Map(),mute:false,open:function(){var req={};setImmediate(function(){
    req.result={createObjectStore:function(){},transaction:function(){var tx={};setImmediate(function(){if(tx.oncomplete)tx.oncomplete({});});tx.objectStore=function(){return {
      put:function(v,k){s.kept.set(k,v);},get:function(k){var r={};if(!s.mute)setImmediate(function(){r.result=s.kept.get(k);r.onsuccess();});return r;}};};return tx;}};
    req.onsuccess({});});return req;}};return s;}
// Tab one asks; tab two types what(two) while the question stands. Both have read the same book.
var one,two,store,idb;
async function tabs(what,opts){opts=opts||{};var b=stub.book();b.commsView='pipeline';store=new Map();store.set(KEY,JSON.stringify(b));idb=second();
  var open=function(o){var p=stub.open(html,Object.assign({storage:store,noDots:true},opts.alone?{}:{indexedDB:idb},o));p.run('buildMap=renderMapPins');return p;};
  two=open({});await quiet();one=open({staleFor:opts.staleFor,asking:function(){what(two);}});await quiet();two.run('saveState()');one.run('saveState()');await quiet();two.run('joinStoredBook()');
}
async function settle(){for(var i=0;i<12;i++){one.runTimers(60);await quiet();}two.run('saveState()');two.runTimers(60);await quiet();}
function get(p,code){return JSON.parse(p.run('JSON.stringify('+code+')'));}
function has(list,title){return [one,two].every(function(p){return get(p,'state.'+list+'.some(function(r){return r.title==='+JSON.stringify(title)+';})');})&&JSON.parse(store.get(KEY))[list].some(function(r){return r.title===title;});}
function type(p,id,v){var el=p.el(id);el.value=v;el.dispatchEvent({type:'input',bubbles:true});p.runTimers(600);}
function types(p){p.run('openInsightModal()');type(p,'i-title','Typed insight');p.run("hideModal('modal-insight');editingInsightId=null;openCommModal()");type(p,'k-title','Typed card');p.run('closeCommModal()');}
function edit(id,field,v){return function(p){p.run("openCommModal('"+id+"')");type(p,field,v);p.run('closeCommModal()');};}
function rec(p,id){return get(p,"state.comms.find(function(r){return r.id==='"+id+"';})||null");}  var del=function(id){return "editingCommId='"+id+"';deleteComm()";},lines=function(p){return p.el('merge-asks').textContent;};
var ASKS={ // every question that changes the book: how it is pressed, and what is true once the yes is saved
  deleteComm:[del('k3'),"!state.comms.some(function(r){return r.id==='k3';})"],deleteContact:["editingContactId='p1';deleteContact()","!state.network.some(function(r){return r.id==='p1';})"],
  deleteEvent:["editingEventId='e1';deleteEvent()","!state.events.some(function(r){return r.id==='e1';})"],deleteCall:["editingCallId='c1';deleteCall()","!state.calls.some(function(r){return r.id==='c1';})"],
  deleteArtifact:["editingArtifactId='a1';deleteArtifact()","!state.artifacts.some(function(r){return r.id==='a1';})"],deleteInsight:["editingInsightId='i1';deleteInsight()","!state.insights.some(function(r){return r.id==='i1';})"],
  blockHost:["blockHost('e1')",'state.blockedHosts.length>1'],unblockHost:["unblockHost('b1')","!state.blockedHosts.some(function(r){return r.id==='b1';})"],
  archiveComm:["archiveComm('k2')","state.comms.find(function(r){return r.id==='k2';}).status==='ghosted'"],reviveComm:["reviveComm('k4')","state.comms.find(function(r){return r.id==='k4';}).status==='sent'"],
  clearCouncilHistory:["openCouncil('comm','k1');clearCouncilHistory()","!state.councilHistory['comm:k1']"],wipeMemory:["openCouncil('comm','k1');wipeMemory()","!state.councilHistory['comm:k1']"],
  clearGroqKey:["state.groqKey='invented';clearGroqKey()",'!state.groqKey'],
  setCommStatus:["(function(k){k.sentDate='2026-01-05';k.status='replied';k.statusHistory=[{status:'sent',timestamp:'2026-01-05T18:00:00.000Z'},{status:'replied',timestamp:'2026-01-06T18:00:00.000Z'}];setCommStatus(k,'sent');saveState();})(state.comms.find(function(r){return r.id==='k5';}))","state.comms.find(function(r){return r.id==='k5';}).status==='sent'"]};

(async function(){
  for(var n of Object.keys(ASKS))await (async function(n){
    await attempt('Q1 '+n+': a card and an insight typed in the other tab while its question stands are in both tabs and the store after a yes, and the yes holds',async function(){
      await tabs(types);one.run(ASKS[n][0]);await settle();var held=[one,two].map(function(p){return get(p,ASKS[n][1]);});
      return one.confirms.length===1&&has('comms','Typed card')&&has('insights','Typed insight')&&held.join()==='true,true'||[one.confirms.length,has('comms','Typed card'),has('insights','Typed insight'),held].join(' ');
    });
  })(n);
  await attempt('Q2 a no writes nothing, and the next save does not lose what the other tab typed',async function(){
    await tabs(types);one.answer=false;var was;one.run('var saves_=0,save_=saveState;saveState=function(){saves_++;return save_();}');one.run(del('k3'));for(var i=0;i<3;i++){one.runTimers(60);await quiet();}was=one.run('saves_');one.run('saveState()');await settle();
    return was===0&&!!rec(one,'k3')&&has('comms','Typed card')&&has('insights','Typed insight')||[was,has('comms','Typed card')].join();
  });
  // The two copies differ on one record: the page's own joining decides, on the fresh book.
  var DIFFER=[['deleted here, changed there: it stays, and a line says so',edit('k3','k-hook','Changed there'),del('k3'),function(){return [one,two].every(function(p){return (rec(p,'k3')||{}).hook==='Changed there';})&&/came back/.test(lines(one));}],
    ['one field here, another there: both',edit('k2','k-hook','Changed there'),ASKS.archiveComm[0],function(){return [one,two].every(function(p){var r=rec(p,'k2');return r.hook==='Changed there'&&r.status==='ghosted';});}],
    ['the same field in both: one line asks',edit('k2','k-status','replied'),ASKS.archiveComm[0],function(){return /Which one stays/.test(lines(one)+lines(two));}],
    ['an insight deleted here, changed there: it stays, and a line says so',function(p){p.run("openInsightModal('i1')");type(p,'i-note','Changed there');p.run("hideModal('modal-insight');editingInsightId=null");},ASKS.deleteInsight[0],function(){return /Changed there/.test(one.run('JSON.stringify(state.insights)'))&&/came back/.test(lines(one));}],
    ['a council thread cleared here, longer there: it stays, whole',function(p){p.run("state.councilHistory['comm:k1'].push({timestamp:'t5',prompt:'Typed there',responses:[{slot:'A',text:'A reply'}]});saveState()");},ASKS.clearCouncilHistory[0],function(){return [one,two].every(function(p){return get(p,"(state.councilHistory['comm:k1']||[]).length")===5;});}]];
  for(var d of DIFFER)await (async function(d){await attempt('Q3 '+d[0],async function(){await tabs(d[1]);one.run(d[2]);await settle();return d[3]();});})(d);
  var book=function(){return JSON.parse(store.get(KEY));},kept=function(){return !book().comms.some(function(r){return r.id==='k3';});};
  await attempt('W1 the store turns fresh only after 300 ms: the save still waits for it',async function(){await tabs(types,{staleFor:300});one.run(del('k3'));await settle();return kept()&&has('comms','Typed card')&&has('insights','Typed insight')||'lost';});
  await attempt('W2 with no second store the save comes after the first 50 ms',async function(){await tabs(types,{alone:true});one.run(del('k3'));var at=kept();one.runTimers(50);await quiet();return !at&&kept()&&has('comms','Typed card')===has('insights','Typed insight')&&book().insights.length===3||[at,kept()].join();});
  await attempt('W3 a second store that never answers holds the save for two seconds and no longer',async function(){await tabs(types);idb.mute=true;one.run(del('k3'));await settle();var at=kept();one.runTimers(2000);await quiet();return !at&&kept()||[at,kept()].join();});
  await attempt('W4 a first store that never shows the newest save: the same two seconds',async function(){
    await tabs(types);one.run(del('k3'));idb.kept.set('main_at',Date.now()+1e6);for(var i=0;i<6;i++){one.runTimers(60);await quiet();}var at=kept();one.run('performance={now:(function(p){return function(){return p.now()+3000;};})(performance)}');one.runTimers(60);await quiet();return !at&&kept()||[at,kept()].join();
  });
  await attempt('W5 a second question asked while the first one\'s save waits: both hold, and the first wait does not end the second',async function(){
    await tabs(types);one.run(del('k3'));one.run(del('k4'));await settle();if(!kept()||rec(two,'k4')||!has('comms','Typed card'))return 'not both';
    await tabs(types,{alone:true});one.run('awaitNewest()');one.runTimers(50);one.run('awaitNewest()');await quiet();return one.run('_storeWait!==null')||'ended';
  });
  await attempt('W6 a form does not say SAVED before the held save is kept, and says it then, with a second question answered no meanwhile',async function(){
    await tabs(types);one.run("(function(k){k.sentDate='2026-01-05';k.status='replied';k.statusHistory=[{status:'sent',timestamp:'2026-01-05T18:00:00.000Z'},{status:'replied',timestamp:'2026-01-06T18:00:00.000Z'}];})(state.comms.find(function(r){return r.id==='k3';}));saveState();openCommModal('k3')");
    var word=function(){return one.el('autosave-comm').textContent.trim();};one.confirms.length=0;type(one,'k-status','sent');await quiet();var at=word();one.answer=false;one.run("confirm('Another')");await settle();return one.confirms.length===2&&at!=='SAVED'&&word()==='SAVED'||[one.confirms.length,at,word()].join();
  });
  await attempt('W7 a tab that closes while its save waits: the card is still there, and so is what the other tab typed',async function(){await tabs(types);one.run(del('k3'));one=two;two.run('saveState()');return !kept()&&has('comms','Typed card')&&has('insights','Typed insight')||'lost';});
  for(var c of [['W8 a question no list here names is waited for too',types],['W11 the clock is set back an hour while the question stands: the save still waits',function(p){types(p);one.run('Date.now=(function(d){return function(){return d()-36e5;};})(Date.now)');}]])await attempt(c[0],async function(){await tabs(c[1]);one.run("confirm('Anything');state.comms.find(function(r){return r.id==='k3';}).hook='After it';saveState()");await settle();return rec(two,'k3').hook==='After it'&&has('comms','Typed card')||'lost';});
  await attempt('W9 WIPE ALL DATA and IMPORT JSON replace the book at once, as before',async function(){
    await tabs(function(){});one.run('wipeAll()');var wiped=book().comms.length;await tabs(function(){});var b=stub.book();b.comms[0].title='From the backup';one.pick('import-file',JSON.stringify(b));return wiped===0&&book().comms[0].title==='From the backup'||[wiped,book().comms[0].title].join();
  });
  await attempt('W10 a yes inside 50 ms saves at once, and one after it waits',async function(){await tabs(types);two.run(del('k4'));var at=book().comms.some(function(r){return r.id==='k4';});one.run(del('k3'));return !at&&!kept()||[at,kept()].join();});
  console.log('\n'+(failures?'FAILURES: '+failures+' of '+checks:'ALL GREEN: '+checks+' checks'));if(failures)process.exit(1);
})();
