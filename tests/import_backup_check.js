// import_backup_check.js: IMPORT JSON CHECKS THE FILE FIRST (infrabot
// v0.23.4). A file is read whole before the question is asked. Whatever this
// app exports and can open, it imports; a file that is not a backup, or that
// holds a row the page cannot open, is refused and nothing changes.
//
// Runs the whole page through tests/page_stub.js on an invented book, picks a
// file the way a person does, and reads the page, the browser's storage and
// the state-file writes back. No browser, no real request, no real record.
//
// What it pins: each refused shape over a full book, with the page, the
// storage and the state file as they were and no question asked; one row this
// app cannot open in each list, the message naming the list and the row; rows
// an agent wrote with no ID, or a number for one, through the page's own
// export and back, every button on its own record and every link followed;
// a refused file followed by a reload that opens; a state export, refused
// with the button it belongs to; today's export, a backup in
// the shape of v0.4.7 and an empty book that all import and open again after
// a reload; the counts in the question; the stored key and the blocked hosts
// kept; NO leaves the book alone; and that every record the check accepts,
// with any one field empty or missing, opens after a reload.
//
// Run from the repo root:   node tests/import_backup_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var stub=require('./page_stub.js');
var html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var KEY='earthinfra_state_v01';
var failures=0,checks=0;
function check(name,ok,detail){
  checks++;
  console.log((ok?'PASS  ':'FAIL  ')+name+(ok||detail===undefined?'':'  ['+String(detail).slice(0,240)+']'));
  if(!ok)failures++;
}
function attempt(name,fn){
  var r;try{r=fn();}catch(e){r=String(e&&e.message||e);}
  check(name,r===true,r);
}
function copy(o){return JSON.parse(JSON.stringify(o));}
function openBook(b,storage,fetch){
  storage=storage||new Map();if(b)storage.set(KEY,JSON.stringify(b));
  return stub.open(html,{storage:storage,fetch:fetch,noDots:true});
}
var tour=stub.tour,snap=stub.snap;
function full(){var b=stub.book();b.groqKey='sample-key';return b;}

// --- R: what is refused, over a full book -----------------------------------
var writes=[];
var server=function(path,o){if(o&&o.method==='POST')writes.push(path);return new Promise(function(){});};
var home=openBook(full(),null,server);home.runTimers();home.run('renderAll()');
var before=snap(home);
function refused(text,want){
  home.toasts.length=0;home.confirms.length=0;writes.length=0;
  home.run('_stateEndpointAlive=true');
  home.pick('import-file',text);
  var said=home.toasts.join(' | ');
  if(home.confirms.length)return 'the question was asked: '+said;
  if(!want.test(said))return 'said: '+said;
  if(snap(home)!==before)return 'the book changed: '+said;
  home.runTimers();
  if(writes.length)return 'wrote to '+writes.join(',');
  return true;
}
var NOT=/^NOT IMPORTED · THIS FILE IS NOT AN INFRABOT BACKUP$/;
[['an empty object','{}',NOT],['an empty list','[]',NOT],['a number','5',NOT],['a quoted word','"word"',NOT],['null','null',NOT],['a bare word','word',/^INVALID JSON$/],
 ['an unrelated file','{"name":"sample","version":"1.0.0","files":["a","b"]}',NOT],['a file with cards and no people','{"comms":[]}',NOT],
 ['a file whose cards are not a list','{"comms":{},"network":[]}',NOT]
].forEach(function(c){attempt('R1 '+c[0]+' is refused and nothing changes',function(){return refused(c[1],c[2]);});});

