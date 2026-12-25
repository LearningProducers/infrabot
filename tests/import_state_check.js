// import_state_check.js: IMPORT STATE TAKES RECORDS THIS APP CAN OPEN
// (infrabot v0.23.5). IMPORT STATE adds a state export's records to the book.
// The file is read first the way IMPORT JSON reads one: a row with no ID, or a
// number for one, gets an ID of its own and its links follow; a row the page
// cannot open and the whole file is refused, nothing added.
//
// Runs the whole page through tests/page_stub.js on an invented book and picks
// a file the way a person does. No browser, no request, no real record.
//
// What it pins: a card or a person the page cannot open, and a list that is not
// one, refused by name with the page and the browser's storage as they were; a
// bad room, artifact, call or blocked host left out and the rest added; the page's own
// state export added to an empty book, open again after a reload, and added a
// second time with nothing new; rows of every kind with no ID or a number for
// one, each button on its own record and each link on its own; a number that
// reads like an ID the book holds, kept apart from it; a file with cards alone
// still added; the parts of a file this door never reads left out of the
// question; and that whatever is accepted opens after a reload.
//
// Run from the repo root:   node tests/import_state_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var stub=require('./page_stub.js');
var html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var failures=0,checks=0;
function attempt(name,fn){
  var r;try{r=fn();}catch(e){r=String(e&&e.message||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,240)+']'));
}
function openBook(b,storage){
  storage=storage||new Map();if(b)storage.set('earthinfra_state_v01',JSON.stringify(b));
  return stub.open(html,{storage:storage,noDots:true});
}
function empty(){var b=stub.book();['comms','network','events','artifacts','calls','insights','blockedHosts'].forEach(function(k){b[k]=[];});b.councilHistory={};return b;}
// A state export of the invented book, from the page itself, other IDs than home's.
var file=JSON.parse(openBook(stub.book(' two','')).run('buildStateExport()'));
function copy(o){return JSON.parse(JSON.stringify(o));}
var LISTS=['comms','network','events','artifacts','calls','blockedHosts'];

// --- R: refused whole ---------------------------------------------------------
var home=openBook(stub.book());home.run('renderAll()');
var before=stub.snap(home);
function refused(f,want){
  home.toasts.length=0;home.pick('import-state-file',JSON.stringify(f));
  var said=home.toasts.join(' | ');
  return !want.test(said)?'said: '+said:stub.snap(home)!==before?'the book changed: '+said:true;
}
function row(list,n){return new RegExp('^NOT IMPORTED · '+list.toUpperCase()+' ROW '+n+' IS NOT A RECORD THIS APP CAN OPEN$');}
function first(results){return results.filter(function(r){return r!==true;})[0]||true;}
['comms','network'].forEach(function(list){
  attempt('R1 '+list+': an empty row is refused by list and row',function(){
    var f=copy(file),n=f[list].length;f[list].push(null);return refused(f,row(list,n+1));
  });
});
attempt('R1 comms: a row that is a word or a number is refused by list and row',function(){
  return first(['word',7,true].map(function(v){var f=copy(file),n=f.comms.length;f.comms.push(v);return refused(f,row('comms',n+1));}));
});
LISTS.forEach(function(list){
  if(list!=='comms')attempt('R2 '+list+': present and not a list is refused by name',function(){
    return first([null,{},'x'].map(function(v){var f=copy(file);f[list]=v;return refused(f,new RegExp('^NOT IMPORTED · '+list.toUpperCase()+' IS NOT A LIST$'));}));
  });
});
[['comms','city',{}],['comms','status',{}],['comms','statusHistory',[null]],['network','email',true]
].forEach(function(c){
  attempt('R3 '+c[0]+' '+c[1]+' '+JSON.stringify(c[2])+' in the last row: refused by row, the rows before it not added',function(){
    var f=copy(file),n=f[c[0]].length;f[c[0]][n-1][c[1]]=c[2];return refused(f,row(c[0],n));
  });
});
attempt('R4 a file that is not a state export says what it said before',function(){
  return first(['{}','[]','5','{"comms":{}}'].map(function(t){return refused(JSON.parse(t),/^NOT AN INFRABOT STATE EXPORT$/);}));
});
attempt('R5 after a refused file, a reload opens the same book',function(){
  var f=copy(file);f.comms.push(null);var said=refused(f,row('comms',6)),again=openBook(null,home.storage);stub.tour(again);
  return said!==true?said:again.run('state.comms.length')===5;
});

