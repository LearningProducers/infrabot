// real_sends_check.js: ONLY A REAL SEND COUNTS (infrabot v0.23.8). A card
// counts as sent when its history has a sent row that was not taken back: only a
// draft or a plan straight after a sent row takes it back. A
// day typed ahead is a plan. A send taken back leaves the counts, and the day
// the page gave it goes too; a day the person typed stays.
//
// The rule stands in two places, sentRecord in the page and derive_sent in
// reconcile.py. Both are held to one list of cases, tests/send_cases.json;
// tests/real_sends_check.py reads the same list. The acts run in the whole page
// through tests/page_stub.js. Invented records only.
//
// Run from the repo root:   node tests/real_sends_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var fs=require('fs'),path=require('path'),stub=require('./page_stub.js');
var html=fs.readFileSync(process.argv[2]||path.join(__dirname,'..','infrabot.html'),'utf8');
var CASES=JSON.parse(fs.readFileSync(path.join(__dirname,'send_cases.json'),'utf8'));
var failures=0,checks=0;
function attempt(name,fn){
  var r;try{r=fn();}catch(e){r=String(e&&e.message||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,260)+']'));
}
function open(cards){
  var b=stub.book();b.councilHistory={};b.commsView='pipeline';if(cards)b.comms=cards;
  var m=new Map();m.set('earthinfra_state_v01',JSON.stringify(b));var p=stub.open(html,{storage:m,noDots:true});p.run('buildMap=renderMapPins');return p;
}
function card(c,i){return Object.assign(c.historyWhole?{historyWhole:true}:{},{id:'c'+i,title:c.what,direction:'outbound',channel:'email',target:'c'+i+'@example.com',city:'Denver',body:'x',status:c.status,sentDate:c.sentDate,createdAt:'2026-03-01T18:00:00.000Z',updatedAt:'2026-03-12T18:00:00.000Z',history:[],statusHistory:c.statusHistory});}

// --- C: the shared cases ------------------------------------------------------------
var bare=open([]);
CASES.forEach(function(c,i){
  attempt('C'+(i+1)+' '+c.what+': '+(c.day||'not a send'),function(){
    var got=bare.run('(function(c){var s=sentRecord(c);return s?(/^\\d{4}-\\d{2}-\\d{2}$/.test(s.when)?s.when:homeDate(new Date(s.when)))+" "+s.ym:null;})('+JSON.stringify(card(c,i))+')');
    return got===(c.day?c.day+' '+c.day.slice(0,7):null)||got;
  });
});
// The cases as cards a page can hold: one with an empty row is not opened at
// all, and a card with neither a day nor a history is given a row at the launch.
var HELD=CASES.filter(function(c){return (c.sentDate||c.statusHistory.length)&&c.statusHistory.every(function(r){return r&&typeof r==='object';});});
attempt('C0 the month\'s count, its list of months and its file read the same rule',function(){
  var real=HELD.filter(function(c){return c.day;}).length,p=open(HELD.map(card));
  var stats=JSON.parse(p.run('JSON.stringify(computeMonthStats(2026,3))'));if(stats.sent!==real)return 'counted '+stats.sent+' of '+real;
  p.run("var file='';Blob=function(parts){file=parts.join('');};URL={createObjectURL:function(){return '';},revokeObjectURL:function(){}};downloadMonthReport('2026-03');");
  if(p.run('file').indexOf('Sent:')<0&&!/sent/i.test(p.run('file')))return 'no file';
  p=open([Object.assign(card(CASES[2],0),{sentDate:'2027-08-02'})]);p.run("switchTab('comms');setCommsView('reports')");
  return !/August 2027/.test(p.el('comms-body').textContent)||'a planned day made a month of its own';
});
attempt('C00 a card counts the same after a launch as before it',function(){
  var p=open(HELD.map(card)),bad=[];
  HELD.forEach(function(c,i){var got=p.run('(function(s){return s?(/^\\d{4}-\\d{2}-\\d{2}$/.test(s.when)?s.when:homeDate(new Date(s.when))):"";})(sentRecord(state.comms['+i+']))');if(got!==(c.day||''))bad.push(c.what+': '+got);});
  return !bad.length||bad.join('; ');
});