var LISTS=['comms','network','events','artifacts','calls','insights','worldClocks','blockedHosts','posts'];
LISTS.forEach(function(list){
  attempt('R2 '+list+': an empty row is refused by list and row number',function(){
    var b=full(),n=b[list].length;b[list].push(null);
    return refused(JSON.stringify(b),new RegExp('^NOT IMPORTED · '+list.toUpperCase()+' ROW '+(n+1)+' IS NOT A RECORD THIS APP CAN OPEN$'));
  });
  if(['comms','calls','worldClocks'].indexOf(list)>=0)attempt('R3 '+list+': a row that is a word or a number is refused',function(){
    var want=new RegExp(list.toUpperCase()+' ROW 1 IS NOT');
    return ['word',true,7].map(function(v){var b=full();b[list][0]=v;return refused(JSON.stringify(b),want);}).filter(function(r){return r!==true;})[0]||true;
  });
  if(list!=='comms'&&list!=='network'&&list!=='posts')attempt('R4 '+list+': present and not a list is refused by name',function(){
    return [null,{},'x'].map(function(v){var b=full();b[list]=v;return refused(JSON.stringify(b),new RegExp('^NOT IMPORTED · '+list.toUpperCase()+' IS NOT A LIST$'));}).filter(function(r){return r!==true;})[0]||true;
  });
});
[['comms','status',{}],['comms','statusHistory',[null]],['worldClocks','label',undefined],['worldClocks','label',null]].forEach(function(c){
  attempt('R6 '+c[0]+': '+c[1]+' '+JSON.stringify(c[2])+' is refused by row',function(){
    var b=full(),at=b[c[0]].length-1;b[c[0]][at][c[1]]=c[2];
    return refused(JSON.stringify(b),new RegExp('^NOT IMPORTED · '+c[0].toUpperCase()+' ROW '+(at+1)+' IS NOT A RECORD THIS APP CAN OPEN$'));
  });
});
[['profile',null],['profile',{homeCity:{}}],['crew','word'],['groqKey',true]].forEach(function(c){
  attempt('R7 '+c[0]+' '+JSON.stringify(c[1])+' is refused by name',function(){
    var b=full();b[c[0]]=c[1];return refused(JSON.stringify(b),new RegExp('^NOT IMPORTED · '+c[0].toUpperCase()+' CANNOT BE READ$'));
  });
});
// Each field the page needs in one form, put in every other: refused, by name.
var W='word',O={},T=true;
[['profile',null],['profile.homeCity',O,T],['worldClocks',null,W,O,T],['worldClocks.0',null,W,O,T],['worldClocks.0.label',null,O,T],
 ['network',null,W,O,T],['network.0',null],['network.0.email',O,T],['comms',null,W,O,T],['comms.0',null,W,T],['comms.0.channel',O,T],['comms.0.target',O,T],
 ['comms.0.city',O,T],['comms.0.status',O,T],['comms.0.updatedAt',O,T],['comms.0.statusHistory.0',null],['events.0',null],['artifacts.0',null],
 ['calls.0',null,W,T],['calls.0.updatedAt',O,T],['groqKey',O,T],['crew',W,T]
].forEach(function(c){
  attempt('R9 '+c[0]+' in a form the page cannot read is refused',function(){
    var keys=c[0].split('.'),part=keys[0].toUpperCase();
    var want=keys[0]==='comms'||keys[0]==='network'?new RegExp('^NOT IMPORTED · (THIS FILE IS NOT AN INFRABOT BACKUP|'+part+' ROW 1 IS NOT A RECORD THIS APP CAN OPEN)$'):new RegExp('^NOT IMPORTED · '+part+' ');
    return c.slice(1).map(function(v){
      var b=full(),at=b;keys.slice(0,-1).forEach(function(k){at=at[k];});at[keys[keys.length-1]]=v;
      var r=refused(JSON.stringify(b),want);return r===true?r:JSON.stringify(v)+': '+r;
    }).filter(function(r){return r!==true;})[0]||true;
  });
});
attempt('R8 after a refused file, a reload opens the same book',function(){
  var b=full();b.comms.push(null);var said=refused(JSON.stringify(b),/COMMS ROW 6/);
  var again=openBook(null,home.storage);tour(again);
  return said!==true?said:again.run('state.comms.length')===5||'cards '+again.run('state.comms.length');
});

