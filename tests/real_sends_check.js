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

// The book here lives in Chicago, and the page counts days from midnight on the computer's own clock:
// for a person at their own computer the two are one zone, so the check takes Chicago's too.
process.env.TZ='America/Chicago';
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

// --- P: a planned day is not the send day (v0.23.16) ---------------------------------------
// Marked SENT from a draft or a plan, a card takes today when its day is still ahead, or is the day of an earlier
// send that stood. A day typed in this sitting stays, whatever it is; so does every other day.
function day(p,n){return p.run('homeDate(new Date(Date.now()+'+n+'*86400000))');}
function past(status,n,auto){return Object.assign({status:status,timestamp:new Date(Date.now()-n*86400000).toISOString()},auto?{auto:true}:{});}
function plan(p,status,dayOn,rows){return p.run("(function(){var k=state.comms.find(function(c){return c.id==='k1';});k.status='"+status+"';k.sentDate='"+dayOn+"';k.statusHistory="+JSON.stringify(rows)+";saveState();renderComms();})()");}
function mark(p,to,wait){p.run("openCommModal('k1')");type(p,'k-status',to);if(wait)p.runTimers(600);}
function since(p){p.run("switchTab('comms');setCommsView('pipeline')");var m=/(-?\d+)D SINCE SENT/.exec(p.el('comms-body').textContent.split('Card k1')[1]||'');return m?m[1]:'none';}
var ROUND=[past('draft',40),past('sent',30),past('replied',20),past('draft',10)];
[['scheduled',true],['scheduled',false],['draft',true]].forEach(function(how){
  attempt('P1 '+(how[0]==='draft'?'a draft with a day':'a card scheduled for')+' eight days ahead, marked SENT today'+(how[1]?'':' and closed at once')+': today, in the form and on the card, and no day below zero',function(){
    var p=open();plan(p,how[0],day(p,8),[past('draft',3)].concat(how[0]==='draft'?[]:[past('scheduled',2)]));mark(p,'sent',how[1]);var shown=p.el('k-sentdate').value;p.run('closeCommModal()');
    var r=rec(p,'k1');return r.sentDate===day(p,0)&&(!how[1]||shown===day(p,0))&&r.status==='sent'&&since(p)==='0'||JSON.stringify([r.sentDate,shown,since(p)]);
  });
});
attempt('P2 sent 30 days ago, answered, put back to draft and SENT again today: today',function(){
  var p=open();plan(p,'draft',day(p,-30),ROUND);mark(p,'sent',true);var shown=p.el('k-sentdate').value;p.run('closeCommModal()');var r=rec(p,'k1');return r.sentDate===day(p,0)&&shown===r.sentDate&&since(p)==='0'||JSON.stringify([r.sentDate,shown,since(p)]);
});
['ghosted','dead'].forEach(function(end){attempt('P2 the same when that send '+(end==='ghosted'?'went quiet':'was closed'),function(){
  var p=open();plan(p,'scheduled',day(p,-30),[past('draft',40),past('sent',30),past(end,20),past('scheduled',10)]);mark(p,'sent',true);p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,0)||rec(p,'k1').sentDate;
});});
attempt('P2 a third round: the day of the second send, not only of the first, is an earlier send\'s',function(){
  var p=open();plan(p,'draft',day(p,-9),[past('draft',40),past('sent',30),past('replied',20),past('draft',12),past('sent',9),past('replied',5),past('draft',2)]);mark(p,'sent',true);p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,0)||rec(p,'k1').sentDate;
});
attempt('P3 planned two days ago and marked SENT late: the planned day stays',function(){
  var p=open();plan(p,'scheduled',day(p,-2),[past('draft',9),past('scheduled',8)]);mark(p,'sent',true);p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,-2)&&since(p)==='2'||rec(p,'k1').sentDate;
});
attempt('P3 the same for the next message of a card that was answered: a plan later than that send stays',function(){
  var p=open();plan(p,'scheduled',day(p,-2),ROUND.concat([past('scheduled',8)]));mark(p,'sent',true);p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,-2)||rec(p,'k1').sentDate;
});
attempt('P3 a send taken back is no earlier send: the planned day of before it stays',function(){
  var p=open();plan(p,'scheduled',day(p,-6),[past('draft',9),past('sent',5),past('scheduled',4)]);mark(p,'sent',true);p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,-6)||rec(p,'k1').sentDate;
});
[5,-5].forEach(function(n){['before','after'].forEach(function(when){attempt('P4 a day typed in this sitting '+when+' SENT is chosen, '+(n>0?'ahead':'past')+': it stays',function(){
  var p=open();plan(p,'draft',n>0?day(p,8):day(p,-30),n>0?[past('draft',3)]:ROUND);p.run("openCommModal('k1')");
  if(when==='before')type(p,'k-sentdate',day(p,n-28));if(when==='before'){p.runTimers(600);type(p,'k-sentdate',day(p,n));p.runTimers(600);}
  type(p,'k-status','sent');p.runTimers(600);if(when==='after'){type(p,'k-sentdate',day(p,n));p.runTimers(600);}
  var shown=p.el('k-sentdate').value;p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,n)&&shown===day(p,n)||rec(p,'k1').sentDate+' '+shown;
});});});
attempt('P4 the planned day itself, typed again after SENT put today there: it stays',function(){
  var p=open();plan(p,'scheduled',day(p,8),[past('scheduled',3)]);mark(p,'sent',true);type(p,'k-sentdate',day(p,8));p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,8)||rec(p,'k1').sentDate;
});
attempt('P5 a day typed in an earlier sitting stays: for a draft not ahead, and for a sent card any day',function(){
  var p=open();plan(p,'draft','',[past('draft',9)]);p.run("openCommModal('k1')");type(p,'k-sentdate',day(p,-3));p.run('closeCommModal()');mark(p,'sent',true);p.run('closeCommModal()');var one=rec(p,'k1').sentDate;
  p.run("openCommModal('k1')");type(p,'k-sentdate',day(p,4));p.run('closeCommModal()');p.run("openCommModal('k1')");type(p,'k-hook','Another sitting');p.run('closeCommModal()');return one===day(p,-3)&&rec(p,'k1').sentDate===day(p,4)||one+' '+rec(p,'k1').sentDate;
});
[9,-30].forEach(function(n){attempt('P6 the other version chosen in a merge question keeps its own day, '+(n>0?'ahead':'an earlier send\'s'),function(){
  var p=open();plan(p,'draft',day(p,1),ROUND);p.run("askField('comms',state.comms.find(function(c){return c.id==='k1';}),'status',{state:'draft',date:'"+day(p,1)+"'},{state:'sent',date:'"+day(p,n)+"'})");
  p.el('merge-asks').querySelector('[data-act="ask-other"]').click();var r=rec(p,'k1');return r.status==='sent'&&r.sentDate===day(p,n)||r.status+' '+r.sentDate;
});});
['draft','scheduled'].forEach(function(to){attempt('P7 SENT pressed by mistake and taken back to '+to+' in the same sitting: the planned day is back, in the form too, and again after a second try',function(){
  var p=open(),n=sends(p);plan(p,'scheduled',day(p,8),[past('draft',3),past('scheduled',2)]);mark(p,'sent',true);var at=p.el('k-sentdate').value;type(p,'k-status',to);p.runTimers(600);var back=p.el('k-sentdate').value;
  type(p,'k-status','sent');p.runTimers(600);var twice=p.el('k-sentdate').value;type(p,'k-status',to);p.run('closeCommModal()');var r=rec(p,'k1');
  return at===day(p,0)&&back===day(p,8)&&twice===day(p,0)&&r.sentDate===day(p,8)&&r.status===to&&sends(p)===n||JSON.stringify([at,back,twice,r.sentDate,r.status,sends(p)-n]);
});});
attempt('P7 the same for a second message: the first send\'s day is back, and the card counts on it as before',function(){
  var p=open();plan(p,'draft',day(p,-30),ROUND);var was=p.run('JSON.stringify(sentRecord(state.comms.find(function(c){return c.id==="k1";})))');mark(p,'sent',true);type(p,'k-status','draft');p.run('closeCommModal()');
  return rec(p,'k1').sentDate===day(p,-30)&&p.run('JSON.stringify(sentRecord(state.comms.find(function(c){return c.id==="k1";})))')===was||rec(p,'k1').sentDate;
});
attempt('P7 a day typed after SENT put today there, and SENT then taken back: the typed day stays',function(){
  var p=open();plan(p,'scheduled',day(p,8),[past('scheduled',2)]);mark(p,'sent',true);type(p,'k-sentdate',day(p,3));p.runTimers(600);type(p,'k-status','draft');p.run('closeCommModal()');return rec(p,'k1').sentDate===day(p,3)||rec(p,'k1').sentDate;
});
attempt('P8 a new card given a day ahead and marked SENT in one sitting keeps it; a card already SENT is left alone when its form closes',function(){
  var p=open();p.run('openCommModal()');type(p,'k-title','New one');type(p,'k-sentdate',day(p,8));p.runTimers(600);type(p,'k-status','sent');p.run('closeCommModal()');var one=JSON.parse(p.run('JSON.stringify(state.comms[state.comms.length-1])')).sentDate;
  plan(p,'sent',day(p,8),[past('draft',3),past('sent',2)]);p.run("openCommModal('k1')");type(p,'k-hook','Typed');p.run('closeCommModal()');return one===day(p,8)&&rec(p,'k1').sentDate===day(p,8)||one+' '+rec(p,'k1').sentDate;
});

