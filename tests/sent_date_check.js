// sent_date_check.js: THE SEND DATE (infrabot v0.23.2, issue #59: the form
// autosave dropped the send).
//
// Runs the REAL autosaveApplyFields, setCommStatus, commSendClockMs,
// commsSentUndated, autoArchiveStaleComms, archiveComm, reviveComm and
// wireAutosave, extracted from infrabot.html by a brace walk (never a
// re-implementation), with the real homeDate, homeTzNow and parseSourceLines
// beside them, against a SYNTHETIC fixture: invented titles and addresses on
// example.com, timestamps measured from the moment the check runs. The real
// state file never enters this file: the repo is public.
//
// What it pins:
//   S1  a draft flipped to SENT in the form appends a 'sent' history entry,
//       stamps sentDate (the home day) and shows it in the SENT DATE field
//   S2  the case of 2026-12-03: a draft from October flipped to SENT today is
//       not moved to WENT QUIET by the sweep that runs at the next launch
//   S3  a send older than AUTO_ARCHIVE_DAYS still goes quiet, flagged auto
//   S4  a SENT card with no send date and no 'sent' entry is never moved, and
//       commsSentUndated names it for the launch toast
//   S5  archiveComm refuses a draft and leaves it a draft
//   S6  reviveComm stamps the date the founder names, restarts the clock, and
//       refuses a date that does not read YYYY-MM-DD
//   S7  every comm form field, the date picker included, carries a 'change'
//       listener: a date chosen with the picker fires 'change' and no 'input'
//   S8  a card from before, already SENT with no date, is stamped with its own
//       last entry's day on the next form edit, never the day of the edit
//
// Run from the repo root:   node tests/sent_date_check.js
// Optional first argument: a path to a different infrabot.html to measure
// (main's page reads red on S1, S2, S4, S5, S6, S7 and S8).
// Exit 0 on pass, 1 on any failure.

var fs=require('fs'),path=require('path');
var htmlPath=process.argv[2]||path.join(__dirname,'..','infrabot.html');
var html=fs.readFileSync(htmlPath,'utf8');

function extractFn(src,name){
  var start=src.indexOf('function '+name+'(');
  if(start<0)return null;
  var i=src.indexOf('{',start),depth=0;
  for(;i<src.length;i++){
    var ch=src[i];
    if(ch==='{')depth++;
    else if(ch==='}'){depth--;if(depth===0)return src.slice(start,i+1);}
  }
  throw new Error('extract: unbalanced braces in '+name);
}
function extractConstLine(src,name){
  var start=src.indexOf('const '+name+'=');
  if(start<0)throw new Error('extract: const '+name+' not found in '+htmlPath);
  return 'var '+src.slice(start+6,src.indexOf('\n',start));
}

var G=globalThis,ge=eval;
var missing=[];
ge(extractConstLine(html,'AUTO_ARCHIVE_DAYS'));
['homeTzNow','homeDate','parseSourceLines','setCommStatus','commSendClockMs','commsSentUndated',
 'autosaveApplyFields','autoArchiveStaleComms','archiveComm','reviveComm','wireAutosave'].forEach(function(n){
  var f=extractFn(html,n);if(f)ge(f);else missing.push(n);
});

// The page's surroundings, stubbed: DOM elements by id, toasts, dialogs, saves.
var els={},toasts=[],promptAnswer=null,promptAsked=0,confirmAsked=0;
function el(id,tag){return els[id]||(els[id]={id:id,tagName:tag||'INPUT',value:'',on:{},addEventListener:function(t,f){(this.on[t]=this.on[t]||[]).push(f);}});}
G.g=function(id){return els[id]||null;};
G.toast=function(m,k){toasts.push([m,k]);};
G.confirm=function(){confirmAsked++;return true;};
G.prompt=function(){promptAsked++;return promptAnswer;};
['saveState','renderComms','renderOverview','renderMapPins','scheduleAutosave','setAutosaveState',
 'flushAutosaveNow','scheduledPromptDraftSave'].forEach(function(n){G[n]=function(){};});
G._isRestoringFields=false;
G.state={comms:[],profile:{homeTz:'America/Chicago'}};

var DAY=86400000,NOW=Date.now();
function iso(ms){return new Date(ms).toISOString();}
function homeDay(ms){return new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));}
function vals(k,over){
  var v={'k-title':k.title,'k-direction':'outbound','k-channel':'email','k-target':k.target||'',
         'k-city':'','k-hook':'','k-sources':'','k-subject':'','k-body':'','k-status':k.status,'k-sentdate':k.sentDate||''};
  for(var o in over)v[o]=over[o];
  return v;
}
function card(id,status,histDaysAgo,sentDate){
  return {id:id,title:'Fixture '+id,target:id+'@example.com',status:status,sentDate:sentDate||'',
          statusHistory:histDaysAgo.map(function(h){return {status:h[0],timestamp:iso(NOW-h[1]*DAY)};})};
}

var fails=0;
function check(name,ok,detail){
  console.log((ok?'PASS ':'FAIL ')+name+(ok?'':'  '+(detail||'')));
  if(!ok)fails++;
}
function run(name,fn){
  try{fn();}catch(e){check(name,false,'threw: '+e.message);}
}
if(missing.length)console.log('not in this page: '+missing.join(', '));