// --- I: what imports ---------------------------------------------------------
function imports(b,over){
  var p=openBook(over||full());p.toasts.length=0;p.confirms.length=0;
  p.pick('import-file',JSON.stringify(b));
  if(p.toasts.join('|')!=='IMPORTED')throw new Error('said: '+p.toasts.join('|'));
  tour(p);
  var again=openBook(null,p.storage);tour(again);
  return {p:p,again:again};
}
attempt('I1 today\'s own export imports and opens again after a reload',function(){
  var src=openBook(full()),file;
  src.run("var file='';Blob=function(parts){file=parts.join('');};URL={createObjectURL:function(){return '';},revokeObjectURL:function(){}};exportAll();");
  file=JSON.parse(src.run('file'));
  if(file.groqKey!==undefined)return 'the export carries the key';
  var small=stub.book();small.comms=[];small.network=[];small.groqKey='sample-key';
  var r=imports(file,small),n=JSON.parse(r.again.run('JSON.stringify([state.comms.length,state.network.length,state.calls.length,state.events.length,state.insights.length])'));
  return n.join()==='5,2,3,4,2'||n.join();
});
// The shape v0.4.7 wrote: no rooms, artifacts, calls or blocked hosts; no tier
// on a person, no hook or sources on a card; and a card from before histories.
function older(){
  return {appVersion:'infrabot-v0.4.7',profile:{name:'Sam Fixture',company:'',website:'',offering:'',needing:'',homeCity:'Chicago',homeTz:'America/Chicago'},
    worldClocks:[{id:'w1',label:'London',tz:'Europe/London'}],network:[{id:'p1',name:'Fixture Sample',company:'Sample Co',website:'',channel:'',city:'Denver',tz:'America/Denver',notes:'',addedAt:'2026-01-02T00:00:00.000Z',lastTouchAt:null,touches:[]}],posts:[],
    comms:[{id:'k1',title:'An old card',direction:'outbound',channel:'email',target:'old@example.com',city:'Denver',trail:'Found at https://example.com/old',subject:'',body:'Hello',status:'sent',sentDate:'2026-01-03',createdAt:'2026-01-02T00:00:00.000Z'},
      {id:'k2',title:'An older card',status:'draft',createdAt:'2026-01-02T00:00:00.000Z'}],
    insights:[],customCities:{},models:{a:'llama-3.3-70b-versatile',b:'qwen/qwen3-32b',c:'sample/model'},crew:{a:true,b:true},councilHistory:{},commsView:'pipeline'};
}
attempt('I2 a backup in the shape of v0.4.7 imports and opens again after a reload',function(){
  var r=imports(older());
  var got=r.again.run('JSON.stringify([state.comms.length,state.network[0].tier,state.comms[0].sources.length,state.events.length,state.calls.length])');
  return got==='[2,"contact",1,0,0]'||got;
});
attempt('I3 an even older backup, with no insights, crew, posts or clocks, imports too',function(){
  var b=older();['insights','crew','posts','worldClocks','councilHistory','customCities','commsView','profile','models'].forEach(function(k){delete b[k];});
  return imports(b).again.run('state.comms.length')===2;
});
attempt('I4 the backup of an empty book imports',function(){var b=older();b.comms=[];b.network=[];return imports(b).again.run('state.comms.length+state.network.length')===0;});
attempt('I5 the question keeps its sentence and shows the counts now and in the file',function(){
  var r=imports(older());
  return r.p.confirms.join('|')==='Replace ALL current data with imported file?\n\nNow: 5 cards, 2 people, 3 calls, 2 insights, 1 council thread\nIn the file: 2 cards, 1 person, 0 calls, 0 insights, 0 council threads'||r.p.confirms.join('|');
});
// v0.23.16: a state export holds the six lists of the state file and nothing else of the book.
var EXPORT=/^THIS IS A STATE EXPORT · USE IMPORT STATE$/;
attempt('E1 the page\'s own state export is refused, and nothing changes',function(){
  var p=openBook(full());return refused(p.run('buildStateExport()'),EXPORT);
});
attempt('E2 the state file itself, with its rev, and an export of an earlier schema are refused the same way',function(){
  var x=JSON.parse(openBook(full()).run('buildStateExport()')),early={schemaVersion:1,comms:x.comms,network:x.network},a=refused(JSON.stringify(Object.assign({rev:7},x)),EXPORT);
  return a===true?refused(JSON.stringify(early),EXPORT):a;
});
attempt('E3 a backup is told by its appVersion: one with no profile, one with a damaged profile, and one that carries a schemaVersion too all import, insights and threads with them',function(){
  var bad=[];[function(b){delete b.profile;},function(b){b.profile=7;},function(b){b.schemaVersion=3;}].forEach(function(f,i){
    var b=stub.book();f(b);var got=imports(b).again.run('state.insights.length+" "+Object.keys(state.councilHistory).length');if(got!=='2 1')bad.push(i+': '+got);
  });return !bad.length||bad.join();
});
attempt('E4 the question counts a thread that holds a turn, and says one insight as one',function(){
  var b=older();b.insights=[{id:'i1',title:'One'}];b.councilHistory={'comm:k1':[{prompt:'x',responses:[]}],'comm:k2':[],founder:[{prompt:'y',responses:[]}]};
  var q=imports(b).p.confirms.join('|');return /In the file: 2 cards, 1 person, 0 calls, 1 insight, 2 council threads$/.test(q)||q;
});
attempt('I6 the stored key and the blocked hosts stay; a key in the file wins, as before',function(){
  var a=imports(older()),got=a.again.run('state.groqKey+"|"+state.blockedHosts.map(function(b){return b.name;}).join()');
  var b=older();b.groqKey='older-key';
  got+='|'+imports(b).again.run('state.groqKey');
  return got==='sample-key|Blocked Collective|older-key'||got;
});
attempt('I7 NO at the question leaves the book alone',function(){
  var p=openBook(full());p.run('renderAll()');var was=snap(p);p.answer=false;
  p.pick('import-file',JSON.stringify(older()));
  return p.confirms.length===1&&snap(p)===was;
});
attempt('I8 the same file can be picked again after a refusal',function(){
  home.el('import-file').value='sample.json';refused('{}',NOT);return home.el('import-file').value==='';
});

