// two_tabs_check.js: TWO TABS, ONE BOOK (infrabot v0.23.8). Two tabs of one
// browser keep one stored book. A tab that finds another tab's book in the
// store joins it with its own before it saves: what each tab made, changed or
// deleted stands, in both.
//
// Runs whole pages through tests/page_stub.js on one shared store, with no
// server, so the store is all they have. Invented records only; no browser.
//
// Run from the repo root:   node tests/two_tabs_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var stub=require('./page_stub.js');
var html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var KEY='earthinfra_state_v01',BACKUP='earthinfra_state_backup_v01',failures=0,checks=0;
function attempt(name,fn){
  var r;try{r=fn();}catch(e){r=String(e&&e.message||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,300)+']'));
}
function open(store){var p=stub.open(html,{storage:store,noDots:true});p.run('buildMap=renderMapPins');return p;}
function start(change){
  var b=stub.book();b.councilHistory={};b.commsView='pipeline';var now=b.comms[1].createdAt;if(change)change(b);
  return JSON.stringify(b).split(now).join(new Date(Date.parse(now)-3600000).toISOString());
}
// Two tabs on one store, both open before either does a thing.
var one,two,store;
function tabs(change){store=new Map();store.set(KEY,start(change));one=open(store);two=open(store);}
function again(){one=open(store);two=open(store);}
function get(p,code){return JSON.parse(p.run('JSON.stringify('+code+')'));}
function rec(p,list,id){return get(p,'state.'+list+'.find(function(r){return r.id==="'+id+'";})||null');}
function has(p,list,title){return get(p,'state.'+list+'.filter(function(r){return (r.title||r.name||r.company||r.label)==='+JSON.stringify(title)+';}).length');}
function type(p,id,v){var el=p.el(id);el.value=v;el.dispatchEvent({type:'input',bubbles:true});}
function wait(p){p.runTimers(600);}
function edit(p,id,field,text){p.run("openCommModal('"+id+"')");type(p,field,text);p.run('closeCommModal()');}
function anySave(p){edit(p,'k5','k-subject','Any save '+Math.random());}
function lines(p){return p.el('merge-asks').textContent;}