// --- S: a card sent a second time (v0.23.19) --------------------------------------------------
// It counts in the month of its first send, and the card shows the days since the latest. Five roads, on days that lie in two months.
function months(p){return p.run("[-70,0].map(function(n){var d=homeDate(new Date(Date.now()+n*86400000)).split('-');return computeMonthStats(+d[0],+d[1]).sent;}).join()");}
function k1(p,code){return p.run("(function(k){return "+code+";})(state.comms.find(function(c){return c.id==='k1';}))");}
var TWICE=[past('draft',80),past('sent',70),past('replied',60)],QUIET=[past('draft',80),past('sent',70),past('ghosted',60,true)];
var ROADS=[
  ['back to draft, then SENT','draft',-70,TWICE.concat([past('draft',10)]),function(p){mark(p,'sent',true);},0],
  ['a next message planned for two days ago, then SENT','scheduled',-2,TWICE.concat([past('scheduled',8)]),function(p){mark(p,'sent',true);},-2],
  ['SENT straight from REPLIED','replied',-70,TWICE,function(p){mark(p,'sent',true);},0],
  ['quiet, then REVIVE with today','ghosted',-70,QUIET,function(p){p.run("prompt=function(m,d){return d;};reviveComm('k1')");},0],
  ['back to draft, a day typed, then SENT','draft',-70,TWICE.concat([past('draft',10)]),function(p){p.run("openCommModal('k1')");type(p,'k-sentdate',day(p,-3));type(p,'k-status','sent');p.runTimers(600);},-3]];