// --- M: rows an agent wrote, through the page's own export and back -----------
// The book holds them already, the way IMPORT STATE and the state file leave
// them. The page exports itself, the file is imported over an empty book, and
// the page is opened again.
function exported(p){
  p.run("var file='';Blob=function(parts){file=parts.join('');};URL={createObjectURL:function(){return '';},revokeObjectURL:function(){}};exportAll();");
  return p.run('file');
}
function there(b){
  var p=openBook(b);tour(p);var text=exported(p),none=older();none.comms=[];none.network=[];
  var q=openBook(none);q.pick('import-file',text);
  if(q.toasts.join('|')!=='IMPORTED')throw new Error('its own export: '+q.toasts.join('|'));
  tour(q);var again=openBook(null,q.storage);tour(again);return again;
}
// [list, how to show it, the element, the button, the form's field, the record's key, its views]
var BUTTONS=[['comms',["state.commsView='pipeline';renderComms()","state.commsView='archive';renderComms()","g('comm-search').value='example.com';renderCommSearch()"],['comms-body','comms-body','comm-search-results'],'[data-act="edit-comm"]','k-title','title'],
  ['network',["setNetworkView('contacts')","setNetworkView('acquaintances')"],['network-body','network-body'],'[data-act="edit-contact"]','c-name','name'],
  ['events',["setNetworkView('candidates')","setNetworkView('selected')","setNetworkView('attended')"],['network-body','network-body','network-body'],'[data-act="edit-event"]','ev-title','title'],
  ['calls',["setNetworkView('calls')"],['network-body'],'[data-act="edit-call"]','cl-company','company'],
  ['artifacts',["setVaultView('artifacts')"],['vault-body'],'[data-act="edit-artifact"]','ar-title','title'],
  ['insights',["setVaultView('insights')"],['vault-body'],'[data-act="edit-insight"]','i-title','title']];