attempt('W1 a new card in one tab, any save in the other, the first opened again: the card is there, in both',function(){
  tabs();one.run('openCommModal()');type(one,'k-title','Made in tab one');one.run('closeCommModal()');anySave(two);
  if(has(two,'comms','Made in tab one')!==1)return 'the second tab does not have it';
  again();return has(one,'comms','Made in tab one')===1&&has(two,'comms','Made in tab one')===1||'gone after opening again';
});
attempt('W2 a deletion in one tab holds through a save in the other',function(){
  tabs();one.run("editingCommId='k3';deleteComm()");anySave(two);var held=!rec(two,'comms','k3');again();
  return held&&!rec(one,'comms','k3')||'it is there';
});
attempt('W3 a form open in one tab, a reply marked in the other: both stand, and the open form shows the new status',function(){
  tabs();two.run("openCommModal('k2')");one.run("setCommStatus(state.comms.find(function(c){return c.id==='k2';}),'replied');saveState()");
  type(two,'k-hook','Typed in the open form');wait(two);var shown=two.el('k-status').value;two.run('closeCommModal()');again();
  var r=rec(one,'comms','k2');return r.hook==='Typed in the open form'&&r.status==='replied'&&r.statusHistory.length===3&&shown==='replied'||JSON.stringify([r.hook,r.status,r.statusHistory.length,shown]);
});
attempt('W4 one field changed in both tabs: the later save stays, and a line shows the other',function(){
  tabs();edit(one,'k2','k-hook','From tab one');edit(two,'k2','k-hook','From tab two');
  return rec(two,'comms','k2').hook==='From tab two'&&/From tab one/.test(lines(two))||rec(two,'comms','k2').hook+' / '+lines(two);
});
attempt('W5 deleted in one tab and changed in the other: the change stays, and a line says so',function(){
  tabs();one.run("editingCommId='k3';deleteComm()");edit(two,'k3','k-hook','Changed in tab two');again();
  return !!rec(one,'comms','k3')&&rec(one,'comms','k3').hook==='Changed in tab two'&&/Card k3/.test(lines(one))||'gone, or no line: '+lines(one);
});
attempt('W6 every kind of record made in each tab in turn is in the book',function(){
  tabs();var make={
    network:function(p,t){p.run('openContactModal()');type(p,'c-name',t);wait(p);p.run("hideModal('modal-contact');editingContactId=null");},
    events:function(p,t){p.run('openEventModal()');type(p,'ev-title',t);type(p,'ev-why','A reason');p.run('saveEvent()');},
    calls:function(p,t){p.run('openCallModal()');type(p,'cl-company',t);type(p,'cl-hook','A hook');p.run('saveCall()');},
    artifacts:function(p,t){p.run('openArtifactModal()');type(p,'ar-title',t);type(p,'ar-why','It earned it');p.run('saveArtifact()');},
    insights:function(p,t){p.run('openInsightModal()');type(p,'i-title',t);wait(p);p.run("hideModal('modal-insight');editingInsightId=null");},
    worldClocks:function(p,t){p.run('openClockModal()');type(p,'clock-label',t);p.run('saveClock()');},
    blockedHosts:function(p,t){p.run('addBlockedHost('+JSON.stringify(t)+",'');saveState()");}
  },bad=[];
  Object.keys(make).forEach(function(l){make[l](one,l+' one');make[l](two,l+' two');make[l](one,l+' three');});again();
  Object.keys(make).forEach(function(l){['one','two','three'].forEach(function(n){if(has(two,l,l+' '+n)!==1)bad.push(l+' '+n+' x'+has(two,l,l+' '+n));});});
  return !bad.length||bad.join(', ');
});
attempt('W7 the profile: the offering written in one tab, the home city in the other\'s open form',function(){
  tabs();two.run('openProfileModal()');one.run('openProfileModal()');type(one,'prof-offering','Written in tab one');wait(one);type(two,'prof-city','Denver');wait(two);again();
  var p=get(one,'state.profile');return p.offering==='Written in tab one'&&p.homeCity==='Denver'||JSON.stringify(p);
});
attempt('W8 an insight open in both tabs: its title from one, its note from the other',function(){
  tabs();one.run("openInsightModal('i1')");two.run("openInsightModal('i1')");type(one,'i-title','Title from one');wait(one);type(two,'i-note','Note from two');wait(two);again();
  var r=rec(one,'insights','i1');return r.title==='Title from one'&&r.note==='Note from two'||JSON.stringify([r.title,r.note]);
});
attempt('W9 council threads: a turn from each tab, on two cards and on the same one, and an answer that comes after the other tab\'s save',function(){
  tabs();var turn=function(p,id,text){p.run("(function(){var k='comm:"+id+"';(state.councilHistory[k]=state.councilHistory[k]||[]).push({timestamp:'t-"+text+"',prompt:'"+text+"',responses:[{slot:'A',text:'Convening...',thinking:true}]});window.turn_=state.councilHistory[k][state.councilHistory[k].length-1];saveState();})()");};
  turn(one,'k1','first');turn(two,'k2','second');turn(two,'k1','third');anySave(one);
  one.run("window.turn_.responses[0].text='The answer';window.turn_.responses[0].thinking=false;saveState()");again();
  var h=get(two,'state.councilHistory'),k1=(h['comm:k1']||[]).map(function(x){return x.prompt+'='+x.responses[0].text;}).sort().join('|');
  return k1==='first=The answer|third=Convening...'&&(h['comm:k2']||[]).length===1||JSON.stringify(h);
});
attempt('W10 a slot switched off in one tab and a view picked in the other: both as picked',function(){
  tabs();one.run("state.crew.b=false;saveState()");two.run("setCommsView('archive')");again();
  return get(one,'state.crew.b')===false&&get(one,'state.commsView')==='archive'||JSON.stringify([get(one,'state.crew'),get(one,'state.commsView')]);
});
attempt('W11 a backup imported in one tab is the book: the other\'s next save does not put the old one beside it',function(){
  tabs();var small=JSON.parse(start(function(b){b.comms=b.comms.slice(0,1);b.comms[0].id='imported';b.comms[0].title='Imported';b.insights=[];}));
  one.pick('import-file',JSON.stringify(small));two.run("setCommsView('drafts')");again();
  var t=get(one,'state.comms.map(function(c){return c.title;})').join();return t==='Imported'&&get(one,'state.insights.length')===0||t;
});
attempt('W12 everything wiped in one tab stays wiped through the other\'s next save',function(){
  tabs();one.run('wipeAll()');two.run("setCommsView('drafts')");again();
  return get(one,'state.comms.length+state.network.length+state.insights.length')===0||'cards '+get(one,'state.comms.length');
});
attempt('W13 rows an agent wrote with no ID stay as many as they were',function(){
  tabs(function(b){['One','Two','Three'].forEach(function(n){b.comms.push({title:'Agent '+n,status:'draft',target:n+'@example.com'});});});
  anySave(one);anySave(two);anySave(one);again();
  var n=['One','Two','Three'].map(function(n){return has(one,'comms','Agent '+n);}).join();return n==='1,1,1'&&get(one,"state.comms.filter(function(c){return /^~/.test(c.id||'');}).length")===0||n;
});
attempt('W14 a tab alone, or two with nothing new between them, changes nothing in the book but what is typed',function(){
  tabs();anySave(one);var a=JSON.parse(store.get(KEY));two.run('saveState()');one.run('saveState()');
  return JSON.stringify(JSON.parse(store.get(KEY)))===JSON.stringify(a)&&lines(one)===''&&lines(two)===''||'the book moved: '+lines(one)+lines(two);
});
attempt('W15 three hundred acts in two tabs, opened again now and then: every card made and not deleted is there, with its last text',function(){
  var seed=7,R=function(n){seed=(seed*1103515245+12345)&0x7fffffff;return seed%n;};
  tabs();var want={},made=0,why='';
  for(var i=0;i<300&&!why;i++){
    var p=R(2)?one:two,ids=Object.keys(want),act=R(10);
    if(act<4||!ids.length){var t='Card number '+(++made);p.run("openCommModal()");type(p,'k-title',t);p.run('closeCommModal()');want[get(p,"state.comms.find(function(c){return c.title==="+JSON.stringify(t)+";}).id")]={title:t};}
    else if(act<7){var id=ids[R(ids.length)];if(rec(p,'comms',id)){var f=['k-hook','k-subject','k-target'][R(3)],v='v'+i;p.run('anySave_=0');edit(p,id,f,v);want[id][f.slice(2)]=v;}}
    else if(act<8){id=ids[R(ids.length)];if(rec(p,'comms',id)){p.run("editingCommId='"+id+"';deleteComm()");delete want[id];}}
    else if(act<9)anySave(p);
    else if(R(3)===0){if(p===one)one=open(store);else two=open(store);}
  }
  anySave(one);anySave(two);again();
  Object.keys(want).forEach(function(id){var r=rec(one,'comms',id);if(!r)why=why||want[id].title+' is gone';else Object.keys(want[id]).forEach(function(k){if(r[k]!==want[id][k])why=why||want[id].title+': '+k+' is '+r[k]+', not '+want[id][k];});});
  get(one,'state.comms.map(function(c){return c.id;})').forEach(function(id){if(!want[id]&&!/^k\d$/.test(id))why=why||'a deleted card is back';});
  return why||Object.keys(want).length>20||'too few cards: '+Object.keys(want).length;
});