// --- I: what is added -----------------------------------------------------------
var COUNT="JSON.stringify([state.comms,state.network,state.events,state.artifacts,state.calls,state.blockedHosts].map(function(l){return l.length;}))";
function added(f,into){
  var p=openBook(into||empty());p.toasts.length=0;p.pick('import-state-file',JSON.stringify(f));
  if(!/^STATE MERGED/.test(p.toasts.join('|')))throw new Error('said: '+p.toasts.join('|'));
  stub.tour(p);var again=openBook(null,p.storage);stub.tour(again);
  p.reloaded=again;return p;
}
attempt('I1 the page\'s own state export is added to an empty book and opens again after a reload',function(){
  var got=added(file).reloaded.run(COUNT);return got==='[5,2,4,2,3,1]'||got;
});
attempt('I2 the same file a second time adds nothing',function(){
  var p=added(file),was=p.run('JSON.stringify(state)');p.pick('import-state-file',JSON.stringify(file));
  return p.run('JSON.stringify(state)')===was;
});
var LINKS="[state.events[0].met.map(function(id){return state.network.find(function(c){return c.id===id;}).name;}).join(),state.comms.find(function(c){return c.id===state.artifacts[0].openedCardId;}).title].join(' | ')";
[['no ID',function(r){delete r.id;}],['an empty ID',function(r){r.id='';}],['a number for an ID',function(r,i){r.id=i+7;}],['true for an ID',function(r){r.id=true;}]].forEach(function(kind){
  attempt('I3 rows of every kind with '+kind[0]+' are added, each with an ID of its own, and open',function(){
    var f=copy(file);LISTS.forEach(function(l){f[l].forEach(kind[1]);});
    if(kind[0]==='a number for an ID'){f.events.forEach(function(e){e.met=[8];});f.artifacts.forEach(function(a){a.openedCardId=9;});}
    var q=added(f).reloaded;
    if(q.run(COUNT)!=='[5,2,4,2,3,1]')return q.run(COUNT);
    var bad=LISTS.filter(function(l){return !q.run('state.'+l+'.every(function(r,i,all){return typeof r.id==="string"&&r.id&&all.filter(function(x){return x.id===r.id;}).length===1;})');});
    if(bad.length)return 'IDs: '+bad;
    if(kind[0]==='a number for an ID'&&q.run(LINKS)!=='Person p2 | Card k3')return q.run(LINKS);
    q.run("setNetworkView('contacts')");q.el('c-name').value='';q.el('network-body').querySelector('[data-act="edit-contact"]').click();
    if(q.el('c-name').value!=='Person p1')return 'a person opened "'+q.el('c-name').value+'"';
    var seen={};q.run("g('comm-search').value='example.com';renderCommSearch()");
    for(var i=0;i<5;i++){q.run('renderCommSearch()');q.el('comm-search-results').querySelectorAll('[data-id]')[i].click();seen[q.el('k-title').value]=1;}
    return Object.keys(seen).length===5||'cards opened: '+Object.keys(seen);
  });
});
attempt('I3 a number that reads like an ID the book holds stays its own record',function(){
  var b=stub.book();b.network[0].id='7';b.comms[0].id='7';
  var f=copy(file);f.network=[Object.assign(copy(f.network[0]),{id:7,name:'Another Seven',email:'seven@example.com'})];f.comms=[Object.assign(copy(f.comms[0]),{id:7,title:'Another card',target:'seven@example.com'})];f.events=[Object.assign(copy(f.events[0]),{title:'A new room',url:'https://example.com/new',met:[7]})];f.calls=[];f.artifacts=[];
  var q=added(f,b).reloaded;
  var got=q.run("[state.network.filter(function(c){return c.id==='7';}).length,state.comms.filter(function(c){return c.id==='7';}).length,state.events.find(function(e){return e.title==='A new room';}).met.map(function(id){return state.network.find(function(c){return c.id===id;}).name;}).join()].join(' | ')");
  return got==='1 | 1 | Another Seven'||got;
});
[['events',null,'1 EVENT REFUSED'],['events',{title:'No reason'},'1 EVENT REFUSED'],['artifacts',null,'1 ARTIFACT REFUSED'],['calls',null,'1 CALL REFUSED'],['calls','word','1 CALL REFUSED'],['calls',{company:'Bad Co',hook:'h',updatedAt:{}},'1 CALL REFUSED: A FIELD THIS PAGE CANNOT READ'],['blockedHosts',null,'']].forEach(function(c){
  attempt('I7 '+c[0]+': a bad row, '+JSON.stringify(c[1])+', is left out and the rest is added'+(c[2]?', the count said as before':''),function(){
    var f=copy(file);f[c[0]].unshift(c[1]);var p=added(f),got=p.reloaded.run(COUNT);
    return got!=='[5,2,4,2,3,1]'?got:p.toasts.join('|').indexOf(c[2])>=0||p.toasts.join('|');
  });
});
attempt('I8 a call\'s person who is in the book already: the call points at the book\'s own',function(){
  var b=empty();b.network=[Object.assign(copy(file.network[0]),{id:'held',name:'Held already'})];
  var f=copy(file);f.calls[0].contactId=f.network[0].id;f.events[0].met=[f.network[0].id];
  var q=added(f,b).reloaded;return q.run("state.calls[0].contactId+'|'+state.events[0].met.join()")==='held|held'||q.run("state.calls[0].contactId+'|'+state.events[0].met.join()");
});
attempt('I9 a send date written as milliseconds is the day at home, as the date box takes it',function(){
  var f=copy(file);f.comms[1].sentDate=Date.parse('2026-12-02T03:30:00Z');f.comms[1].status='replied';
  var q=added(f).reloaded;q.run('openCommModal('+JSON.stringify(f.comms[1].id)+')');return q.el('k-sentdate').value==='2026-12-01'||q.el('k-sentdate').value;
});
attempt('I4 a file with cards alone is added',function(){var got=added({comms:copy(file.comms)}).reloaded.run(COUNT);return got==='[5,0,0,0,0,0]'||got;});
attempt('I5 a whole backup is read for its records only: a part this door never uses does not stop it',function(){
  var b=stub.book(' two','');b.insights=[null];b.profile=null;var got=added(b).reloaded.run('state.comms.length+","+state.insights.length');return got==='5,0'||got;
});
attempt('I6 what the book held before stays',function(){
  var p=added(file,stub.book());return p.reloaded.run("state.comms.filter(function(c){return /^k\\d$/.test(c.id);}).length")===5;
});