function everyButton(p){
  for(var i=0;i<BUTTONS.length;i++){
    var o=BUTTONS[i],opened={},count=JSON.parse(p.run('JSON.stringify(state.'+o[0]+'.map(function(r){return r.'+o[5]+';}))'));
    for(var v=0;v<o[1].length;v++){
      var sel=o[2][v]==='comm-search-results'?'[data-id]':o[3];
      p.run(o[1][v]);var n=p.el(o[2][v]).querySelectorAll(sel).length;
      for(var k=0;k<n;k++){
        p.run(o[1][v]);var btn=p.el(o[2][v]).querySelectorAll(sel)[k],card=btn;
        while(card.parentNode&&!/^(card|insight-card|comm-search-row)( |$)/.test(card.className))card=card.parentNode;
        p.el(o[4]).value='';btn.click();var got=p.el(o[4]).value;
        if(!got||card.textContent.indexOf(got)<0)return o[0]+': a button opened "'+got+'"';
        opened[got]=true;
      }
    }
    var missed=count.filter(function(t){return !opened[String(t)];});
    if(missed.length)return o[0]+': no button opened '+missed;
  }
  return true;
}
var AGENT={'no ID':function(r){delete r.id;},'a null ID':function(r){r.id=null;},'an empty ID':function(r){r.id='';},'a number for an ID':function(r,i){r.id=i+7;},'0 for an ID':function(r,i){r.id=i;},'true for an ID':function(r){r.id=true;}};
Object.keys(AGENT).forEach(function(kind){
  attempt('M1 a book whose rows have '+kind+' comes back from its own export, every button on its own record',function(){
    var b=full();BUTTONS.concat([['worldClocks']]).forEach(function(o){b[o[0]].forEach(AGENT[kind]);});
    var p=there(b),n=p.run('JSON.stringify([state.comms,state.network,state.events,state.calls,state.artifacts,state.insights].map(function(l){return l.length;}))');
    if(n!=='[5,2,4,3,2,2]')return 'rows '+n;
    var ids=JSON.parse(p.run('JSON.stringify([].concat(state.comms,state.network,state.events,state.calls,state.artifacts,state.insights,state.worldClocks).map(function(r){return r.id;}))'));
    if(!ids.every(function(id){return typeof id==='string'&&id;}))return 'IDs '+ids;
    return everyButton(p);
  });
});
attempt('M2 a number and the same number as text stay two records, each with its own links',function(){
  var b=full();b.network.push(Object.assign(copy(b.network[0]),{id:7,name:'Seven the number',email:'n@example.com'}),Object.assign(copy(b.network[0]),{id:'7',name:'Seven the text',email:'t@example.com'}));
  b.events[0].met=[7];b.events[1].met=['7'];
  var p=there(b);
  var met=p.run("[0,1].map(function(i){return state.events[i].met.map(function(id){return state.network.filter(function(c){return c.id===id;}).map(function(c){return c.name;}).join('+');}).join();}).join(' | ')");
  return met!=='Seven the number | Seven the text'?met:everyButton(p);
});
attempt('M3 every link follows a changed ID: MET, MET AT, the follow-through, the card an artifact opened, the council thread',function(){
  var b=full();b.network[1].id=true;b.events[0].id={};b.comms[0].id='';b.comms[1].id=null;b.network[1].metAt=[{eventId:7,title:'x'}];
  b.events.push(Object.assign(copy(b.events[0]),{id:7,title:'Room seven'}));b.events.push(Object.assign(copy(b.events[0]),{id:'7',title:'Room text seven'}));
  b.events.forEach(function(e){e.met=[true];});b.network[0].id=9;b.calls[1].contactId=9;b.artifacts[0].openedCardId='k3';b.comms[2].id='k3';
  b.councilHistory={'comm:':[{timestamp:'one',prompt:'P',responses:[{slot:'A',text:'The kept thread'}]}]};
  // straight in, without the page's own pass over the links first
  var p=openBook(older());p.pick('import-file',JSON.stringify(b));if(p.toasts.join()!=='IMPORTED')return p.toasts.join();
  tour(p);p=openBook(null,p.storage);tour(p);
  var got=p.run("(function(){var net=function(id){var c=state.network.find(function(x){return x.id===id;});return c?c.name:'nobody';},ev=function(id){var e=state.events.find(function(x){return x.id===id;});return e?e.title:'nowhere';};"
    +"return [state.events.map(function(e){return e.met.map(net).join();}).filter(function(n){return n!=='Person p2';}).length,ev(state.network[1].metAt[0].eventId),net(state.calls[1].contactId),state.comms.find(function(c){return c.id===state.artifacts[0].openedCardId;}).title,(state.councilHistory['comm:'+state.comms[0].id]||[]).length].join(' | ');})()");
  return got==='0 | Room seven | Person p1 | Card k3 | 1'||got;
});
attempt('M4 history rows that are plain words, numbers for a title and for dates, and a text in place of a list all come back',function(){
  var b=full(),day=1764590400000;
  b.comms[0].history=['old body',null];b.comms[0].statusHistory=['draft'];b.comms[0].title=2026;b.comms[0].body=5;b.comms[1].sentDate=20261201;b.comms[1].createdAt=day;b.comms[2].history='x';
  b.network[1].metAt=['The Fair'];b.network[0].metAt=['The Fair',null];b.network[0].addedAt=day;b.network[0].name=12;b.events[0].statusHistory=['candidate',null];b.calls[0].createdAt=day;b.calls[1].statusHistory=[null,'x'];
  b.artifacts[0].created=day;b.artifacts[0].updated=day;b.insights[0].title=3;b.posts=null;
  var p=there(b);
  var got=p.run("[state.comms[0].title,state.comms[1].createdAt,state.comms[1].sentDate,state.network[0].name,state.network[0].addedAt,state.artifacts[0].created].join('|')");
  if(got!=='2026|2025-12-01T12:00:00.000Z|20261201|12|2025-12-01T12:00:00.000Z|2025-12-01T12:00:00.000Z')return got;
  return everyButton(p);
});
attempt('M5 a book with nothing to mend comes back byte for byte',function(){
  var p=openBook(full()),text=exported(p),none=older();none.comms=[];none.network=[];
  var q=openBook(none);q.pick('import-file',text);return exported(q)===text;
});
attempt('M6 parts the page can do without take their first values: models, crew, cities, threads',function(){
  return [['models',null],['models','x'],['crew',null],['crew',[]],['customCities',null],['customCities',{sampletown:{lat:'x'}}],['councilHistory','x'],['councilHistory',{'comm:k1':{}}],['councilHistory',{'comm:k1':[null,'word',{responses:'x'}]}],['posts','x']].map(function(c){
    var b=full();b[c[0]]=c[1];var p=imports(b).again;p.run("openCouncil('comm','k1');openMemInspector('a');renderCouncilStream();");
    return p.run('state.comms.length+state.network.length')===7?'':JSON.stringify(c);
  }).filter(Boolean)[0]||true;
});