attempt('W16 a book from before with source rows of three fields, one corrected in a tab, any save in the other: the rows of the correction, each once',function(){
  tabs(function(b){b.comms[1].sources=[{claim:'First claim',url:'https://example.com/1',section:'para 1'},{claim:'Second claim',url:'https://example.com/2',section:'para 2'}];});
  one.run("openCommModal('k2')");type(one,'k-sources','First claim https://example.com/1 para 1\nSecond claim, corrected https://example.com/2 para 2');one.run('closeCommModal()');anySave(two);again();
  var t=rec(one,'comms','k2').sources.map(function(s){return s.claim;}).join();return t==='First claim,Second claim, corrected'&&lines(two)===''||t+' '+lines(two);
});
attempt('W17 records of a few fields, deleted in one tab, go in the other too, with no line',function(){
  var slim={comms:{title:'Slim card',status:'draft'},network:{name:'Slim Person'},events:{title:'Slim room',whyThisRoom:'x'},artifacts:{title:'Slim piece',whyItEarned:'x'},calls:{company:'Slim Co',hook:'x'}};
  tabs(function(b){Object.keys(slim).forEach(function(l){b[l].push(Object.assign({id:'slim'},slim[l]));});});anySave(two);
  one.run("editingCommId='slim';deleteComm();editingContactId='slim';deleteContact();editingEventId='slim';deleteEvent();editingArtifactId='slim';deleteArtifact();editingCallId='slim';deleteCall()");anySave(two);again();
  var left=Object.keys(slim).filter(function(l){return rec(one,l,'slim');});return !left.length&&lines(one)===''||left+' '+lines(one);
});

// --- the store's room ----------------------------------------------------------------------
attempt('B1 a store with room for the book and its second copy, and not for the fingerprints, keeps the two copies',function(){
  store=new Map();store.set(KEY,start());one=open(store);one.run('syncBase().seen=listsMarks(state);saveState()');var size=store.get(KEY).length;
  var room=0;store.forEach(function(v,k){room+=k.length+v.length;}); // the fingerprints among them
  var set=store.set.bind(store);store.set=function(k,v){var n=k.length+String(v).length;store.forEach(function(x,y){if(y!==k)n+=y.length+x.length;});if(n>room+1000)throw new Error('QuotaExceededError');return set(k,v);};
  edit(one,'k2','k-hook','x'.repeat(800));
  return store.get(BACKUP)===store.get(KEY)&&store.get(KEY).length>size+700&&!store.has('earthinfra_sync_base_v01')||[store.get(KEY).length,(store.get(BACKUP)||'').length,store.has('earthinfra_sync_base_v01')].join(' ');
});

console.log('');
console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
if(failures)process.exitCode=1;