// --- T: taken back ---------------------------------------------------------------------
function rec(p,id){return JSON.parse(p.run('JSON.stringify(state.comms.find(function(c){return c.id==="'+id+'";}))'));}
function type(p,id,v){var el=p.el(id);el.value=v;el.dispatchEvent({type:'input',bubbles:true});el.dispatchEvent({type:'change',bubbles:true});}
function sends(p){var d=new Date();return p.run('state.comms.filter(function(c){return sentRecord(c);}).length');}
attempt('T1 sent in the form and taken back in the form: out of the counts, and the day the page gave it is gone, from the field too',function(){
  var p=open(),n=sends(p);p.run("openCommModal('k1')");type(p,'k-status','sent');p.runTimers(600);
  var given=rec(p,'k1').sentDate,up=sends(p);type(p,'k-status','draft');p.runTimers(600);
  if(p.el('k-sentdate').value!=='')return 'the field shows '+p.el('k-sentdate').value;
  p.run('closeCommModal()');var r=rec(p,'k1');
  return /^\d{4}-/.test(given)&&up===n+1&&sends(p)===n&&r.sentDate===''&&r.status==='draft'||JSON.stringify([given,up-n,sends(p)-n,r.sentDate,r.status]);
});
attempt('T2 the same with a day the person typed: out of the counts, and the day stays',function(){
  var p=open(),n=sends(p);p.run("openCommModal('k1')");type(p,'k-sentdate','2026-12-02');type(p,'k-status','sent');p.runTimers(600);
  type(p,'k-status','draft');p.runTimers(600);p.run('closeCommModal()');var r=rec(p,'k1');return sends(p)===n&&r.sentDate==='2026-12-02'||JSON.stringify([sends(p)-n,r.sentDate]);
});
attempt('T3 a day the page gave and the person changed is the person\'s: it stays',function(){
  var p=open();p.run("openCommModal('k1')");type(p,'k-status','sent');p.runTimers(600);type(p,'k-sentdate','2026-12-03');p.runTimers(600);
  type(p,'k-status','scheduled');p.runTimers(600);p.run('closeCommModal()');return rec(p,'k1').sentDate==='2026-12-03'||rec(p,'k1').sentDate;
});
attempt('T4 taken back and sent again: one send, on the new day',function(){
  var p=open(),n=sends(p);p.run("openCommModal('k1')");['sent','draft','sent'].forEach(function(s){type(p,'k-status',s);p.runTimers(600);});p.run('closeCommModal()');
  return sends(p)===n+1&&/^\d{4}-/.test(rec(p,'k1').sentDate)||JSON.stringify([sends(p)-n,rec(p,'k1')]);
});

attempt('T5 sent, replied, back to draft for the next message: it still counts, and its day stays on the card',function(){
  var p=open(),n=sends(p);p.run("openCommModal('k1')");['sent','replied','draft'].forEach(function(s){type(p,'k-status',s);p.runTimers(600);});p.run('closeCommModal()');var r=rec(p,'k1');
  return sends(p)===n+1&&/^\d{4}-/.test(r.sentDate)&&r.status==='draft'||JSON.stringify([sends(p)-n,r.sentDate]);
});
attempt('T6 the next one sent and taken back at once: the first still counts, and only the day given for the next goes',function(){
  var p=open(),n=sends(p);p.run("openCommModal('k1')");['sent','replied','draft'].forEach(function(s){type(p,'k-status',s);p.runTimers(600);});type(p,'k-sentdate','');p.runTimers(600);
  ['sent','draft'].forEach(function(s){type(p,'k-status',s);p.runTimers(600);});p.run('closeCommModal()');var r=rec(p,'k1');return sends(p)===n+1&&r.sentDate===''||JSON.stringify([sends(p)-n,r.sentDate]);
});
attempt('T7 the launch gives an old card the day of the send that stood',function(){
  var h=['draft','sent','replied','draft','sent'].map(function(s,i){return {status:s,timestamp:'2026-1'+(i<3?'0':'1')+'-0'+(i+2)+'T18:00:00.000Z'};});
  var p=open([card({what:'Old',status:'sent',sentDate:'',statusHistory:h},0)]);return rec(p,'c0').sentDate==='2026-10-03'||rec(p,'c0').sentDate;
});

