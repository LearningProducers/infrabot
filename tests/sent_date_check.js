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
//       stamps sentDate (the home day) and shows it in the SENT DATE field, on a
//       clock fixed late in the evening, when the UTC day is already the next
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
//   B1  the launch backfill (backfillSentDates, run by loadState after the
//       statusHistory step): an outbound SENT or WENT QUIET card with an empty
//       sentDate whose history runs draft then sent takes the home day of its
//       FIRST 'sent' entry
//   B2  a seeded card stays empty: a single-entry history, or a first entry
//       that is the 'sent' one; a card with no 'sent' entry stays empty
//   B3  a sentDate that holds a value is never overwritten
//   B4  a second load changes nothing
//   B5  an inbound card is untouched
//   B6  the stamp writes no history entry, leaves updatedAt alone, and the
//       went-quiet sweep moves the same cards with the stamp as without it
//   B7  the day is the HOME day: a send late in the evening in Chicago, already
//       the next day in UTC, takes the Chicago day; no homeTz reads Chicago;
//       another homeTz reads its own day
//   B8  a draft, replied or closed card with a 'sent' entry stays empty: the
//       backfill reads SENT and WENT QUIET only
//   S9  the send clock reads sentDate: a card with a date and no 'sent' entry
//       reads its day, and a date later than an old 'sent' entry holds the
//       sweep off
//   S6  also refuses a date that is not a real day (2026-02-31)
//
// Run from the repo root:   node tests/sent_date_check.js
// Optional first argument: a path to a different infrabot.html to measure
// (main's page reads red on S1, S2, S4, S5, S6, S7, S8, S9 and B1 to B8).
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
['homeTzNow','homeDate','localYearMonth','sendWalk','historyIsWhole','beforeMove','sentRecord','parseSourceLines','setCommStatus','commSendClockMs','commsSentUndated',
 'autosaveApplyFields','autoArchiveStaleComms','archiveComm','reviveComm','wireAutosave','backfillSentDates'].forEach(function(n){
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
G._isRestoringFields=false;G._dayTyped=false;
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
// A fixed evening: 22:30 at home in Chicago on 9 June, already 10 June in UTC. While fn
// runs the page's clock stands there, so a stamp that takes the UTC day fails at any hour.
var EVENING=Date.parse('2026-06-10T03:30:00.000Z');
function inTheEvening(fn){
  var Real=Date;
  G.Date=class extends Real{constructor(){if(arguments.length)super(...arguments);else super(EVENING);}static now(){return EVENING;}};
  try{fn();}finally{G.Date=Real;}
}

// S1: the form flips a draft to SENT.
run('S1',function(){
  var k=card('s1','draft',[['draft',40]]);
  el('k-sentdate').value='';
  inTheEvening(function(){autosaveApplyFields('comm',{},k,vals(k,{'k-status':'sent'}));});
  var last=k.statusHistory[k.statusHistory.length-1];
  check('S1 a form flip to SENT appends a sent entry',last&&last.status==='sent'&&Date.parse(last.timestamp)===EVENING,JSON.stringify(last));
  check('S1 the flip stamps sentDate with the home day, late in the evening too',k.sentDate==='2026-06-09'&&homeDay(EVENING)==='2026-06-09','sentDate='+JSON.stringify(k.sentDate));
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
  promptAnswer='2026-02-31';
  reviveComm('s6');
  check('S6 a revive date that is not a real day changes nothing',promptAsked===2&&k.status==='ghosted'&&k.sentDate===homeDay(NOW-20*DAY),'status='+k.status+' sentDate='+k.sentDate);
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

// B1 to B6: the launch backfill of the cards sent before v0.23.2.
function bf(id,status,hist,over){
  var k=card(id,status,hist);k.direction='outbound';k.updatedAt=iso(NOW-50*DAY);
  for(var o in over)k[o]=over[o];
  return k;
}
function clone(x){return JSON.parse(JSON.stringify(x));}
run('B1',function(){
  var a=bf('b1a','sent',[['draft',40],['sent',12]]);
  var b=bf('b1b','ghosted',[['draft',40],['sent',20],['ghosted',14,]]);
  var c=bf('b1c','sent',[['draft',40],['sent',20],['ghosted',14],['sent',3]]);
  var n=backfillSentDates([a,b,c],'America/Chicago');
  check('B1 a draft-then-sent SENT card takes its send day',a.sentDate===homeDay(NOW-12*DAY),'sentDate='+JSON.stringify(a.sentDate));
  check('B1 a WENT QUIET card takes its send day',b.sentDate===homeDay(NOW-20*DAY),'sentDate='+JSON.stringify(b.sentDate));
  check('B1 a revived card takes its FIRST send day',c.sentDate===homeDay(NOW-20*DAY),'sentDate='+JSON.stringify(c.sentDate));
  check('B1 the count is three',n===3,'n='+n);
});
run('B2',function(){
  var a=bf('b2a','sent',[['sent',30]]);
  var b=bf('b2b','ghosted',[['sent',30],['ghosted',20]]);
  var c=bf('b2c','sent',[['draft',30]]);
  var n=backfillSentDates([a,b,c],'America/Chicago');
  check('B2 a single-entry seed stays empty',a.sentDate==='','sentDate='+JSON.stringify(a.sentDate));
  check('B2 a first entry that is the sent one stays empty',b.sentDate==='','sentDate='+JSON.stringify(b.sentDate));
  check('B2 a card with no sent entry stays empty',c.sentDate==='','sentDate='+JSON.stringify(c.sentDate));
  check('B2 the count is zero',n===0,'n='+n);
});
run('B3',function(){
  var a=bf('b3','sent',[['draft',40],['sent',12]],{sentDate:'2026-01-02'});
  backfillSentDates([a],'America/Chicago');
  check('B3 a filled sentDate is untouched',a.sentDate==='2026-01-02','sentDate='+JSON.stringify(a.sentDate));
});
run('B4',function(){
  var list=[bf('b4a','sent',[['draft',40],['sent',12]]),bf('b4b','ghosted',[['sent',30],['ghosted',20]])];
  backfillSentDates(list,'America/Chicago');
  var once=JSON.stringify(list);
  var n=backfillSentDates(list,'America/Chicago');
  check('B4 a second load changes nothing',JSON.stringify(list)===once&&n===0,'n='+n);
});
run('B5',function(){
  var a=bf('b5','sent',[['draft',40],['sent',12]],{direction:'inbound'});
  var before=JSON.stringify(a);
  backfillSentDates([a],'America/Chicago');
  check('B5 an inbound card is untouched',JSON.stringify(a)===before,'sentDate='+JSON.stringify(a.sentDate));
});
run('B6',function(){
  var list=[bf('b6a','sent',[['draft',40],['sent',12]]),bf('b6b','sent',[['draft',40],['sent',3]]),
            bf('b6c','sent',[['draft',40],['sent',20],['ghosted',14],['sent',2]]),bf('b6d','sent',[['sent',30]]),
            bf('b6e','ghosted',[['draft',40],['sent',20],['ghosted',14]])];
  var plain=clone(list);
  backfillSentDates(list,'America/Chicago');
  var lens=list.every(function(k,i){return k.statusHistory.length===plain[i].statusHistory.length&&k.updatedAt===plain[i].updatedAt;});
  check('B6 the stamp writes no history entry and leaves updatedAt alone',lens);
  state.comms=plain;var movedPlain=autoArchiveStaleComms();
  state.comms=list;var movedStamped=autoArchiveStaleComms();
  check('B6 the sweep moves the same cards with the stamp',JSON.stringify(movedPlain)===JSON.stringify(movedStamped),
        'without='+JSON.stringify(movedPlain)+' with='+JSON.stringify(movedStamped));
  var ls=extractFn(html,'loadState')||'';
  var at=ls.indexOf('backfillSentDates('),seed=ls.indexOf('v3.2 repair:');
  check('B6 loadState runs the backfill after the statusHistory step',at>0&&seed>0&&at>seed,'at='+at+' seed='+seed);
});
run('B7',function(){
  // 2026-07-22T02:34:11Z is 2026-07-21 21:34 in Chicago and 2026-07-22 11:34 in Tokyo.
  function late(id){return bf(id,'ghosted',[['draft',40]],{statusHistory:[{status:'draft',timestamp:'2026-07-20T15:00:00Z'},
    {status:'sent',timestamp:'2026-07-22T02:34:11.214Z'},{status:'ghosted',timestamp:'2026-07-28T15:00:00Z'}]});}
  var a=late('b7a'),b=late('b7b'),c=late('b7c');
  backfillSentDates([a],'America/Chicago');backfillSentDates([b]);backfillSentDates([c],'Asia/Tokyo');
  check('B7 a late-evening Chicago send takes the Chicago day',a.sentDate==='2026-07-21','sentDate='+JSON.stringify(a.sentDate));
  check('B7 no homeTz reads the Chicago day',b.sentDate==='2026-07-21','sentDate='+JSON.stringify(b.sentDate));
  check('B7 another homeTz reads its own day',c.sentDate==='2026-07-22','sentDate='+JSON.stringify(c.sentDate));
});
run('B8',function(){
  var list=['draft','replied','dead'].map(function(st){return bf('b8'+st,st,[['draft',40],['sent',12]]);});
  var n=backfillSentDates(list,'America/Chicago');
  check('B8 a draft, replied or closed card stays empty',n===0&&list.every(function(k){return k.sentDate==='';}),
        JSON.stringify(list.map(function(k){return k.sentDate;})));
});
run('S9',function(){
  var d=homeDay(NOW-2*DAY).split('-');
  var a=card('s9a','sent',[['draft',40]],homeDay(NOW-2*DAY));
  check('S9 the clock reads a sentDate with no sent entry',commSendClockMs(a)===new Date(+d[0],+d[1]-1,+d[2]).getTime(),'clock='+commSendClockMs(a));
  var b=card('s9b','sent',[['draft',40],['sent',30]],homeDay(NOW-2*DAY));
  state.comms=[b];
  var moved=autoArchiveStaleComms();
  check('S9 a sentDate later than an old sent entry holds the sweep off',b.status==='sent'&&moved.length===0,'status='+b.status);
});

console.log(fails?('sent_date_check: '+fails+' failed'):'sent_date_check: all passed');
process.exit(fails?1:0);