ROADS.forEach(function(w){attempt('S1 '+w[0]+': counted in the first month alone, with the days since the latest send, and SENT on that day in the heading and the search',function(){
  var p=open([stub.book().comms.filter(function(c){return c.id==='k1';})[0]]);plan(p,w[1],day(p,w[2]),w[3]);w[4](p);p.run('closeCommModal()');var on=day(p,w[5]);
  var got=[months(p),since(p),rec(p,'k1').sentDate,k1(p,'dayHeading(k)'),k1(p,'commSearchStatus(k)')].join(' ');return got===['1,0',-w[5],on,'Sent','SENT '+on].join(' ')||got;
});});
attempt('S2 the second send taken back: the first one\'s day is back on the card, from REPLIED too, and it counts as before',function(){
  var bad=[];[ROADS[0],ROADS[2]].forEach(function(w){var p=open([stub.book().comms.filter(function(c){return c.id==='k1';})[0]]);plan(p,w[1],day(p,-70),w[3]);mark(p,'sent',true);type(p,'k-status','draft');p.run('closeCommModal()');
    if(rec(p,'k1').sentDate!==day(p,-70)||months(p)!=='1,0')bad.push(w[0]+' '+rec(p,'k1').sentDate+' '+months(p));});return !bad.length||bad.join('; ');
});
attempt('S3 REVIVE keeps a day the person typed, an earlier send\'s too',function(){
  var p=open();plan(p,'ghosted',day(p,-70),QUIET);p.run("prompt=function(){return homeDate(new Date(Date.now()-75*86400000));};reviveComm('k1')");return rec(p,'k1').sentDate===day(p,-75)||rec(p,'k1').sentDate;
});
attempt('S5 a day still ahead on a card that is not a draft or a plan: SENT takes today there too',function(){
  var bad=[];[['replied',TWICE],['ghosted',QUIET]].forEach(function(w){var p=open([stub.book().comms.filter(function(c){return c.id==='k1';})[0]]);plan(p,w[0],day(p,5),w[1]);mark(p,'sent',true);p.run('closeCommModal()');
    if(rec(p,'k1').sentDate!==day(p,0)||since(p)!=='0')bad.push(w[0]+' '+rec(p,'k1').sentDate+' '+since(p));});return !bad.length||bad.join('; ');
});
attempt('S6 REPLIED pressed by mistake and put back to SENT: the page asks once, CANCEL keeps the day and OK takes today; a draft and a send of today are not asked about',function(){
  var bad=[];[[false,-3,'sent',-3,1],[true,-3,'sent',0,1],[false,0,'sent',0,0],[false,-3,'draft',0,0]].forEach(function(w){var p=open([stub.book().comms.filter(function(c){return c.id==='k1';})[0]]);p.answer=w[0];plan(p,'sent',day(p,w[1]),[past('draft',4),past('sent',-w[1])]);
    mark(p,'replied',true);if(w[2]==='draft'){type(p,'k-status','draft');p.runTimers(600);}type(p,'k-status','sent');p.runTimers(600);p.run('closeCommModal()');
    var got=[rec(p,'k1').sentDate,since(p),p.confirms.length].join(' '),want=[day(p,w[3]),-w[3],w[4]].join(' ');if(got!==want)bad.push(w.join(',')+': '+got+', not '+want);});return !bad.length||bad.join('; ');
});
attempt('S4 the first month\'s file lists it once, with the first send\'s day in both lines',function(){
  var p=open([stub.book().comms.filter(function(c){return c.id==='k1';})[0]]);plan(p,'draft',day(p,-70),TWICE.concat([past('draft',10)]));mark(p,'sent',true);p.run('closeCommModal()');
  p.run("var file='';Blob=function(parts){file=parts.join('');};URL={createObjectURL:function(){return '';},revokeObjectURL:function(){}};downloadMonthReport('"+day(p,-70).slice(0,7)+"');");
  var f=p.run('file'),on=day(p,-70),got=(f.match(/Sent (on \(logged\)|date): .*/g)||[]).join(' | ');return got==='Sent on (logged): '+on+' | Sent date: '+on||got;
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