// --- W: a card made from now on says that its history is whole ---------------------------
function newest(p){return JSON.parse(p.run('JSON.stringify(state.comms[state.comms.length-1])'));}
function moved(p,id,day,to){p.run("openCommModal('"+id+"')");type(p,'k-sentdate',day);p.runTimers(600);type(p,'k-status',to);p.runTimers(600);p.run('closeCommModal()');}
function made(road){
  var p=open();
  if(road==='the form as it saves itself'){p.run('openCommModal()');type(p,'k-title','Made here');p.runTimers(600);p.run('closeCommModal()');}
  if(road==='the form at its close'){p.run('openCommModal()');p.el('k-title').value='Made here';p.run('commitCommRecord()');p.run("hideModal('modal-comm');editingCommId=null");}
  if(road==='a dossier')p.run("additiveImportComms({cards:[{title:'Made here',direction:'outbound',channel:'email',target:'made@example.com',city:'Denver',subject:'x',body:'y',status:'draft',sentDate:'',sources:[]}]})");
  return p;
}
['the form as it saves itself','the form at its close','a dossier'].forEach(function(road){
  attempt('W1 a card made by '+road+' carries the mark; never sent, its day passed, then closed or marked replied, it is no send',function(){
    var bad=[];[['dead','2026-11-02'],['replied','2027-08-02']].forEach(function(m){
      var p=made(road),r=newest(p),n=sends(p);if(r.title!=='Made here'||r.historyWhole!==true){bad.push('made: '+JSON.stringify([r.title,r.historyWhole]));return;}
      moved(p,r.id,m[1],m[0]);if(newest(p).status!==m[0]||sends(p)!==n)bad.push(m[0]+' '+newest(p).status+' '+(sends(p)-n));});
    return !bad.length||bad.join('; ');
  });
});
attempt('W2 a card from before gets no mark when it is edited, moved, swept or put away, and counts as it did',function(){
  var p=open(),n=sends(p);p.run("openCommModal('k1')");type(p,'k-hook','Edited');p.runTimers(600);p.run('closeCommModal()');moved(p,'k1','2026-11-02','dead');p.run("archiveComm('k2');autoArchiveStaleComms()");
  return p.run('state.comms.filter(function(c){return "historyWhole" in c;}).length')===0&&sends(p)===n+1||sends(p)-n;
});
attempt('W3 a new card logged late, in its first sitting, as quiet, closed or replied, with its day: it counts, and its history does not say draft',function(){
  var bad=[];['ghosted','dead','replied'].forEach(function(to){
    var p=open(),n=sends(p);p.run('openCommModal()');type(p,'k-title','Logged late');p.runTimers(600);type(p,'k-sentdate','2026-11-02');p.runTimers(600);type(p,'k-status',to);p.runTimers(600);p.run('closeCommModal()');
    var r=newest(p);if(sends(p)!==n+1||r.status!==to||r.statusHistory.map(function(x){return x.status;}).join()!==to)bad.push(to+' '+(sends(p)-n)+' '+JSON.stringify(r.statusHistory));});
  return !bad.length||bad.join('; ');
});
attempt('W4 a marked card that a program moved to sent with no row, then put away or closed here: it still counts',function(){
  var bad=[];['archive','sweep','form'].forEach(function(how){
    var p=open([Object.assign(card({what:'Flipped',status:'sent',sentDate:'2026-11-02',statusHistory:[{status:'draft',timestamp:'2026-11-01T18:00:00.000Z'}],historyWhole:true},0))]);
    if(how==='archive')p.run("archiveComm('c0')");if(how==='sweep')p.run('autoArchiveStaleComms()');if(how==='form')moved(p,'c0','2026-11-02','dead');
    if(sends(p)!==1||rec(p,'c0').status==='sent')bad.push(how+' '+sends(p)+' '+rec(p,'c0').status);});
  return !bad.length||bad.join('; ');
});
attempt('W5 the mark goes through a reload, the state export, IMPORT STATE and IMPORT JSON, and a card without one comes in without one',function(){
  var p=made('a dossier'),id=newest(p).id,marks=function(q){return q.run('state.comms.filter(function(c){return c.historyWhole===true;}).map(function(c){return c.id;}).join()');};
  var file=p.run('buildStateExport()'),whole=p.run('JSON.stringify(state)'),out=[];
  out.push(marks(stub.open(html,{storage:p.storage,noDots:true})));
  var q=open([]);q.pick('import-state-file',file);out.push(marks(q)+'/'+q.run('state.comms.length'));
  q=open([]);q.pick('import-file',whole);out.push(marks(q)+'/'+q.run('state.comms.length'));
  var n=p.run('state.comms.length');return out.join(' ')===[id,id+'/'+n,id+'/'+n].join(' ')||out.join(' ');
});