// --- O: whatever is accepted opens -------------------------------------------------
// The accepted fields of one form ride in one file; a file that fails is taken
// apart field by field. A field the import itself asks for (a room's reason, a
// brief's hook) rides alone, since without it the record is counted, not added.
var FORMS=[null,undefined,7,true,'',[],{},[null],['x']];
var sweep=openBook(empty()),nothing=JSON.stringify(empty()); // one page for the sweep; launchApp is what a reload runs
sweep.run('buildMap=renderMapPins');
var ASKED=['whyThisRoom','whyItEarned','title','company','hook'];
LISTS.forEach(function(list){
  attempt('O1 '+list+': any one field in any form is refused, or added and opens',function(){
    var took=0;
    var made=function(keys,form){var f=copy(file);keys.forEach(function(k){f[list][0][k]=form;});return JSON.parse(JSON.stringify(f));};
    var opens=function(keys,form,must){
      try{
        sweep.storage.clear();sweep.storage.set('earthinfra_state_v01',nothing);sweep.run('councilContext=null;launchApp()');sweep.toasts.length=0;
        sweep.pick('import-state-file',JSON.stringify(made(keys,form)));sweep.run('launchApp()');stub.tour(sweep);
        return must&&sweep.run('state.'+list+'.length')!==file[list].length?'not added: '+sweep.toasts.join('|'):'';
      }catch(e){return e.message;}
    };
    var bad=FORMS.map(function(form){
      var ok=Object.keys(file[list][0]).filter(function(k){return home.run('(function(f){return stateFileProblem(f)===""&&f.'+list+'[0]!==null;})(mendBackup('+JSON.stringify(made([k],form))+'))');});
      took+=ok.length;
      var ride=ok.filter(function(k){return ASKED.indexOf(k)<0;}),alone=ok.filter(function(k){return ASKED.indexOf(k)>=0;});
      if(ride.length&&opens(ride,form,true))alone=alone.concat(ride);
      return alone.map(function(k){var why=opens([k],form,ride.indexOf(k)>=0);return why?k+' = '+JSON.stringify(form)+': '+why:'';}).filter(Boolean)[0];
    }).filter(Boolean)[0];
    return bad||took>0||'nothing accepted';
  });
});

console.log('');
console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
if(failures)process.exitCode=1;