// S1: the form flips a draft to SENT.
run('S1',function(){
  var k=card('s1','draft',[['draft',40]]);
  el('k-sentdate').value='';
  autosaveApplyFields('comm',{},k,vals(k,{'k-status':'sent'}));
  var last=k.statusHistory[k.statusHistory.length-1];
  check('S1 a form flip to SENT appends a sent entry',last&&last.status==='sent'&&NOW-Date.parse(last.timestamp)<60000,JSON.stringify(last));
  check('S1 the flip stamps sentDate with the home day',k.sentDate===homeDay(Date.now()),'sentDate='+JSON.stringify(k.sentDate));
  check('S1 the SENT DATE field shows the stamp',els['k-sentdate'].value===k.sentDate&&k.sentDate!=='','field='+JSON.stringify(els['k-sentdate'].value));
});

// S2: the 2026-12-03 case, the flip and the next launch's sweep.
run('S2',function(){
  var k=card('s2','draft',[['draft',48]]);
  autosaveApplyFields('comm',{},k,vals(k,{'k-status':'sent'}));
  state.comms=[k];
  var moved=autoArchiveStaleComms();
  check('S2 a card sent today from an October draft is not swept',k.status==='sent'&&moved.length===0,'status='+k.status+' moved='+JSON.stringify(moved));
});

// S3: a real stale send still goes quiet.
run('S3',function(){
  var k=card('s3','sent',[['draft',30],['sent',10]],homeDay(NOW-10*DAY));
  state.comms=[k];
  var moved=autoArchiveStaleComms();
  var last=k.statusHistory[k.statusHistory.length-1];
  check('S3 a send ten days old goes quiet, flagged auto',k.status==='ghosted'&&last.auto===true&&moved[0]==='Fixture s3','status='+k.status);
});

// S4: SENT with nothing to measure.
run('S4',function(){
  var k=card('s4','sent',[['draft',30]]);
  state.comms=[k];
  var moved=autoArchiveStaleComms();
  check('S4 a SENT card with no send on it is not swept',k.status==='sent'&&moved.length===0,'status='+k.status);
  check('S4 commsSentUndated names it',typeof commsSentUndated==='function'&&JSON.stringify(commsSentUndated())==='["Fixture s4"]',
        typeof commsSentUndated==='function'?JSON.stringify(commsSentUndated()):'no commsSentUndated');
});

// S5: a draft is never moved to WENT QUIET by hand.
run('S5',function(){
  var k=card('s5','draft',[['draft',30]]);
  state.comms=[k];toasts=[];confirmAsked=0;
  archiveComm('s5');
  check('S5 archiveComm leaves a draft a draft',k.status==='draft'&&k.statusHistory.length===1,'status='+k.status);
  check('S5 archiveComm says why, with no confirm',confirmAsked===0&&toasts.length===1&&toasts[0][1]==='err',JSON.stringify(toasts));
});

// S6: revive names the send.
run('S6',function(){
  var k=card('s6','ghosted',[['sent',20],['ghosted',14]],homeDay(NOW-20*DAY));
  state.comms=[k];promptAnswer='nonsense';promptAsked=0;toasts=[];
  reviveComm('s6');
  check('S6 a revive date that is not YYYY-MM-DD changes nothing',promptAsked===1&&k.status==='ghosted'&&k.sentDate===homeDay(NOW-20*DAY),'asked='+promptAsked+' status='+k.status);
  promptAnswer=homeDay(NOW);
  reviveComm('s6');
  var last=k.statusHistory[k.statusHistory.length-1];
  check('S6 revive stamps the date named and a sent entry',k.status==='sent'&&k.sentDate===homeDay(NOW)&&last.status==='sent','status='+k.status+' sentDate='+k.sentDate);
  var moved=autoArchiveStaleComms();
  check('S6 a revived card is not swept at the next launch',k.status==='sent'&&moved.length===0,'status='+k.status);
});

// S7: the date picker reaches the autosave.
run('S7',function(){
  els={};
  // The comm form's fields as the page builds them: the status a select, the date an input.
  G.AUTOSAVE_SURFACES={comm:{fields:['k-title','k-status','k-sentdate']}};
  el('k-title','INPUT');el('k-status','SELECT');el('k-sentdate','INPUT');
  wireAutosave();
  check('S7 the SENT DATE picker carries a change listener',(els['k-sentdate'].on.change||[]).length===1,
        'change listeners: '+(els['k-sentdate'].on.change||[]).length);
  check('S7 the select still carries one change listener',(els['k-status'].on.change||[]).length===1,
        'change listeners: '+(els['k-status'].on.change||[]).length);
});

// S8: a card from before is stamped with its own send day.
run('S8',function(){
  els={};el('k-sentdate').value='';
  var k=card('s8','sent',[['draft',30],['sent',9]]);
  autosaveApplyFields('comm',{},k,vals(k,{'k-title':'Fixture s8, retitled'}));
  check('S8 an undated SENT card takes its last entry\'s day',k.sentDate===homeDay(NOW-9*DAY),'sentDate='+JSON.stringify(k.sentDate)+' want '+homeDay(NOW-9*DAY));
  check('S8 the edit adds no history entry',k.statusHistory.length===2,'entries='+k.statusHistory.length);
});

console.log(fails?('sent_date_check: '+fails+' failed'):'sent_date_check: all passed');
process.exit(fails?1:0);
