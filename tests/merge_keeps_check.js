// merge_keeps_check.js: THE MERGE KEEPS EVERY RECORD (infrabot v0.23.6).
// Two pages and other programs write one state file. What a person changes
// here and what is changed elsewhere both stand; a deletion holds until the
// file has it; a record made while a save is out stays; a list the file does
// not carry is left as the page holds it.
//
// Runs the REAL serve.py on a spare port in a throwaway folder, and whole
// pages through tests/page_stub.js, each with its own browser storage, talking
// to it. The check decides when a page's timers fire and may hold an answer
// back. Invented records only. No browser; no address but 127.0.0.1.
//
// Run from the repo root:   node tests/merge_keeps_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
var stub=require('./page_stub.js');
var root=path.join(__dirname,'..');
var html=fs.readFileSync(process.argv[2]||path.join(root,'infrabot.html'),'utf8');
var KEY='earthinfra_state_v01',failures=0,checks=0;
async function attempt(name,fn){
  var r;try{r=await fn();}catch(e){r=String(e&&e.message||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,300)+']'));
}
function copy(o){return JSON.parse(JSON.stringify(o));}
var tick=function(){return new Promise(function(r){setImmediate(r);});};
var LISTS=['comms','network','events','artifacts','calls','blockedHosts'];

// --- the server and the other programs -----------------------------------------
var dir=fs.mkdtempSync(path.join(os.tmpdir(),'infrabot-merge-')),stateFile=path.join(dir,'state','infrabot_state.json'),base='',child=null;
async function startServer(){
  var port=await new Promise(function(r){var s=net.createServer();s.listen(0,'127.0.0.1',function(){var p=s.address().port;s.close(function(){r(p);});});});
  base='http://127.0.0.1:'+port;
  child=require('child_process').spawn('python3',['-B',path.join(root,'serve.py')],{stdio:'ignore',
    env:Object.assign({},process.env,{INFRABOT_PORT:String(port),LPI_STATE_DIR:path.join(dir,'state'),LPI_EXPORT_DIR:path.join(dir,'exports')})});
  for(var i=0;i<100;i++){try{await fetch(base+'/state');return;}catch(e){await new Promise(function(r){setTimeout(r,50);});}}
  throw new Error('the server did not start');
}
function file(){return JSON.parse(fs.readFileSync(stateFile,'utf8'));}
function row(list,id){return file()[list].filter(function(r){return r.id===id;})[0];}
// The row reconcile.py writes for a card, from the state file as it stands, in a folder of its own.
function tracked(id){
  var at=path.join(dir,'tracker');fs.rmSync(at,{recursive:true,force:true});fs.mkdirSync(path.join(at,'exports'),{recursive:true});
  ['reconcile.py','tracker.csv'].forEach(function(n){fs.copyFileSync(path.join(root,n),path.join(at,n));});
  fs.copyFileSync(stateFile,path.join(at,'exports','infrabot_state_2026-01-01.json'));
  var env=Object.assign({},process.env);delete env.LPI_EXPORT_DIR;
  var r=require('child_process').spawnSync('python3',['-B',path.join(at,'reconcile.py')],{cwd:at,env:env,encoding:'utf8'});if(r.status!==0)throw new Error('reconcile.py: '+r.stderr);
  var rows=fs.readFileSync(path.join(at,'tracker.csv'),'utf8').trim().split(/\r?\n/).map(function(l){return l.split(',');}),out={};
  (rows.filter(function(r){return r[0]===id;})[0]||[]).forEach(function(v,i){out[rows[0][i]]=v;});return out;
}
// Another program's write, by the rules the README gives an agent: told 409, it reads again.
async function elsewhere(change,again){
  var s=await (await fetch(base+'/state')).json(),rev=s.rev;delete s.rev;change(s);
  var r=await fetch(base+'/state',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({baseRev:rev,state:s})});
  if(r.status===409&&!again)return elsewhere(change,true);
  if(r.status!==200)throw new Error('the other program was told '+r.status);
}
function find(s,list,id){return s[list].filter(function(r){return r.id===id;})[0];}
var clock=Date.parse('2026-12-20T12:00:00Z');
function later(){clock=Math.max(clock,Date.now())+1000;return new Date(clock).toISOString();}
function reply(s,id){var c=find(s,'comms',id),t=later();c.status='replied';c.statusHistory.push({status:'replied',timestamp:t});c.updatedAt=t;}

// --- a page in a browser of its own -------------------------------------------------
function browser(storage){
  var b={storage:storage||new Map(),out:0,parked:[],hold:null,saves:0};
  b.fetch=function(url,o){
    var method=(o&&o.method)||'GET',name=new URL(url,base).pathname;
    if(name==='/state'&&method==='POST')b.saves++;
    b.out++;
    return fetch(base+name,{method:method,headers:(o&&o.headers)||{},body:o&&o.body}).then(async function(r){
      var text=await r.text(),answer={ok:r.ok,status:r.status,text:function(){return Promise.resolve(text);},json:function(){return Promise.resolve().then(function(){return JSON.parse(text);});}};
      b.out--;
      if(b.hold&&b.hold(method,name)){b.hold=null;return new Promise(function(go){b.parked.push(function(){go(answer);});});}
      return answer;
    },function(e){b.out--;throw e;});
  };
  b.open=async function(){b.page=stub.open(html,{storage:b.storage,fetch:b.fetch,noDots:true});b.page.run('buildMap=renderMapPins');await b.quiet();return b;};
  b.quiet=async function(){var still=0;for(var i=0;i<4000&&still<4;i++){await tick();still=b.out?0:still+1;if(b.out)await new Promise(function(r){setTimeout(r,1);});}};
  // The page's timers fire, its requests are answered, until it has nothing left to save.
  b.save=async function(){for(var i=0;i<3;i++){b.page.runTimers();await b.quiet();}};
  b.read=async function(){b.page.run('refetchServerState()');await b.quiet();};
  b.run=function(code){return b.page.run(code);};
  b.get=function(code){return JSON.parse(b.page.run('JSON.stringify('+code+')'));};
  b.rec=function(list,id){return b.get('state.'+list+'.find(function(r){return r.id==='+JSON.stringify(id)+';})||null');};
  b.type=function(id,text){var el=b.page.el(id);el.value=text;el.dispatchEvent({type:'input',bubbles:true});};
  b.asks=function(){return b.page.el('merge-asks')?b.page.el('merge-asks').textContent:'(no such line)';};
  b.press=function(act){b.page.el('merge-asks').querySelector('[data-act="'+act+'"]').click();};
  return b;
}
// The invented book, written an hour ago, so every act in a case is newer.
function start(){var b=stub.book();b.councilHistory={};b.commsView='pipeline';var now=b.comms[0].createdAt;return JSON.parse(JSON.stringify(b).split(now).join(new Date(Date.parse(now)-3600000).toISOString()));}
// A fresh file and pages that have read it.
async function pages(n){
  fs.rmSync(path.join(dir,'state'),{recursive:true,force:true});
  var out=[],book=JSON.stringify(start());
  for(var i=0;i<n;i++){var b=browser();b.storage.set(KEY,book);await b.open();await b.save();out.push(b);}
  return out;
}
// Both pages opened again from their storage, then the file: all three agree.
async function agree(list){
  for(var i=0;i<list.length;i++){await list[i].save();}
  for(i=0;i<list.length;i++){await list[i].open();await list[i].save();}
  for(i=0;i<list.length;i++){await list[i].read();}
  var f=file(),want=LISTS.map(function(l){return f[l].map(function(r){return r.id;}).sort().join();}).join('|');
  for(i=0;i<list.length;i++){var got=LISTS.map(function(l){return list[i].get('(state.'+l+'||[]).map(function(r){return r.id;})').sort().join();}).join('|');if(got!==want)return 'page '+(i+1)+' holds '+got+', the file '+want;}
  return true;
}