// --- O: every record the check accepts opens ----------------------------------
// One field of one record at a time, in every form a file can hold it. The
// check alone decides; whatever it accepts must open and draw every view.
var FORMS=[null,undefined,7,true,'',[],{},[null],['x']];
function problem(b){return home.run('backupProblem(mendBackup('+JSON.stringify(b)+'))');}
// One page for the whole sweep: the import over a small book, then the page's
// own launch again on what the import stored, which is what a reload runs.
var sweep=openBook(older()),small=JSON.stringify(older());
sweep.run('buildMap=renderMapPins'); // the map is drawn once; its pins are drawn every time
function taken(b){
  sweep.storage.clear();sweep.storage.set(KEY,small);sweep.run('councilContext=null;launchApp()');
  sweep.toasts.length=0;sweep.pick('import-file',JSON.stringify(b));
  if(sweep.toasts.join('|')!=='IMPORTED')throw new Error('said: '+sweep.toasts.join('|'));
  tour(sweep);sweep.run('launchApp()');tour(sweep);
}
LISTS.forEach(function(list){
  attempt('O1 '+list+': any one field in any form is refused by row, or opens',function(){
    var fields=Object.keys(full()[list][0]),took=0,bad='';
    // the accepted forms of one form-kind ride together, one per field, so a failing batch is retried one by one
    var one=function(changes){
      var b=full();changes.forEach(function(c){if(b[list][0])b[list][0][c[0]]=c[1];});
      var text=JSON.stringify(b);b=JSON.parse(text);
      return b;
    };
    var opens=function(b){try{taken(b);return '';}catch(e){return String(e.message);}};
    FORMS.forEach(function(form){
      var ok=fields.filter(function(f){return problem(one([[f,form]]))==='';});
      took+=ok.length;if(!ok.length||bad)return;
      if(!opens(one(ok.map(function(f){return [f,form];}))))return;
      ok.forEach(function(f){var why=opens(one([[f,form]]));if(why&&!bad)bad=f+' = '+JSON.stringify(form)+': '+why;});
    });
    return bad||took>0||'nothing accepted';
  });
});

['appVersion','commsView','groqKey','profile','models','crew','customCities','councilHistory','profile.name','profile.homeCity','profile.homeTz','profile.offering','models.a','models.b','crew.a','crew.b'].forEach(function(path){
  attempt('O2 '+path+': any form is refused by name, or opens',function(){
    var keys=path.split('.');
    return FORMS.map(function(form){
      var b=full();if(keys[1])b[keys[0]][keys[1]]=form;else b[keys[0]]=form;
      b=JSON.parse(JSON.stringify(b));
      if(problem(b))return '';
      try{taken(b);return '';}catch(e){return JSON.stringify(form)+': '+e.message;}
    }).filter(Boolean)[0]||true;
  });
});

console.log('');
console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
if(failures)process.exitCode=1;
