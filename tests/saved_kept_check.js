// saved_kept_check.js: SAVED MEANS KEPT (infrabot v0.23.7). The page says SAVED
// when a write has finished: in the browser's first store, in its second, or,
// for the records the state file carries, in that file. When none took it the
// page says NOT SAVED, in a line that stays, and the form keeps its text. After
// a failed answer from the server the saves to the file go on: the page says
// the file is behind and tries again.
//
// Runs whole pages through tests/page_stub.js with stand-ins for the browser's
// two stores and for the server, each told by the check when to take a write,
// refuse it or hold its answer. Invented records only; no browser, no request.
//
// Run from the repo root:   node tests/saved_kept_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var stub=require('./page_stub.js');
var html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var KEY='earthinfra_state_v01',failures=0,checks=0;
async function attempt(name,fn){
  var r;try{r=await fn();}catch(e){r=String(e&&e.message||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,300)+']'));
}
var tick=function(){return new Promise(function(r){setImmediate(r);});};
async function quiet(){for(var i=0;i<12;i++)await tick();}

// The first store. mode: 'takes', 'refuses' (full), 'full' (no room for a book, room for the small entries),
// or 'drops' (says nothing, keeps nothing).
function first(from){
  var m=new Map(from),set=m.set.bind(m);m.mode='takes';
  m.set=function(k,v){if(m.mode==='refuses'||(m.mode==='full'&&/_state_/.test(k)))throw new Error('QuotaExceededError');if(m.mode!=='drops')set(k,v);return m;};
  return m;
}
// The second store. mode: 'takes', 'aborts', 'holds' (the answer waits for release()), 'shut' (does not open).
function second(kept){
  var s={kept:kept||new Map(),mode:'takes',waiting:[]};
  s.release=function(){var w=s.waiting;s.waiting=[];w.forEach(function(f){f();});};
  s.api={open:function(){
    var req={};
    setImmediate(function(){
      if(s.mode==='shut'){if(req.onerror)req.onerror({});return;}
      req.result={createObjectStore:function(){},transaction:function(){
        var tx={},puts=[],mode=s.mode;
        tx.objectStore=function(){return {put:function(v,k){puts.push([k,v]);return {};},get:function(k){var r={};setImmediate(function(){r.result=s.kept.get(k);if(r.onsuccess)r.onsuccess({target:r});});return r;}};};
        var end=function(){if(mode==='aborts'){if(tx.onabort)tx.onabort({});return;}puts.forEach(function(p){s.kept.set(p[0],p[1]);});if(tx.oncomplete)tx.oncomplete({});};
        setImmediate(function(){if(!puts.length)return;if(mode==='holds')s.waiting.push(end);else end();});
        return tx;
      }};
      if(req.onsuccess)req.onsuccess({});
    });
    return req;
  }};
  return s;
}
// The server. next: a list of answers to come, each a status, 'down', or 'damaged'; when it is empty it works.
function server(){
  var s={rev:0,state:null,next:[],posts:0,plain:false};
  var answer=function(status,obj){var text=typeof obj==='string'?obj:JSON.stringify(obj);return {ok:status===200,status:status,text:function(){return Promise.resolve(text);},json:function(){return Promise.resolve().then(function(){return JSON.parse(text);});}};};
  s.fetch=function(path,o){
    var post=!!o&&o.method==='POST';
    if(s.plain)return Promise.resolve(answer(post?501:404,'<html>not here</html>'));
    if(path!=='/state')return Promise.resolve(answer(path==='/heartbeat'?200:404,{}));
    if(post)s.posts++;
    var how=s.next.length?s.next.shift():s.always;
    if(how==='down')return Promise.reject(new Error('no answer'));
    if(how==='damaged')return Promise.resolve(answer(500,{error:'state file damaged',damaged:true,why:'it is not whole JSON',kept:'infrabot_state.damaged-0123456789ab'}));
    if(how)return Promise.resolve(answer(how,how===409?{error:'stale baseRev',rev:s.rev}:'<html>refused</html>'));
    if(!post)return Promise.resolve(s.state?answer(200,Object.assign({rev:s.rev},s.state)):answer(404,{error:'no state file',rev:0}));
    var p=JSON.parse(o.body);if(p.baseRev!==s.rev)return Promise.resolve(answer(409,{error:'stale baseRev',rev:s.rev}));
    s.rev++;s.state=p.state;return Promise.resolve(answer(200,{rev:s.rev}));
  };
  return s;
}
async function open(ls,idb,srv,before){
  if(!ls){ls=first();var b=stub.book();b.councilHistory={};b.commsView='pipeline';ls.set(KEY,JSON.stringify(b));}
  var p=stub.open(before?html.replace('\n<script>\n','\n<script>\n'+before+'\n'):html,{storage:ls,indexedDB:idb&&idb.api,fetch:srv&&srv.fetch,noDots:true});p.run('buildMap=renderMapPins');
  p.ls=ls;p.idb=idb;p.srv=srv;await quiet();return p;
}
function type(p,id,text){var el=p.el(id);el.value=text;el.dispatchEvent({type:'input',bubbles:true});}
function label(p,kind){return p.el('autosave-'+kind).textContent.trim();}
function line(p){var el=p.el('save-line');return el?el.textContent:'(no such line)';}
function shown(p,id){return p.el(id).classList.contains('show');}
var AUTOSAVE=600; // the form's own wait is under this; the server's is over it