var SAYS='NO SEND DAY · MARK IT SENT TO COUNT IT';
function says(p){return p.toasts.filter(function(t){return t===SAYS;}).length;}
function asNew(status){return open([card({what:'New',status:status||'draft',sentDate:'',statusHistory:[{status:status||'draft',timestamp:'2026-12-01T18:00:00.000Z'}],historyWhole:true},0)]);}
attempt('W6 a new card marked replied from a draft or a plan, with a day typed that is not ahead: it counts on that day, and the form says nothing',function(){
  var bad=[];['draft','scheduled'].forEach(function(from){var p=asNew(from);moved(p,'c0','2026-12-02','replied');var d=p.run('(sentRecord(state.comms[0])||{}).when');if(d!=='2026-12-02'||says(p))bad.push(from+' '+d+' '+says(p));});return !bad.length||bad.join('; ');
});
attempt('W7 with no day, or a day ahead: it does not count, and the form says so in one line, once',function(){
  var bad=[];['','2027-08-02'].forEach(function(day){var p=asNew();moved(p,'c0',day,'replied');if(sends(p)!==0||says(p)!==1||rec(p,'c0').status!=='replied')bad.push(day+' '+sends(p)+' '+says(p)+' '+rec(p,'c0').status);});return !bad.length||bad.join('; ');
});
attempt('W8 the day typed after the reply is marked: a true day makes it count; a day ahead is said again',function(){
  var p=asNew();p.run("openCommModal('c0')");type(p,'k-status','replied');p.runTimers(600);var one=[sends(p),says(p)].join();type(p,'k-sentdate','2027-08-02');p.runTimers(600);var two=[sends(p),says(p)].join();type(p,'k-sentdate','2026-12-02');p.runTimers(600);p.run('closeCommModal()');
  var got=[one,two,[sends(p),says(p)].join()].join(' ');return got==='0,1 0,2 1,2'||got;
});
attempt('W9 a sent card marked replied, an old card, a new one marked sent on the line\'s word, and one that came in from outside: nothing is said of a send that counts',function(){
  var p=asNew('sent');p.run("state.comms[0].sentDate='2026-12-01'");moved(p,'c0','2026-12-01','replied');var bad=[];if(says(p)||sends(p)!==1)bad.push('sent');
  p=open();moved(p,'k1','','replied');if(says(p))bad.push('old');
  p=asNew();moved(p,'c0','','sent');moved(p,'c0',rec(p,'c0').sentDate,'replied');if(says(p)||sends(p)!==1)bad.push('sent first');
  p=asNew();p.run("state.comms[0].direction='inbound'");moved(p,'c0','','replied');if(says(p))bad.push('inbound');
  return !bad.length||bad.join();
});