(async function(){
  await startServer();
  var a,b,two;

  // --- A: a form open here, a change made elsewhere -------------------------------
  await attempt('A1 a reply that lands under an open card form stays, with the text typed here',async function(){
    [a]=await pages(1);
    a.run("openCommModal('k2')");
    await elsewhere(function(s){reply(s,'k2');});
    await a.read();
    var shown=a.page.el('k-status').value;
    a.type('k-hook','A hook typed here');a.run('closeCommModal()');await a.save();
    var r=row('comms','k2');
    if(r.hook!=='A hook typed here'||r.status!=='replied'||r.statusHistory.filter(function(h){return h.status==='replied';}).length!==1)return JSON.stringify([r.hook,r.status,r.statusHistory]);
    return shown==='replied'||'the open form still showed '+shown;
  });
  await attempt('A2 the same when the page did not read the file again before its save',async function(){
    [a]=await pages(1);
    a.run("openCommModal('k2')");await elsewhere(function(s){reply(s,'k2');});
    a.type('k-hook','A hook typed here');a.run('closeCommModal()');await a.save();
    var r=row('comms','k2');
    return r.hook==='A hook typed here'&&r.status==='replied'&&r.statusHistory.some(function(h){return h.status==='replied';})&&a.rec('comms','k2').status==='replied'||JSON.stringify([r.hook,r.status,r.statusHistory]);
  });
  await attempt('A3 letters typed just before the answer comes are kept',async function(){
    [a]=await pages(1);
    a.run("openCommModal('k2')");await elsewhere(function(s){reply(s,'k2');});
    a.type('k-subject','Half a subj');await a.read();
    if(a.page.el('k-subject').value!=='Half a subj')return 'the field shows '+a.page.el('k-subject').value;
    a.type('k-subject','Half a subject, finished');a.run('closeCommModal()');await a.save();
    var r=row('comms','k2');return r.subject==='Half a subject, finished'&&r.status==='replied'||JSON.stringify([r.subject,r.status]);
  });
  await attempt('A4 a person\'s form: notes typed here, a website and a tier written elsewhere',async function(){
    [a]=await pages(1);
    a.run("openContactModal('p1')");
    await elsewhere(function(s){var p=find(s,'network','p1');p.website='https://example.com/new';p.updatedAt=later();});
    a.type('c-notes','Notes typed here');a.run("flushAutosaveNow();hideModal('modal-contact');editingContactId=null");await a.save();
    var r=row('network','p1');return r.notes==='Notes typed here'&&r.website==='https://example.com/new'||JSON.stringify([r.notes,r.website]);
  });
  await attempt('A5 a room\'s form: notes typed here; its place, its status and a co-host written elsewhere',async function(){
    [a]=await pages(1);
    a.run("openEventModal('e1')");
    await elsewhere(function(s){var e=find(s,'events','e1'),t=later();e.venue='Another Hall';e.status='selected';e.statusHistory.push({status:'selected',timestamp:t});e.updatedAt=t;});
    await a.read();a.type('ev-notes','Notes typed here');a.run('saveEvent()');await a.save();
    var r=row('events','e1');return r.notes==='Notes typed here'&&r.venue==='Another Hall'&&r.status==='selected'&&r.statusHistory.length===2||JSON.stringify([r.notes,r.venue,r.status,r.statusHistory.length]);
  });
  await attempt('A6 a call\'s form: a line and a note typed here, a line and a door written elsewhere',async function(){
    [a]=await pages(1);
    a.run("openCallModal('c2')");var box=a.page.el('cl-attempts').value;
    await elsewhere(function(s){var c=find(s,'calls','c2'),t=later();c.door='Another door';c.attempts.push({at:'2026-12-01T10:00:00.000Z',disposition:'gatekeeper',note:'elsewhere'});c.updatedAt=t;});
    await a.read();a.type('cl-attempts',box+'\n2026-12-02 11:00 no answer typed here');a.type('cl-notes','Notes typed here');a.run('saveCall()');await a.save();
    var r=row('calls','c2'),said=r.attempts.map(function(x){return x.disposition;}).sort().join();
    return r.door==='Another door'&&r.notes==='Notes typed here'&&said==='connected,gatekeeper,no answer'||JSON.stringify([r.door,r.notes,said]);
  });
  await attempt('A7 an artifact\'s form: notes typed here, an outcome written elsewhere',async function(){
    [a]=await pages(1);
    a.run("openArtifactModal('a1')");
    await elsewhere(function(s){var r=find(s,'artifacts','a1');r.outcome='meeting';r.updated=later();});
    await a.read();a.type('ar-notes','Notes typed here');a.run('saveArtifact()');await a.save();
    var r=row('artifacts','a1');return r.notes==='Notes typed here'&&r.outcome==='meeting'||JSON.stringify([r.notes,r.outcome]);
  });
  await attempt('A8 no form open: a status moved here and notes on the same person elsewhere, both stand',async function(){
    [a]=await pages(1);
    await elsewhere(function(s){var p=find(s,'network','p2');p.notes='Written elsewhere';p.updatedAt=later();});
    a.run("changePersonTier('p2','contact')");await a.save();
    var r=row('network','p2');return r.tier==='contact'&&r.notes==='Written elsewhere'&&r.tierHistory.length===2||JSON.stringify([r.tier,r.notes,r.tierHistory]);
  });

  // --- S: fields that tell one story move as one -----------------------------------------
  function story(id){var r=row('comms',id);return [r.status,r.sentDate,r.statusHistory.map(function(x){return x.status;}).join()].join(' | ');}
  await attempt('S1 a status moved on both sides: every row stands, the newest is the status, and the page asks',async function(){
    [a]=await pages(1);var day=row('comms','k2').sentDate;
    a.run("archiveComm('k2')");await elsewhere(function(s){reply(s,'k2');});await a.save();
    var t=a.asks();return story('k2')==='replied | '+day+' | draft,sent,ghosted,replied'&&/Card k2/.test(t)&&/STATUS/.test(t)&&/REPLIED/.test(t)&&/WENT QUIET/.test(t)||story('k2')+' '+t;
  });
  await attempt('S2 the answer USE THE OTHER moves the status by a new history row',async function(){
    a.press('ask-other');await a.save();var r=row('comms','k2'),h=r.statusHistory;
    return r.status==='ghosted'&&h.length===5&&h[4].status==='ghosted'&&a.asks()===''||story('k2')+' '+a.asks();
  });
  await attempt('S3 moved here and back again while it went quiet elsewhere: the status is the newest row, never one side\'s half',async function(){
    [a]=await pages(1);
    await elsewhere(function(s){var c=find(s,'comms','k2'),t=new Date(Date.now()-300000).toISOString();c.status='ghosted';c.statusHistory.push({status:'ghosted',timestamp:t});c.updatedAt=t;});
    a.run("setCommStatus(state.comms.find(function(c){return c.id==='k2';}),'replied');setCommStatus(state.comms.find(function(c){return c.id==='k2';}),'sent');saveState()");await a.save();
    var r=row('comms','k2');return r.status===r.statusHistory[r.statusHistory.length-1].status&&r.statusHistory.length===5||story('k2');
  });
  await attempt('S4 only one side moved the status: its status, its history and its date stand whole beside the other side\'s text',async function(){
    [a]=await pages(1);
    a.run("openCommModal('k3')");a.type('k-hook','Typed here');
    await elsewhere(function(s){var c=find(s,'comms','k3'),t=later();c.status='sent';c.sentDate='2026-12-22';c.statusHistory.push({status:'sent',timestamp:t});c.updatedAt=t;});
    a.run('closeCommModal()');await a.save();
    return story('k3')==='sent | 2026-12-22 | draft,scheduled,sent'&&row('comms','k3').hook==='Typed here'&&a.asks()===''||story('k3')+' '+a.asks();
  });
  await attempt('S5 a send date typed here, a reply written elsewhere: the reply stands with the typed date',async function(){
    [a]=await pages(1);
    a.run("openCommModal('k2')");await elsewhere(function(s){reply(s,'k2');});a.type('k-sentdate','2026-12-19');a.run('closeCommModal()');await a.save();
    return story('k2')==='replied | 2026-12-19 | draft,sent,replied'||story('k2');
  });
  await attempt('S6 a call closed elsewhere and dialed here later: both lines stand, and its stage is the one the newest act gives',async function(){
    [a]=await pages(1);
    await elsewhere(function(s){var c=find(s,'calls','c2'),t=new Date(Date.now()-300000).toISOString();c.attempts.push({at:t,disposition:'not interested',note:''});c.closedAt=t;c.status='closed';c.statusHistory.push({status:'closed',timestamp:t});c.updatedAt=t;});
    a.run("quickLogAttempt('c2','callback booked')");await a.save();
    var r=row('calls','c2');return r.status==='followup'&&!r.closedAt&&r.attempts.length===3&&/STAGE/.test(a.asks())&&/CLOSED/.test(a.asks())||JSON.stringify([r.status,r.closedAt,r.attempts.length,a.asks()]);
  });
  await attempt('S7 a room selected in the form and skipped elsewhere: the form\'s act is the newest, the other is asked about',async function(){
    [a]=await pages(1);
    a.run("openEventModal('e1')");await elsewhere(function(s){var e=find(s,'events','e1'),t=new Date(Date.now()-300000).toISOString();e.status='skipped';e.statusHistory.push({status:'skipped',timestamp:t});e.updatedAt=t;});
    await a.read();a.type('ev-status','selected');a.run('saveEvent()');await a.save();
    var r=row('events','e1');return r.status==='selected'&&r.statusHistory.map(function(x){return x.status;}).join()==='candidate,skipped,selected'&&/SKIPPED/.test(a.asks())||JSON.stringify([r.status,r.statusHistory,a.asks()]);
  });

  // --- Q: one field changed on both sides ---------------------------------------------
  async function both(){
    [a]=await pages(1);
    a.run("openCommModal('k2')");
    await elsewhere(function(s){var c=find(s,'comms','k2');c.hook='The hook written elsewhere';c.updatedAt=later();});
    a.type('k-hook','The hook typed here');a.run('closeCommModal()');await a.save();
  }
  await attempt('Q1 one field changed on both sides: this page\'s stands, the other is shown whole, and one line asks',async function(){
    await both();var t=a.asks();
    return row('comms','k2').hook==='The hook typed here'&&/Card k2/.test(t)&&/HOOK/.test(t)&&/The hook typed here/.test(t)&&/The hook written elsewhere/.test(t)||JSON.stringify([row('comms','k2').hook,t]);
  });
  await attempt('Q2 the question is still there after a reload; USE THE OTHER writes it, and the line goes',async function(){
    await both();await a.open();await a.save();
    if(!/written elsewhere/.test(a.asks()))return 'after a reload: '+a.asks();
    a.press('ask-other');await a.save();
    return row('comms','k2').hook==='The hook written elsewhere'&&a.asks()===''||JSON.stringify([row('comms','k2').hook,a.asks()]);
  });
  await attempt('Q3 KEEP MINE changes nothing but the line',async function(){
    await both();a.press('ask-mine');await a.save();
    return row('comms','k2').hook==='The hook typed here'&&a.asks()===''||JSON.stringify([row('comms','k2').hook,a.asks()]);
  });
  await attempt('Q4 the same in a room\'s form, saved over a change already read',async function(){
    [a]=await pages(1);
    a.run("openEventModal('e1')");await elsewhere(function(s){var e=find(s,'events','e1');e.notes='Notes elsewhere';e.updatedAt=later();});await a.read();
    a.type('ev-notes','Notes typed here');a.run('saveEvent()');await a.save();
    return row('events','e1').notes==='Notes typed here'&&/NOTES/.test(a.asks())&&/Notes elsewhere/.test(a.asks())||JSON.stringify([row('events','e1').notes,a.asks()]);
  });
  await attempt('Q5 the same text on both sides asks nothing',async function(){
    [a]=await pages(1);
    a.run("openCommModal('k2')");await elsewhere(function(s){var c=find(s,'comms','k2');c.hook='One hook';c.updatedAt=later();});
    a.type('k-hook','One hook');a.run('closeCommModal()');await a.save();
    return row('comms','k2').hook==='One hook'&&a.asks()===''||a.asks();
  });

  // --- D: a deletion ------------------------------------------------------------------------
  var DELETE={comms:["editingCommId='k3';deleteComm()",'k3'],network:["editingContactId='p1';deleteContact()",'p1'],events:["editingEventId='e2';deleteEvent()",'e2'],
    artifacts:["editingArtifactId='a2';deleteArtifact()",'a2'],calls:["editingCallId='c1';deleteCall()",'c1'],blockedHosts:["unblockHost('b1')",'b1']};
  for(var list of LISTS)await (async function(list){
    await attempt('D1 '+list+': deleted here while the other page saves: it stays deleted on both and in the file',async function(){
      two=await pages(2);a=two[0];b=two[1];
      b.run("openCommModal('k2')");b.type('k-subject','From the other page');b.run('closeCommModal()');
      a.run(DELETE[list][0]);await b.save();await a.save();
      if(row(list,DELETE[list][1]))return 'the file still has it';
      if(row('comms','k2').subject!=='From the other page')return 'the other page\'s subject is gone';
      return agree(two);
    });
  })(list);
  await attempt('D2 deleted here, the page closed before its save, opened again: it stays deleted',async function(){
    [a]=await pages(1);a.run(DELETE.comms[0]);
    await elsewhere(function(s){find(s,'comms','k2').subject='x';find(s,'comms','k2').updatedAt=later();});
    await a.open();await a.save();
    return !row('comms','k3')&&!a.rec('comms','k3')||'it came back';
  });
  await attempt('D3 deleted here and changed elsewhere since: it comes back, and one line says which and why',async function(){
    [a]=await pages(1);a.run(DELETE.comms[0]);await elsewhere(function(s){reply(s,'k3');});await a.save();
    var t=a.asks();return !!row('comms','k3')&&!!a.rec('comms','k3')&&/Card k3/.test(t)&&/came back/i.test(t)&&/changed elsewhere/i.test(t)||JSON.stringify([!!row('comms','k3'),t]);
  });
  await attempt('D4 the line that says so is put away with OK, and the next deletion holds',async function(){
    a.press('ask-seen');if(a.asks()!=='')return a.asks();
    a.run(DELETE.comms[0]);await a.save();await a.read();return !row('comms','k3')&&!a.rec('comms','k3')||'it came back';
  });
  await attempt('D5 deleted elsewhere while changed here: the change is not lost, and one line says so',async function(){
    two=await pages(2);a=two[0];b=two[1];
    b.run("openCommModal('k3')");b.type('k-hook','Typed in the other page');b.run('closeCommModal()');
    a.run(DELETE.comms[0]);await a.save();await b.save();
    var r=row('comms','k3');return !!r&&r.hook==='Typed in the other page'&&/Card k3/.test(b.asks())||JSON.stringify([r&&r.hook,b.asks()]);
  });
  await attempt('D7 the same for a card a program wrote with few fields, which the page filled in as it read it',async function(){
    [a]=await pages(1);await elsewhere(function(s){s.comms.push({id:'bare',title:'Bare',status:'draft',target:'bare@example.com'});});await a.read();await a.save();
    if(!a.rec('comms','bare'))return 'it never came';await elsewhere(function(s){s.comms=s.comms.filter(function(c){return c.id!=='bare';});});await a.read();
    return !a.rec('comms','bare')&&a.asks()===''||'it stayed: '+a.asks();
  });
  await attempt('D6 deleted elsewhere and untouched here: it goes, as before',async function(){
    two=await pages(2);a=two[0];b=two[1];a.run(DELETE.comms[0]);await a.save();await b.read();return !b.rec('comms','k3')||'it stayed';
  });

  // --- N: made while a save is out -----------------------------------------------------------
  await attempt('N1 a card and a blocked host made while a save is out are still here, and in the file, after the next read',async function(){
    [a]=await pages(1);
    a.run("quickCloseCall('c1')");a.hold=function(m,n){return m==='POST'&&n==='/state';};a.page.runTimers();await a.quiet();
    if(a.parked.length!==1)return 'no save was out';
    a.run("var made=openCommModal();");a.type('k-title','Made meanwhile');a.run("closeCommModal();blockHost('e4')");
    a.parked.shift()();await a.quiet();await a.read();
    var held=a.get("[state.comms.some(function(c){return c.title==='Made meanwhile';}),state.blockedHosts.length]");
    if(held.join()!=='true,2')return 'the page holds '+held;
    await a.save();var f=file();
    return f.comms.some(function(c){return c.title==='Made meanwhile';})&&f.blockedHosts.length===2||'the file does not have them';
  });

  await attempt('N2 cards and people a program wrote with no ID, or a number for one: each is there once, in both pages and the file, with an ID its button finds',async function(){
    two=await pages(2);a=two[0];b=two[1];
    await elsewhere(function(s){['One','Two','Three'].forEach(function(n,i){s.comms.push({title:'Agent '+n,status:'draft',target:n+'@example.com',updatedAt:later()});s.network.push({id:i+7,name:'Person '+n,email:n+'@example.net',updatedAt:later()});});s.events[0].met=[8];s.events[0].updatedAt=later();});
    await a.read();await b.read();await a.save();await b.save();await a.read();await b.read();
    var ok=await agree(two);if(ok!==true)return ok;
    var f=file(),t=f.comms.map(function(c){return c.title;}).filter(function(x){return /Agent/.test(x);}).sort().join(),n=f.network.map(function(c){return c.name;}).filter(function(x){return /^Person (One|Two|Three)$/.test(x);}).sort().join();
    if(t!=='Agent One,Agent Three,Agent Two'||n!=='Person One,Person Three,Person Two')return t+' / '+n;
    if(!f.comms.concat(f.network).every(function(r){return typeof r.id==='string'&&r.id;}))return 'a row has no ID';
    var met=f.events.filter(function(e){return e.id==='e1';})[0].met.map(function(id){return f.network.filter(function(c){return c.id===id;}).map(function(c){return c.name;}).join();}).join();
    if(met!=='Person Two')return 'the room met '+met;
    a.run("g('comm-search').value='agent two';renderCommSearch()");a.page.el('comm-search-results').querySelector('[data-id]').click();return a.page.el('k-title').value==='Agent Two'||'the button opened '+a.page.el('k-title').value;
  });
  var twin=function(text,note){return {title:text,status:'draft',target:'same@example.com',subject:note,updatedAt:later()};};
  function twins(list){return list.filter(function(c){return c.target==='same@example.com';}).map(function(c){return c.title+'/'+c.subject;}).sort().join();}
  await attempt('N4 two rows about the same thing, both with no ID: two they stay, each with its own words, whatever order they come in',async function(){
    two=await pages(2);a=two[0];b=two[1];
    await elsewhere(function(s){s.comms.push(twin('Same','one'),twin('Same','two'));});await a.read();await a.read();await b.read();
    if(twins(a.get('state.comms'))!=='Same/one,Same/two')return 'page one: '+twins(a.get('state.comms'));
    await elsewhere(function(s){s.comms.reverse();s.comms.unshift(twin('Same','three'));});await a.read();await b.read();
    var ok=await agree(two);if(ok!==true)return ok;var t=[file().comms,a.get('state.comms'),b.get('state.comms')].map(twins).join(' | ');
    return t==='Same/one,Same/three,Same/two | Same/one,Same/three,Same/two | Same/one,Same/three,Same/two'||t;
  });
  await attempt('N5 a row with no ID whose words change between two reads is one row, with the new words',async function(){
    two=await pages(2);a=two[0];b=two[1];
    await elsewhere(function(s){s.comms.push(twin('First words','one'));});await a.read();await b.read();
    await elsewhere(function(s){var c=s.comms.filter(function(c){return c.target==='same@example.com';})[0];c.title='Other words';c.updatedAt=later();});await a.read();
    var ok=await agree(two);if(ok!==true)return ok;var t=[file().comms,a.get('state.comms'),b.get('state.comms')].map(twins).join(' | ');
    return t==='Other words/one | Other words/one | Other words/one'||t;
  });
  await attempt('N6 its words change after the page has written its ID: the same row still',async function(){
    [a]=await pages(1);await elsewhere(function(s){s.comms.push(twin('First words','one'));});await a.read();await a.save();
    var id=file().comms.filter(function(c){return c.target==='same@example.com';})[0].id;
    await elsewhere(function(s){var c=find(s,'comms',id);c.title='Other words';c.updatedAt=later();s.comms.push(twin('First words','a new one'));});await a.read();await a.save();
    var t=twins(file().comms);return t==='First words/a new one,Other words/one'&&find(file(),'comms',id).title==='Other words'||t;
  });
  await attempt('N3 an empty row in the file holds nothing: the page reads the rest',async function(){
    [a]=await pages(1);await elsewhere(function(s){var c=find(s,'comms','k2');c.subject='Read';c.updatedAt=later();s.comms.push(null);});await a.read();
    return a.rec('comms','k2').subject==='Read'&&a.get('state.comms.length')===5||a.rec('comms','k2').subject;
  });

  // --- M: a list the file does not carry ----------------------------------------------------------
  for(list of ['events','artifacts','calls','blockedHosts'])await (async function(list){
    await attempt('M1 '+list+': left out of the file, the page keeps its own and sends them back',async function(){
      [a]=await pages(1);var n=a.get('state.'+list+'.length');
      await elsewhere(function(s){delete s[list];});await a.read();
      if(a.get('state.'+list+'.length')!==n)return 'the page holds '+a.get('state.'+list+'.length')+' of '+n;
      await a.save();return (file()[list]||[]).length===n||'the file has '+(file()[list]||[]).length;
    });
    // v0.23.16: a list of two or more that arrives empty is kept first and asked about; a list of one goes, as before.
    if(start()[list].length>1)await attempt('M2 '+list+': there and empty, two or more held here: they are kept, go back in the file, and one line asks',async function(){
      [a]=await pages(1);var n=a.get('state.'+list+'.length');await elsewhere(function(s){s[list]=[];});await a.read();var at=a.get('state.'+list+'.length');await a.save();
      return n>1&&at===n&&a.get('state.'+list+'.length')===n&&file()[list].length===n&&a.asks().indexOf('THE STATE FILE LEFT OUT '+n+' RECORDS.')===0||[n,at,file()[list].length,a.asks()].join();
    });
    await attempt('M2 '+list+': there and empty, one held here: it empties here, as before',async function(){
      [a]=await pages(1);a.run("state."+list+".slice(1).forEach(function(r){markGone('"+list+"',r.id);});state."+list+"=state."+list+".slice(0,1);saveState()");await a.save();
      if(file()[list].length!==1)return 'the file holds '+file()[list].length;await elsewhere(function(s){s[list]=[];});await a.read();return a.get('state.'+list+'.length')===0&&a.asks()===''||a.asks();
    });
  })(list);

  // --- P: records other programs write with fewer fields than the page keeps ------------------
  for(var reopen of [false,true])await (async function(reopen){
    await attempt('P1 source rows of three fields, written twice by a program with one corrected, the page '+(reopen?'closed and opened':'open')+' between: two rows, the new ones',async function(){
      [a]=await pages(1);var rows=function(second){return [{claim:'First claim',url:'https://example.com/1',section:'para 1'},{claim:second,url:'https://example.com/2',section:'para 2'}];};
      await elsewhere(function(s){var c=find(s,'comms','k1');c.sources=rows('Second claim');c.updatedAt=later();});await a.read();if(reopen)await a.open();
      await elsewhere(function(s){var c=find(s,'comms','k1');c.sources=rows('Second claim, corrected');c.updatedAt=later();});await a.read();
      a.run("openContactModal('p1')");a.type('c-notes','Something else');a.run("flushAutosaveNow();hideModal('modal-contact');editingContactId=null");await a.save();
      var t=[a.rec('comms','k1'),row('comms','k1')].map(function(c){return c.sources.map(function(r){return r.claim;}).join();}).join(' | ');
      return t==='First claim,Second claim, corrected | First claim,Second claim, corrected'&&a.asks()===''||t+' '+a.asks();
    });
  })(reopen);
  var SLIM={comms:{title:'Slim card',status:'draft'},network:{name:'Slim Person'},events:{title:'Slim room',start:'2027-02-01T18:00'},artifacts:{title:'Slim piece',whyItEarned:'It did'},calls:{company:'Slim Co',hook:'Why'},blockedHosts:{name:'Slim Host'}};
  for(list of LISTS)await (async function(list){
    await attempt('P2 '+list+': a record of a few fields, removed by the program that wrote it, goes here too, with no line',async function(){
      [a]=await pages(1);await elsewhere(function(s){s[list].push(Object.assign({id:'slim'},SLIM[list]));});await a.read();if(!a.rec(list,'slim'))return 'it never came';
      await elsewhere(function(s){s[list]=s[list].filter(function(r){return r.id!=='slim';});});await a.read();var held=a.rec(list,'slim');await a.save();
      return !held&&!row(list,'slim')&&a.asks()===''||(held?'it stayed here ':'')+(row(list,'slim')?'it is back in the file ':'')+a.asks();
    });
  })(list);
  var LATER={events:['cost',25,'cost 25'],network:['company','New Co','company'],calls:['door','The desk','door'],artifacts:['outcome','meeting','outcome'],comms:['hook','A hook','hook']};
  for(list of Object.keys(LATER))await (async function(list){
    await attempt('P3 '+list+': '+LATER[list][2]+' written later on a record of a few fields: here and in the file after the next save',async function(){
      [a]=await pages(1);await elsewhere(function(s){s[list].push(Object.assign({id:'slim'},SLIM[list]));});await a.read();
      await elsewhere(function(s){find(s,list,'slim')[LATER[list][0]]=LATER[list][1];});await a.read();
      a.run("openCommModal('k5')");a.type('k-subject','Something else');a.run('closeCommModal()');await a.save();var k=LATER[list][0];
      return a.rec(list,'slim')[k]===LATER[list][1]&&row(list,'slim')[k]===LATER[list][1]&&a.asks()===''||JSON.stringify([a.rec(list,'slim')[k],row(list,'slim')[k],a.asks()]);
    });
  })(list);
  await attempt('P4 what a person does to a record of a few fields stands through the reads that follow',async function(){
    [a]=await pages(1);await elsewhere(function(s){s.network.push({id:'slim',name:'Slim Person'});s.events.push({id:'slim',title:'Slim room',whyThisRoom:'x'});});await a.read();await new Promise(function(r){setTimeout(r,5);});
    a.run("changePersonTier('slim','acquaintance');quickEventStatus('slim','selected')");await new Promise(function(r){setTimeout(r,5);});
    await a.read();await a.read();var here=a.rec('network','slim').tier+' '+a.rec('events','slim').status;await a.save();
    return here==='acquaintance selected'&&row('network','slim').tier==='acquaintance'&&row('events','slim').status==='selected'&&a.asks()===''||here+' '+a.asks();
  });
  // A call a program writes with its state alone: no attempts, no history, no time.
  const BARE={id:'x1',company:'Bare Co',hook:'Why'},X1="callsList().find(function(c){return c.id==='x1';})";
  const putCall=more=>elsewhere(function(st){st.calls=st.calls.filter(function(r){return r.id!=='x1';}).concat([Object.assign({},BARE,more)]);});
  const moment=()=>new Promise(r=>setTimeout(r,8));
  const lines=a=>/Bare Co/.test(a.asks())?a.asks().slice(0,160):'';
  const QUEUED=[{status:'queued',timestamp:'2026-12-01T18:00:00.000Z'}];
  for(const how of ['with no history','with a history short of that row','open first, then skipped'])await attempt('P5 a call written as skipped, with no time, '+how+', and reopened here: it stays open through the reads that follow, with no line',async function(){
    const [a]=await pages(1),more=how==='with a history short of that row'?{status:'skipped',statusHistory:QUEUED}:{status:'skipped'};
    if(how==='open first, then skipped'){await putCall({});await a.read();await moment();}
    await putCall(more);await a.read();if(a.rec('calls','x1').status!=='closed')return 'came in as '+a.rec('calls','x1').status;
    await moment();a.run('reopenCall('+X1+');saveState()');for(let i=0;i<3;i++){await moment();await a.read();}const here=a.rec('calls','x1');await a.save();
    return here.closedAt===''&&here.status==='queued'&&!lines(a)&&(row('calls','x1').closedAt||'')===''&&row('calls','x1').status==='queued'||JSON.stringify([here.status,here.closedAt,row('calls','x1').status,lines(a)]);
  });
  for(const more of [{status:'skipped'},{status:'skipped',statusHistory:QUEUED},{status:'called',statusHistory:QUEUED},{status:'called'}])await attempt('P6 a call written as '+more.status+(more.statusHistory?', its history short of that row':', with no history')+': read again and again, it is the same call',async function(){
    const [a]=await pages(1);await putCall(more);await a.read();const was=JSON.stringify(a.rec('calls','x1')),saves=a.saves;
    for(let i=0;i<3;i++){await moment();await a.read();}
    return JSON.stringify(a.rec('calls','x1'))===was&&a.saves===saves&&!lines(a)||was+' // '+JSON.stringify(a.rec('calls','x1'));
  });
  await attempt('P7 an open call the program then writes as skipped, with no time: closed here too',async function(){
    const [a]=await pages(1);await putCall({});await a.read();const first=a.rec('calls','x1').status;await moment();await putCall({status:'skipped'});await a.read();await moment();await a.read();
    return first==='queued'&&a.rec('calls','x1').status==='closed'&&!lines(a)||JSON.stringify([first,a.rec('calls','x1'),lines(a)]);
  });
  await attempt('P8 the program\'s next word on a reopened call, a field of its own: the field comes in and the call stays open',async function(){
    const [a]=await pages(1);await putCall({status:'skipped'});await a.read();await moment();a.run('reopenCall('+X1+');saveState()');await putCall({status:'skipped',door:'The desk'});await a.read();await a.save();await a.read();
    const h=a.rec('calls','x1');return h.closedAt===''&&h.door==='The desk'&&row('calls','x1').door==='The desk'&&(row('calls','x1').closedAt||'')===''&&!lines(a)||JSON.stringify([h.closedAt,h.door,row('calls','x1'),lines(a)]);
  });

  await attempt('P9 the mark of a whole history: through the file to another page, kept when a program changes a field, gone when a program writes the card without it, and never given to a card from before',async function(){
    const [a,b]=await pages(2),W=(p,id)=>(p.rec('comms',id)||{}).historyWhole;
    a.run("openCommModal()");a.type('k-title','Marked here');a.run('closeCommModal()');const id=a.run('state.comms[state.comms.length-1].id');await a.save();await b.read();
    const one=[W(a,id),row('comms',id).historyWhole,W(b,id),W(b,'k1')].join();
    await elsewhere(function(s){s.comms.find(function(c){return c.id===id;}).hook='From a program';});b.run("openCommModal("+JSON.stringify(id)+")");b.type('k-subject','From the other page');b.run('closeCommModal()');await b.save();await a.read();
    const two=[W(a,id),W(b,id),a.rec('comms',id).hook,a.rec('comms',id).subject].join();
    await elsewhere(function(s){delete s.comms.find(function(c){return c.id===id;}).historyWhole;});await a.read();await b.read();await a.save();
    const three=[W(a,id),W(b,id),row('comms',id).historyWhole,a.asks()].join();
    return one==='true,true,true,'&&two==='true,true,From a program,From the other page'&&three===',,,'||[one,two,three].join(' | ');
  });

  // --- T: two pages in one browser, and a page with no record of the file yet --------------------------
  await attempt('T1 two pages on one storage: the older page\'s copy, opened again, keeps the other\'s change',async function(){
    two=await pages(1);a=two[0];b=browser(a.storage);await b.open();await b.save();
    a.run("openCommModal('k2')");a.type('k-hook','Changed in the first page');a.run('closeCommModal()');await a.save();
    b.run("openCommModal('k3')");b.type('k-subject','Changed in the second');b.run('closeCommModal();');
    await b.open();await b.save();
    var f=[row('comms','k2').hook,row('comms','k3').subject];return f.join('|')==='Changed in the first page|Changed in the second'||f.join('|');
  });
  await attempt('T1b a deletion in one tab, any save in the other, and a third page: the file and all three agree',async function(){
    two=await pages(2);a=two[0];var c=two[1];b=browser(a.storage);await b.open();await b.save();
    a.run(DELETE.comms[0]);b.run("openCommModal('k2')");b.type('k-hook','From the second tab');b.run('closeCommModal()');await b.save();await a.save();
    if(row('comms','k3'))return 'the file still has it';
    if(row('comms','k2').hook!=='From the second tab')return 'the file has '+row('comms','k2').hook;
    return agree([a,b,c]);
  });
  // --- L: an answer that comes late ------------------------------------------------------------
  var ASKS=function(m,n){return m==='GET'&&n==='/state';};
  await attempt('L1 one tab asks for the file and waits; the other blocks a host, and the store, the file and the first tab learn of it; the old answer then comes: the host stays everywhere',async function(){
    two=await pages(1);a=two[0];b=browser(a.storage);await b.open();await b.save();await a.read();
    a.hold=ASKS;a.run('refetchServerState()');await a.quiet();if(a.parked.length!==1)return 'nothing was out';
    b.run("addBlockedHost('Late Host','host:late');saveState()");await b.save();a.run("openCommModal('k5')");a.type('k-subject','Any save');a.run('closeCommModal()');await a.save();
    a.parked.shift()();await a.quiet();b.run("openCommModal('k4')");b.type('k-subject','The other tab saves next');b.run('closeCommModal()');await b.save();await a.save();await a.read();await b.read();
    var n=[file().blockedHosts,a.get('state.blockedHosts'),b.get('state.blockedHosts')].map(function(l){return l.filter(function(x){return x.name==='Late Host';}).length;}).join();return n==='1,1,1'||n;
  });
  await attempt('L2 the same at a tab\'s opening',async function(){
    two=await pages(1);a=two[0];b=browser(a.storage);b.hold=ASKS;await b.open();if(b.parked.length!==1)return 'nothing was out';
    a.run("addBlockedHost('Late Host','host:late');saveState()");await a.save();b.run("openCommModal('k5')");b.type('k-subject','Any save');b.run('closeCommModal()');b.page.runTimers(600);await b.quiet();
    b.parked.shift()();await b.quiet();a.run("openCommModal('k4')");a.type('k-subject','The other tab saves next');a.run('closeCommModal()');await a.save();await b.save();await a.read();await b.read();
    var n=[file().blockedHosts,a.get('state.blockedHosts'),b.get('state.blockedHosts')].map(function(l){return l.filter(function(x){return x.name==='Late Host';}).length;}).join();return n==='1,1,1'||n;
  });
  await attempt('L3 a file put back by hand, at an earlier revision, is taken at a read',async function(){
    [a]=await pages(1);var early=fs.readFileSync(stateFile);await elsewhere(function(s){s.comms.push({id:'after',title:'After the copy',status:'draft',updatedAt:later()});});await elsewhere(function(s){s.note='x';});await a.read();
    if(!a.rec('comms','after'))return 'the page never read it';fs.writeFileSync(stateFile,early);await a.read();return !a.rec('comms','after')&&a.run('_stateRev')===file().rev||'revision '+a.run('_stateRev')+' of '+file().rev;
  });
  // Two tabs that hold one book in the same text: the other tab's save carries a card marked SENT here, and only
  // then is its day typed here. The day typed is the one on the card, in the file and in the tracker.
  for(var held of [false,true])await (async function(held){
    await attempt('L5 a send day typed here after the other tab\'s save took the card to the file as sent today'+(held?', and before that save\'s answer came':'')+': the typed day stays, with no line',async function(){
      two=await pages(1);a=two[0];await a.open();await a.save();b=browser(a.storage);await b.open();await b.save();await a.read();await a.save();
      a.run("openCommModal('k2')");a.type('k-hook','Any edit');a.run('closeCommModal()');b.run("openContactModal('p1')");b.type('c-notes','A note');b.page.runTimers(600);await a.save();
      a.run("openCommModal('k1')");a.type('k-status','sent');a.run('flushAutosaveNow()');var today=a.rec('comms','k1').sentDate,typed='2026-01-15';
      if(held){b.hold=function(m,n){return m==='POST'&&n==='/state'&&file().comms.some(function(c){return c.id==='k1'&&c.status==='sent';});};}
      b.page.runTimers();await b.quiet();if(row('comms','k1').sentDate!==today||(held&&!b.parked.length))return 'the other tab did not take it to the file: '+row('comms','k1').sentDate;
      a.type('k-sentdate',typed);a.run('closeCommModal()');if(held){b.parked.shift()();await b.quiet();}
      await a.save();await b.save();var got=[a.rec('comms','k1').sentDate,row('comms','k1').sentDate];
      await a.open();await a.save();await b.open();await b.save();await a.read();got.push(a.rec('comms','k1').sentDate,b.rec('comms','k1').sentDate,row('comms','k1').sentDate,tracked('k1')['App Sent']);
      return got.every(function(d){return d===typed;})&&row('network','p1').notes==='A note'&&a.asks()+b.asks()===''||got.join()+' '+a.asks();
    });
  })(held);
  // An answer that comes late leaves an older record beside the book. A tab that has read further takes nothing from it.
  for(var what of ['send day','text'])await (async function(what){
    await attempt('L6 a '+what+' changed twice elsewhere, and between the two another tab\'s late answer left its older record: the newer one stands, with no line',async function(){
      two=await pages(1);a=two[0];await a.open();await a.save();b=browser(a.storage);await b.open();await b.save();await a.read();await a.save();
      var field=what==='text'?'trail':'sentDate',old=what==='text'?'first':'2026-01-10',newer=what==='text'?'second':'2026-01-12';
      var put=function(v){return elsewhere(function(s){var c=find(s,'comms','k1'),t=later();if(field==='sentDate'&&c.status!=='sent'){c.status='sent';c.statusHistory.push({status:'sent',timestamp:t});}c[field]=v;c.updatedAt=t;});};
      b.run("openContactModal('p1')");b.type('c-notes','A note');b.page.runTimers(600);b.hold=function(m,n){return m==='POST'&&n==='/state';};b.page.runTimers();await b.quiet();if(!b.parked.length)return 'no save was out';
      a.run("openCommModal('k3')");a.type('k-hook','Any edit');a.run('closeCommModal()');await a.save();
      await put(old);await a.read();if(a.rec('comms','k1')[field]!==old)return 'the first change was not read';
      b.parked.shift()();await b.quiet();var left=JSON.parse(a.storage.get('earthinfra_sync_base_v01')).took,at=a.run('_stateRev');if(!left||left.rev>=at)return 'no older record was left';
      a.run('joinStoredBook()');await put(newer);await a.read();await a.save();
      var got=[a.rec('comms','k1')[field],row('comms','k1')[field],a.asks()].join('|');return got===newer+'|'+newer+'|'||got;
    });
  })(what);
  await attempt('L4 answers that keep coming late do not keep the page asking for ever',async function(){
    [a]=await pages(1);var gets=0,real=a.fetch;a.page.run('var fetch_=fetch');
    a.hold=function(m,n){if(!ASKS(m,n))return false;gets++;return true;};a.run('refetchServerState()');await a.quiet();
    for(var i=0;i<12&&a.parked.length;i++){a.run('_stateRev+=5');a.hold=function(m,n){if(!ASKS(m,n))return false;gets++;return true;};a.parked.shift()();await a.quiet();}
    a.hold=null;while(a.parked.length){a.parked.shift()();await a.quiet();}
    return gets>1&&gets<=4||'it asked '+gets+' times';
  });
  await attempt('T2 storage written by an earlier version has no fingerprints: the newer record wins, as before',async function(){
    [a]=await pages(1);Array.from(a.storage.keys()).filter(function(k){return !/state_v01|state_backup|synced_ids/.test(k);}).forEach(function(k){a.storage.delete(k);});
    await elsewhere(function(s){reply(s,'k2');});await a.open();await a.save();
    return a.rec('comms','k2').status==='replied'&&row('comms','k2').status==='replied'||a.rec('comms','k2').status;
  });
  // A browser with room for the book and its backup, and none for more.
  function tight(from,room){
    var m=new Map(from),set=m.set.bind(m);
    m.set=function(k,v){var n=k.length+String(v).length;m.forEach(function(x,y){if(y!==k)n+=y.length+x.length;});if(n>room)throw new Error('QuotaExceededError');return set(k,v);};
    return m;
  }
  await attempt('F1 a full browser store keeps the book and not the fingerprints: the merge is as before',async function(){
    [a]=await pages(1);var size=JSON.stringify(a.get('state')).length;
    a.storage.delete('earthinfra_sync_base_v01');a=browser(tight(a.storage,size*2+4000));await a.open();await a.save();
    if(a.storage.has('earthinfra_sync_base_v01'))return 'the store was not full';
    a.run("openCommModal('k3')");a.type('k-hook','Typed in a full browser');a.run('closeCommModal()');await a.quiet(); // this page's own save first
    await elsewhere(function(s){reply(s,'k2');});await a.save();await a.open();await a.save();
    var got=[row('comms','k3').hook,row('comms','k2').status,a.rec('comms','k3').hook,a.rec('comms','k2').status,file().comms.length,a.get('state.comms.length')].join('|');
    return got==='Typed in a full browser|replied|Typed in a full browser|replied|5|5'||got;
  });
  await attempt('F2 a book that grows into the fingerprints\' room is saved, and they give way',async function(){
    [a]=await pages(1);await a.open();await a.save();var room=0,base=a.storage.get('earthinfra_sync_base_v01').length;a.storage.forEach(function(v,k){room+=k.length+v.length;});
    a=browser(tight(a.storage,room+2500));await a.open();await a.save();
    a.run("openCommModal('k2')");a.type('k-body','Long. '+'x'.repeat(base));a.run('closeCommModal()');
    var kept=JSON.parse(a.storage.get(KEY)).comms.filter(function(c){return c.id==='k2';})[0].body.length;
    return kept>base||'the stored body has '+kept+' letters';
  });
  await attempt('T3 with nothing changed anywhere, opening and reading again writes nothing',async function(){
    [a]=await pages(1);await a.open();await a.save();var rev=file().rev; // the first opening links the rooms and the people
    await a.open();await a.save();await a.read();await a.save();return file().rev===rev||'revision '+rev+' became '+file().rev;
  });
  await attempt('T4 after a busy run on both pages, both opened again hold what the file holds',async function(){
    two=await pages(2);a=two[0];b=two[1];
    a.run("openCommModal('k2')");b.run("openEventModal('e1')");await elsewhere(function(s){reply(s,'k2');find(s,'calls','c1').door='Elsewhere';find(s,'calls','c1').updatedAt=later();});
    a.type('k-hook','From one');b.type('ev-notes','From two');a.run('closeCommModal()');b.run('saveEvent()');a.run(DELETE.artifacts[0]);b.run("quickArtifactStatus('a1','delivered')");
    await a.save();await b.save();await a.save();var ok=await agree(two);if(ok!==true)return ok;
    var got=[row('comms','k2').hook,row('comms','k2').status,row('events','e1').notes,row('calls','c1').door,!row('artifacts','a2'),row('artifacts','a1').status].join('|');
    return got==='From one|replied|From two|Elsewhere|true|delivered'||got;
  });

  console.log('');
  console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
  if(failures)process.exitCode=1;
})().catch(function(e){console.log('FAIL  the check itself: '+e.stack);process.exitCode=1;}).then(function(){if(child)child.kill();fs.rmSync(dir,{recursive:true,force:true});});