(async function(){
  var p,q,idb,srv;
  // --- K: where the text went ---------------------------------------------------------------
  await attempt('K1 the first store takes it: SAVED, and no line',async function(){
    p=await open(null,second());p.run("openCommModal('k2')");type(p,'k-hook','Typed');p.runTimers(AUTOSAVE);
    return label(p,'comm')==='SAVED'&&line(p)===''||label(p,'comm')+' / '+line(p);
  });
  for(var how of ['refuses','drops'])await (async function(how){
    await attempt('K2 the first store '+how+', the second fails: NOT SAVED, never SAVED, and a line that stays',async function(){
      p=await open(null,second());p.ls.mode=how;p.idb.mode='aborts';
      p.run("openCommModal('k2')");type(p,'k-hook','Typed');p.runTimers(AUTOSAVE);var at=label(p,'comm');await quiet();p.runTimers(5000);await quiet();
      return at!=='SAVED'&&label(p,'comm')==='NOT SAVED'&&/^NOT SAVED/.test(line(p))||at+' then '+label(p,'comm')+' / '+line(p);
    });
  })(how);
  await attempt('K3 the first store refuses and the second takes its time: SAVED only once it has finished',async function(){
    idb=second();p=await open(null,idb);p.ls.mode='refuses';idb.mode='holds';
    p.run("openCommModal('k2')");type(p,'k-body','Short');p.runTimers(AUTOSAVE);await quiet();var before=label(p,'comm');
    idb.release();await quiet();
    return before!=='SAVED'&&label(p,'comm')==='SAVED'&&line(p)===''||before+' then '+label(p,'comm')+' / '+line(p);
  });
  await attempt('K4 and what only the second store has is there after a reload',async function(){
    p.ls.mode='takes';q=await open(p.ls,second(idb.kept));
    return q.run("state.comms.find(function(c){return c.id==='k2';}).body")==='Short'||q.run("state.comms.find(function(c){return c.id==='k2';}).body");
  });
  await attempt('K5 the later copy is the book, whichever store has it',async function(){
    idb=second();p=await open(null,idb);p.run("openCommModal('k2')");type(p,'k-body','Long. '+'x'.repeat(500));p.runTimers(AUTOSAVE);await quiet();
    idb.mode='aborts';await new Promise(function(r){setTimeout(r,5);});type(p,'k-body','Short');p.runTimers(AUTOSAVE);await quiet();
    q=await open(p.ls,second(idb.kept));return q.run("state.comms.find(function(c){return c.id==='k2';}).body")==='Short'||'the older text came back';
  });
  // The computer's clock, as the page reads it: moved by off() milliseconds.
  var CLOCK='var Date_=Date,off_=0;Date=class extends Date_{constructor(...a){if(a.length)super(...a);else super(Date_.now()+off_);}static now(){return Date_.now()+off_;}};';
  await attempt('K5b the later copy is the book when the computer\'s clock has been moved back between two saves',async function(){
    idb=second();p=await open(null,idb,null,CLOCK);p.run("openCommModal('k2')");type(p,'k-body','Long and first. '+'x'.repeat(300));p.runTimers(AUTOSAVE);await quiet();
    p.run('off_=-3600000');p.ls.mode='refuses';type(p,'k-body','Second');p.runTimers(AUTOSAVE);await quiet();if(label(p,'comm')!=='SAVED')return label(p,'comm');
    p.ls.mode='takes';q=await open(p.ls,second(idb.kept),null,CLOCK+'off_=-3600000;');return q.run("state.comms.find(function(c){return c.id==='k2';}).body")==='Second'||q.run("state.comms.find(function(c){return c.id==='k2';}).body").slice(0,30);
  });
  await attempt('K5c and the same through a launch in between, in either store',async function(){
    idb=second(idb.kept);q=await open(p.ls,idb,null,CLOCK+'off_=-7200000;');q.run("openCommModal('k2')");type(q,'k-body','Third');q.runTimers(AUTOSAVE);await quiet();
    p=await open(q.ls,second(idb.kept),null,CLOCK+'off_=-7200000;');if(p.run("state.comms.find(function(c){return c.id==='k2';}).body")!=='Third')return 'the third is not the book';
    p.ls.mode='refuses';p.run("openCommModal('k2')");type(p,'k-body','Fourth');p.runTimers(AUTOSAVE);await quiet();p.ls.mode='takes';
    q=await open(p.ls,second(p.idb.kept),null,CLOCK+'off_=-9000000;');return q.run("state.comms.find(function(c){return c.id==='k2';}).body")==='Fourth'||q.run("state.comms.find(function(c){return c.id==='k2';}).body");
  });
  await attempt('K11 a second store that never answers: after a few seconds the form says NOT SAVED, and the line is there',async function(){
    idb=second();p=await open(null,idb);p.ls.mode='refuses';idb.mode='holds';p.run("openCommModal('k2')");type(p,'k-hook','Typed');p.runTimers(AUTOSAVE);await quiet();var at=label(p,'comm');
    p.runTimers(10000);await quiet();var said=label(p,'comm'),up=line(p);idb.release();await quiet();
    return at==='SAVING'&&said==='NOT SAVED'&&/^NOT SAVED/.test(up)&&line(p)===''||[at,said,up,line(p)].join(' / ');
  });
  await attempt('K12 the same when the second store never opens, and for a card\'s close',async function(){
    p=await open(null,{api:{open:function(){return {};}},kept:new Map()});p.ls.mode='refuses';p.run("openCommModal('k2')");type(p,'k-hook','Typed');p.run('closeCommModal()');await quiet();
    p.runTimers(10000);await quiet();return shown(p,'modal-comm')&&p.el('k-hook').value==='Typed'&&/^NOT SAVED/.test(line(p))||[shown(p,'modal-comm'),line(p)].join(' / ');
  });
  await attempt('K6 neither store, and the state file takes a card: SAVED once the file has it; an insight, which the file does not carry: NOT SAVED',async function(){
    srv=server();p=await open(null,null,srv);p.runTimers();await quiet();p.ls.mode='refuses';
    p.run("openCommModal('k2')");type(p,'k-hook','In the file');p.runTimers(AUTOSAVE);var at=label(p,'comm');await quiet();
    var card=label(p,'comm'),there=srv.state.comms.find(function(c){return c.id==='k2';}).hook;
    p.run("hideModal('modal-comm');editingCommId=null;openInsightModal('i1')");type(p,'i-note','Nowhere');p.runTimers(AUTOSAVE);await quiet();
    return at!=='SAVED'&&card==='SAVED'&&there==='In the file'&&label(p,'insight')==='NOT SAVED'||[at,card,there,label(p,'insight')].join(' / ');
  });
  await attempt('K7 nothing took it: a card\'s form does not close over its text; a second close leaves it',async function(){
    p=await open(null,null);p.ls.mode='refuses';p.toasts.length=0;
    p.run("openCommModal('k2')");type(p,'k-hook','Still here');p.run('closeCommModal()');await quiet();
    if(!shown(p,'modal-comm')||p.el('k-hook').value!=='Still here')return 'the form closed';
    if(p.toasts.indexOf('SAVED')>=0)return 'it said SAVED';
    type(p,'k-hook','Still here, and more');p.runTimers(AUTOSAVE);await quiet();
    if(p.run("state.comms.find(function(c){return c.id==='k2';}).hook")!=='Still here, and more')return 'the open form no longer writes to its card';
    p.run('closeCommModal()');await quiet();return !shown(p,'modal-comm')||'it cannot be left';
  });
  await attempt('K8 a room, a call and an artifact: the form comes back with its text, and SAVE again makes one record, not two',async function(){
    p=await open(null,null);var bad=[];
    var forms=[['event','openEventModal()','saveEvent()',{'ev-title':'A new room','ev-why':'A reason'},'events'],['call','openCallModal()','saveCall()',{'cl-company':'New Dial Co','cl-hook':'A hook'},'calls'],['artifact','openArtifactModal()','saveArtifact()',{'ar-title':'A new piece','ar-why':'It earned it'},'artifacts']];
    for(var f of forms){
      p.ls.mode='refuses';var n=p.run('state.'+f[4]+'.length'),k=Object.keys(f[3])[0];p.run(f[1]);Object.keys(f[3]).forEach(function(id){type(p,id,f[3][id]);});p.run(f[2]);await quiet();
      if(!shown(p,'modal-'+f[0])||p.el(k).value!==f[3][k]){bad.push(f[0]+' closed');continue;}
      p.ls.mode='takes';p.run(f[2]);await quiet();
      if(shown(p,'modal-'+f[0]))bad.push(f[0]+' stayed');
      if(p.run('state.'+f[4]+'.length')!==n+1)bad.push(f[0]+' made '+(p.run('state.'+f[4]+'.length')-n));
      if(line(p)!=='')bad.push(line(p));
    }
    return !bad.length||bad.join(', ');
  });
  await attempt('K9 the next write that is kept takes the line away',async function(){
    p=await open(null,null);p.ls.mode='refuses';p.run("openCommModal('k2')");type(p,'k-hook','One');p.runTimers(AUTOSAVE);await quiet();var was=line(p);
    p.ls.mode='takes';type(p,'k-hook','Two');p.runTimers(AUTOSAVE);await quiet();return /^NOT SAVED/.test(was)&&line(p)===''&&label(p,'comm')==='SAVED'||was+' then '+line(p);
  });
  await attempt('K10 the answer to an older write does not speak for a newer one',async function(){
    idb=second();p=await open(null,idb);p.ls.mode='refuses';idb.mode='holds';p.run("openCommModal('k2')");type(p,'k-hook','One');p.runTimers(AUTOSAVE);await quiet();
    idb.mode='aborts';type(p,'k-hook','Two');p.runTimers(AUTOSAVE);await quiet();idb.release();await quiet();
    return label(p,'comm')==='NOT SAVED'||label(p,'comm');
  });

  // The first store refuses, the second says nothing, and the server works.
  async function silent(){srv=server();idb=second();p=await open(null,idb,srv);p.runTimers();await quiet();p.runTimers(6000);await quiet();p.ls.mode='refuses';idb.mode='holds';p.toasts.length=0;}
  function another(){var s=JSON.parse(JSON.stringify(srv.state));s.network[0].notes='From another program';srv.state=s;srv.rev++;}
  function hook(){return srv.state.comms.find(function(c){return c.id==='k2';}).hook;}
  async function wait(){for(var i=0;i<4;i++){p.runTimers(3500);await quiet();p.runTimers(6000);await quiet();}} // the save's own wait first, then the store's
  await attempt('K13 the state file alone takes it, after another program wrote there: the form says SAVED, not SAVING for good',async function(){
    await silent();another();p.run("openCommModal('k2')");type(p,'k-hook','In the file');p.runTimers(AUTOSAVE);var at=label(p,'comm');await wait();
    return at==='SAVING'&&/^(AUTO)?SAVED$/.test(label(p,'comm'))&&hook()==='In the file'&&/^NOT SAVED IN THIS BROWSER/.test(line(p))||[at,label(p,'comm'),hook(),line(p)].join(' / ');
  });
  await attempt('K14 the same when another record is saved while the form waits',async function(){
    await silent();p.run("openCommModal('k2')");type(p,'k-hook','In the file');p.runTimers(AUTOSAVE);await quiet();p.run("changePersonTier('p1','acquaintance')");await wait();
    return /^(AUTO)?SAVED$/.test(label(p,'comm'))&&hook()==='In the file'||[label(p,'comm'),hook()].join(' / ');
  });
  await attempt('K15 another program wrote there, and then the server stops: the form says NOT SAVED, never SAVED',async function(){
    await silent();another();p.run("openCommModal('k2')");type(p,'k-hook','Nowhere');srv.next=[409,undefined];srv.always='down';p.runTimers(AUTOSAVE);var said=[];
    for(var i=0;i<12;i++){await quiet();said.push(label(p,'comm'));p.runTimers(i%3?3500:6000);}
    return !/SAVED/.test(said.join().replace(/NOT SAVED/g,''))&&label(p,'comm')==='NOT SAVED'&&hook()!=='Nowhere'&&/^NOT SAVED\. /.test(line(p))||said.join()+' '+line(p);
  });
  await attempt('K16 an insight, which the file does not carry: NOT SAVED, whatever is merged meanwhile',async function(){
    await silent();another();p.run("openInsightModal('i1')");type(p,'i-note','Nowhere');p.runTimers(AUTOSAVE);await wait();return label(p,'insight')==='NOT SAVED'||label(p,'insight');
  });
  await attempt('K17 a form closed on such a save stays closed once the file has it',async function(){
    await silent();another();p.run("openCommModal('k2')");type(p,'k-hook','In the file');p.run('closeCommModal()');await wait();return !shown(p,'modal-comm')&&hook()==='In the file'||[shown(p,'modal-comm'),hook()].join(' / ');
  });
  await attempt('K18 more typed while the form waits: the word is the last write\'s',async function(){
    await silent();p.run("openCommModal('k2')");type(p,'k-hook','One');p.runTimers(AUTOSAVE);await quiet();p.runTimers(3500);await quiet();type(p,'k-hook','Two');p.runTimers(AUTOSAVE);srv.always='down';await wait();
    return label(p,'comm')==='NOT SAVED'||label(p,'comm')+' '+hook();
  });
  // The stores let go of the book and the state file has the new text; then they work again and the page is opened anew.
  for(var how of ['full','refuses','drops'])for(var other of ['aborts','takes'])await (async function(how,other){
    await attempt('K19 the first store '+({full:'has room for all but the book',refuses:'refuses all',drops:'keeps nothing and says nothing'})[how]+', the second '+(other==='takes'?'keeps the book':'fails')+', the state file has the new text: after a reload it is in the page and in the file',async function(){
      srv=server();idb=second();p=await open(null,idb,srv);p.runTimers();await quiet();var hook=function(q){return q.run("state.comms.find(function(c){return c.id==='k2';}).hook");},there=function(){return srv.state.comms.find(function(c){return c.id==='k2';}).hook;};
      p=await open(p.ls,idb,srv);p.runTimers();await quiet();p.ls.mode=how;idb.mode=other;
      p.run("openCommModal('k2')");type(p,'k-hook','Typed while nothing kept it');p.run('closeCommModal()');await quiet();p.runTimers();await quiet();var at=there(),said=line(p);
      p.ls.mode='takes';q=await open(p.ls,second(idb.kept),srv);q.runTimers();await quiet();q.runTimers();await quiet();
      return at==='Typed while nothing kept it'&&(other==='takes'?said==='':/^NOT SAVED IN THIS BROWSER/.test(said))&&hook(q)===at&&there()===at&&q.el('merge-asks').textContent===''&&line(q)===''||[at,said.slice(0,30),hook(q),there(),q.el('merge-asks').textContent.slice(0,60)].join(' / ');
    });
  })(how,other);

  // --- F: every watched field of every form --------------------------------------------------------
  // The page's own list says which fields are watched, so a field or a form added there is measured here.
  // Each is typed alone, the page closes with the form open, and a new page on the same store shows it.
  var EVERY={comm:["openCommModal('k2')",'openCommModal()','comms','openCommModal','k-title'],contact:["openContactModal('p1')",'openContactModal()','network','openContactModal','c-name'],
    insight:["openInsightModal('i1')",'openInsightModal()','insights','openInsightModal','i-title'],profile:['openProfileModal()'],clock:[null,'openClockModal()','worldClocks',null,'clock-label']};
  var CHOICE={'k-direction':'inbound','k-channel':'call','k-status':'replied','k-sentdate':'2026-11-05','c-tz':'Asia/Tokyo','prof-tz':'Asia/Tokyo','clock-tz':'Asia/Tokyo'};
  p=await open(null,second());var watched=JSON.parse(p.run('JSON.stringify(Object.keys(AUTOSAVE_SURFACES).map(function(k){return [k,AUTOSAVE_SURFACES[k].fields];}))'));
  for(var w of watched)await (async function(kind,fields){
    var how=EVERY[kind],typed=function(id){return CHOICE[id]||'Typed in '+id;};
    async function lost(old){
      var out=[];
      for(var id of fields){
        p=await open(null,second());p.run(old?how[0]:how[1]);if(!old&&id!==how[4])type(p,how[4],'Fixture first'),p.runTimers(AUTOSAVE);
        type(p,id,typed(id));p.runTimers(AUTOSAVE);await quiet();var said=label(p,kind);q=await open(p.ls,second());var back;
        if(kind==='clock')back=q.run('state.worldClocks[state.worldClocks.length-1].'+(id==='clock-tz'?'tz':'label'));
        else{q.run(old?how[0]:how[3]+'(state.'+how[2]+'[state.'+how[2]+'.length-1].id)');back=q.el(id).value;}
        if(back!==typed(id)||said!=='SAVED')out.push(id+' reads '+JSON.stringify(back)+' after '+said);
      }
      return out.length?out.join(', '):true;
    }
    if(!how)return attempt('F '+kind+': this form has no row in EVERY',async function(){return 'add one';});
    if(how[0])await attempt('F1 '+kind+': each watched field typed in an existing record is kept, all '+fields.length,function(){return lost(true);});
    if(how[1])await attempt('F2 '+kind+': the same in a new record, the first field typed before it',function(){return lost(false);});
  })(w[0],w[1]);

  // --- L: the word when a field is left -----------------------------------------------------------
  // A browser fires change, then blur, on a field that is left after it was typed in.
  function leave(p,id){var el=p.el(id);el.dispatchEvent({type:'change',bubbles:true});el.dispatchEvent({type:'blur'});}
  var FORMS=[['comm',"openCommModal('k2')",'k-hook'],['contact',"openContactModal('p1')",'c-notes'],['insight',"openInsightModal('i1')",'i-note'],['profile','openProfileModal()','prof-offering']];
  for(var form of FORMS)await (async function(kind,opens,id){
    await attempt('L1 '+kind+': the text is kept and the field is left: the word is SAVED, not SAVING for good',async function(){
      p=await open(null,second());p.run(opens);type(p,id,'Typed');p.runTimers(AUTOSAVE);await quiet();var at=label(p,kind);p.runTimers(2000);leave(p,id);await quiet();p.runTimers(2000);await quiet();
      return at==='SAVED'&&/^(AUTO)?SAVED$/.test(label(p,kind))||at+' then '+label(p,kind);
    });
    await attempt('L2 '+kind+': neither store takes it and the field is left: the word is NOT SAVED',async function(){
      p=await open(null,null);p.ls.mode='refuses';p.run(opens);type(p,id,'Typed');p.runTimers(AUTOSAVE);await quiet();var at=label(p,kind);leave(p,id);await quiet();p.runTimers(2000);await quiet();
      return at==='NOT SAVED'&&label(p,kind)==='NOT SAVED'||at+' then '+label(p,kind);
    });
  })(form[0],form[1],form[2]);
  await attempt('L3 an insight closed by its X while neither store takes it: the form that comes back says NOT SAVED',async function(){
    p=await open(null,null);p.ls.mode='refuses';p.run("openInsightModal('i1')");type(p,'i-note','Still here');p.runTimers(AUTOSAVE);await quiet();leave(p,'i-note');
    p.run("flushAutosaveNow();hideModal('modal-insight');standByForm('modal-insight')");await quiet();
    return shown(p,'modal-insight')&&p.el('i-note').value==='Still here'&&label(p,'insight')==='NOT SAVED'||[shown(p,'modal-insight'),label(p,'insight')].join(' / ');
  });
  await attempt('L4 the second store takes its time and the field is left meanwhile: SAVING until it has finished, then SAVED',async function(){
    idb=second();p=await open(null,idb);p.ls.mode='refuses';idb.mode='holds';p.run("openInsightModal('i1')");type(p,'i-note','Typed');p.runTimers(AUTOSAVE);await quiet();leave(p,'i-note');await quiet();
    var before=label(p,'insight');idb.release();await quiet();return before==='SAVING'&&label(p,'insight')==='SAVED'||before+' then '+label(p,'insight');
  });
  await attempt('L5 a letter typed and taken back before the first write: nothing was saved, and the word is the one the form opened with',async function(){
    p=await open(null,second());p.run("openInsightModal('i1')");var at=label(p,'insight'),was=p.el('i-note').value;type(p,'i-note',was+'x');type(p,'i-note',was);p.runTimers(AUTOSAVE);await quiet();
    return at==='AUTOSAVE ON'&&label(p,'insight')===at||at+' then '+label(p,'insight');
  });
  await attempt('L6 the same in a new form: no record is made',async function(){
    p=await open(null,second());var n=p.run('state.insights.length');p.run('openInsightModal()');type(p,'i-note','x');type(p,'i-note','');p.runTimers(AUTOSAVE);await quiet();
    return p.run('state.insights.length')===n&&label(p,'insight')==='AUTOSAVE ON'||[p.run('state.insights.length')-n,label(p,'insight')].join(' / ');
  });
  await attempt('L7 a clock is kept, its label is emptied and another zone chosen: the word is the opening one, also when the field is left again',async function(){
    p=await open(null,second());p.run('openClockModal()');var n=p.run('state.worldClocks.length');type(p,'clock-label','Fixture clock');p.runTimers(AUTOSAVE);await quiet();var at=label(p,'clock');
    type(p,'clock-label','');p.el('clock-tz').value='Asia/Tokyo';leave(p,'clock-tz');await quiet();var once=label(p,'clock');leave(p,'clock-tz');await quiet();
    return at==='SAVED'&&once==='AUTOSAVE ON'&&label(p,'clock')===once&&p.run('state.worldClocks.length')===n+1||[at,once,label(p,'clock'),p.run('state.worldClocks.length')-n].join(' / ');
  });
  await attempt('L8 the same while the second store takes its time: its late answer does not say SAVED for the emptied form',async function(){
    idb=second();p=await open(null,idb);p.ls.mode='refuses';idb.mode='holds';p.run('openClockModal()');type(p,'clock-label','Fixture clock');p.runTimers(AUTOSAVE);await quiet();
    type(p,'clock-label','');leave(p,'clock-label');await quiet();idb.release();await quiet();return label(p,'clock')==='AUTOSAVE ON'||label(p,'clock');
  });
  var GONE=[['comm',"openCommModal('k2')",'k-hook',"editingCommId='k2';deleteComm()",'comms','k2'],['contact',"openContactModal('p1')",'c-notes',"editingContactId='p1';deleteContact()",'network','p1'],['insight',"openInsightModal('i1')",'i-note',"editingInsightId='i1';deleteInsight()",'insights','i1']];
  for(var gone of GONE)await (async function(kind,opens,id,deletes,list,rec){
    async function goneElsewhere(){
      p=await open(null,second());p.run(opens);type(p,id,'Typed');p.runTimers(AUTOSAVE);await quiet();var at=label(p,kind);
      q=await open(p.ls,second());q.run(deletes);p.run('saveState()');await quiet();
      if(at!=='SAVED'||p.run('state.'+list+'.some(function(r){return r.id==="'+rec+'";})'))throw new Error('the check did not reach its case: '+at);
    }
    await attempt('L9 '+kind+': kept, then deleted in another tab, and the field is left: the word is NOT SAVED',async function(){
      await goneElsewhere();leave(p,id);await quiet();return label(p,kind)==='NOT SAVED'&&p.el(id).value==='Typed'||label(p,kind);
    });
    await attempt('L10 '+kind+': the same with new text: NOT SAVED, and the deleted record stays deleted',async function(){
      await goneElsewhere();type(p,id,'Typed on');p.runTimers(AUTOSAVE);await quiet();
      return label(p,kind)==='NOT SAVED'&&!p.run('state.'+list+'.some(function(r){return r.id==="'+rec+'";})')||label(p,kind);
    });
  })(gone[0],gone[1],gone[2],gone[3],gone[4],gone[5]);

  // --- V: the state file ------------------------------------------------------------------------
  async function served(){srv=server();p=await open(null,second(),srv);p.runTimers();await quiet();p.runTimers(5000);await quiet();}
  function edit(text){p.run("openCommModal('k2')");type(p,'k-hook',text);p.run('closeCommModal()');}
  function inFile(){return srv.state.comms.find(function(c){return c.id==='k2';}).hook;}
  for(how of [500,'down',400])await (async function(how){
    await attempt('V1 one failed answer ('+how+'): the page says the file is behind, and the next save reaches it',async function(){
      await served();srv.next=[how];edit('One');p.runTimers(5000);await quiet();var said=line(p);
      edit('Two');p.runTimers(5000);await quiet();
      return /state file is behind/i.test(said)&&inFile()==='Two'&&line(p)===''||[said,inFile(),line(p)].join(' / ');
    });
    await attempt('V2 one failed answer ('+how+') and nothing more typed: the page tries again on its own, slowly',async function(){
      await served();srv.next=[how];edit('One');p.runTimers(5000);await quiet();var n=srv.posts,wait=p.held().filter(function(ms){return ms>=15000&&ms<=120000;});
      p.runTimers(5000);await quiet();if(srv.posts!==n)return 'it tried again at once';
      p.runTimers();await quiet();return wait.length===1&&inFile()==='One'&&line(p)===''||[wait,inFile(),line(p)].join(' / ');
    });
  })(how);
  await attempt('V3 a server that stays away: the line stays, one slow try at a time, and the work is in the browser',async function(){
    await served();srv.always='down';edit('One');for(var i=0;i<4;i++){p.runTimers();await quiet();}
    var slow=p.held().filter(function(ms){return ms>=15000&&ms<=120000;}).length;
    srv.always=null;p.runTimers();await quiet();return slow===1&&inFile()==='One'&&line(p)===''||[slow,inFile(),line(p)].join(' / ');
  });
  await attempt('V4 two writers in a row ahead of this page: the line says the file is behind, and the slow try lands it',async function(){
    await served();srv.next=[409,null,409];edit('One');p.runTimers(5000);await quiet();var said=line(p);p.runTimers();await quiet();
    return /behind/i.test(said)&&inFile()==='One'&&line(p)===''||[said,inFile(),line(p)].join(' / ');
  });
  await attempt('V5 no answer at the start from a server this page has used before: it says so, tries again, and then merges',async function(){
    await served();edit('Before');p.runTimers(5000);await quiet();srv.next=['down'];
    p=await open(p.ls,second(),srv);var said=line(p);srv.state.comms.find(function(c){return c.id==='k3';}).hook='Elsewhere';srv.state.comms.find(function(c){return c.id==='k3';}).updatedAt=new Date(Date.now()+1000).toISOString();
    p.runTimers();await quiet();p.runTimers();await quiet();
    return /behind/i.test(said)&&line(p)===''&&p.run("state.comms.find(function(c){return c.id==='k3';}).hook")==='Elsewhere'||[said,line(p)].join(' / ');
  });
  for(how of [500,503])await (async function(how){
    await attempt('V5b the first launch of this version, the server answers '+how+': a browser that has used the file before is told, and the page goes on trying',async function(){
      srv=server();var ls=first(),b=stub.book();b.councilHistory={};ls.set(KEY,JSON.stringify(b));ls.set('earthinfra_synced_ids_v01',JSON.stringify(['k1','k2']));srv.next=[how];
      p=await open(ls,second(),srv);var said=line(p);p.runTimers();await quiet();p.runTimers();await quiet();return /behind/i.test(said)&&line(p)===''&&srv.posts>0||[said,line(p),srv.posts].join(' / ');
    });
  })(how);
  await attempt('V6b a page opened from disk twice, or from a plain file server twice, says nothing the second time either',async function(){
    p=await open(null,second());p.run('saveState()');p.runTimers();await quiet();q=await open(p.ls,second());q.runTimers();await quiet();var a=line(q);
    srv=server();srv.plain=true;p=await open(null,second(),srv);p.run('saveState()');p.runTimers();await quiet();q=await open(p.ls,second(),srv);q.runTimers();await quiet();return a===''&&line(q)===''||[a,line(q)].join(' / ');
  });
  await attempt('V6 a plain file server, or a page opened from disk, has no state file: no line, and no tries',async function(){
    srv=server();srv.plain=true;p=await open(null,second(),srv);edit('One');p.runTimers(5000);await quiet();p.runTimers();await quiet();
    var said=line(p),q=await open(null,second());q.run("openCommModal('k2')");type(q,'k-hook','x');q.run('closeCommModal()');q.runTimers();await quiet();
    return said===''&&line(q)===''&&srv.posts===0||[said,line(q),srv.posts].join(' / ');
  });
  await attempt('V7 a damaged state file, met at a read: one line that stays, naming the copy; nothing asks it to go but a good answer',async function(){
    await served();srv.always='damaged';p=await open(p.ls,second(),srv);var a=line(p);edit('One');p.runTimers(5000);await quiet();p.runTimers();await quiet();var b=line(p);
    srv.always=null;p.runTimers();await quiet();p.runTimers();await quiet();
    var ok=/state file is damaged/i.test(a)&&/nothing is being saved to it/i.test(a)&&/copy is kept/i.test(a)&&/infrabot_state\.damaged-0123456789ab/.test(a)&&!/behind/i.test(b)&&/damaged/i.test(b);
    return ok&&line(p)===''&&inFile()==='One'||[a,b,line(p)].join(' / ');
  });
  await attempt('V8 a damaged state file, met at a save: the same line',async function(){
    await served();srv.always='damaged';edit('One');p.runTimers(5000);await quiet();return /state file is damaged/i.test(line(p))&&!/behind/i.test(line(p))||line(p);
  });
  await attempt('V9 a server that says neither line in its answers is quiet: a working page shows nothing',async function(){
    await served();edit('One');p.runTimers();await quiet();return line(p)===''&&inFile()==='One'||line(p);
  });

  console.log('');
  console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
  if(failures)process.exitCode=1;
})().catch(function(e){console.log('FAIL  the check itself: '+e.stack);process.exitCode=1;});