function never(p){return p.toasts.filter(function(t){return t==='NEVER SENT · MARK IT SENT TO COUNT IT';}).length;}
attempt('W10 a new card with a day and no send, closed: it does not count, it is closed, and the form says so in one line, once',function(){
  var bad=[];['draft','scheduled'].forEach(function(from){['2026-12-02','2027-08-02'].forEach(function(day){var p=asNew(from);moved(p,'c0',day,'dead');var got=[sends(p),never(p),says(p),rec(p,'c0').status].join();if(got!=='0,1,0,dead')bad.push(from+' '+day+' '+got);});});
  var p=asNew();p.run("openCommModal('c0')");type(p,'k-status','dead');p.runTimers(600);var first=never(p);type(p,'k-sentdate','2026-12-02');p.runTimers(600);p.run('closeCommModal()');if(first!==0||never(p)!==1)bad.push('the day after: '+first+' '+never(p));
  return !bad.length||bad.join('; ');
});
attempt('W11 nothing is said when a card closes with no day, was sent, was answered, is from before, came in from outside, or is logged late in its first sitting',function(){
  var bad=[],p=asNew();moved(p,'c0','','dead');if(never(p))bad.push('no day');
  p=asNew('sent');moved(p,'c0','2026-12-01','dead');if(never(p)||sends(p)!==1)bad.push('sent');
  p=asNew();moved(p,'c0','2027-08-02','replied');moved(p,'c0','2027-08-02','dead');if(never(p))bad.push('answered');
  p=open();moved(p,'k1','2026-12-02','dead');if(never(p))bad.push('from before');
  p=asNew();p.run("state.comms[0].direction='inbound'");moved(p,'c0','2026-12-02','dead');if(never(p))bad.push('inbound');
  p=open();p.run('openCommModal()');type(p,'k-title','Logged late');p.runTimers(600);type(p,'k-sentdate','2026-11-02');type(p,'k-status','dead');p.runTimers(600);p.run('closeCommModal()');if(never(p))bad.push('logged late');
  return !bad.length||bad.join(', ');
});

// --- Q: went quiet --------------------------------------------------------------------------
attempt('Q1 the ARCHIVE button marks a sent card quiet, and not a planned one, whatever its day',function(){
  var p=open();p.run("state.comms.find(function(c){return c.id==='k3';}).sentDate='2026-12-01';archiveComm('k3');archiveComm('k2')");
  return rec(p,'k3').status==='scheduled'&&rec(p,'k2').status==='ghosted'||rec(p,'k3').status+' '+rec(p,'k2').status;
});
attempt('Q2 in the form, a planned card is not marked quiet: the pick goes back and a word says to mark it sent first',function(){
  var p=open();p.toasts.length=0;p.run("openCommModal('k3')");type(p,'k-status','ghosted');p.runTimers(600);p.run('closeCommModal()');
  return rec(p,'k3').status==='scheduled'&&/SENT FIRST/.test(p.toasts.join('|'))||rec(p,'k3').status+' '+p.toasts.join('|');
});
attempt('Q3 a planned card may still be closed in the form, and a sent one marked quiet',function(){
  var p=open();p.run("openCommModal('k3')");type(p,'k-status','dead');p.run("closeCommModal();openCommModal('k2')");type(p,'k-status','ghosted');p.run('closeCommModal()');
  return rec(p,'k3').status==='dead'&&rec(p,'k2').status==='ghosted'||rec(p,'k3').status+' '+rec(p,'k2').status;
});
attempt('Q4 an old outreach logged as quiet, with its day, is taken and counts',function(){
  var p=open(),n=sends(p);p.run('openCommModal()');type(p,'k-title','Logged late');p.runTimers(600);type(p,'k-sentdate','2026-11-02');type(p,'k-status','ghosted');p.runTimers(600);p.run('closeCommModal()');
  return sends(p)===n+1&&p.run("state.comms[state.comms.length-1].status")==='ghosted'||sends(p)-n;
});
attempt('Q5 the sweep still moves a sent card after its days, and never a planned one',function(){
  var old='2026-11-01T18:00:00.000Z',p=open([Object.assign(card({what:'Old send',status:'sent',sentDate:'2026-11-01',statusHistory:[{status:'draft',timestamp:old},{status:'sent',timestamp:old}]},0)),Object.assign(card({what:'Old plan',status:'scheduled',sentDate:'2026-11-01',statusHistory:[{status:'scheduled',timestamp:old}]},1))]);
  return p.run("state.comms.map(function(c){return c.status;}).join()")==='ghosted,scheduled'||p.run("state.comms.map(function(c){return c.status;}).join()");
});

console.log('');
console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
if(failures)process.exitCode=1;
