// drawn_text_check.js: EVERY VALUE IS DRAWN AS TEXT (infrabot v0.23.3).
// Every insight opens from its OPEN button, whatever characters its ID holds,
// and so does every other record the page draws a button for.
//
// Runs the whole page through tests/page_stub.js on an invented book, twice
// per case: once with plain IDs and lines, once with a quotation mark, an
// apostrophe, an ampersand and angle brackets in them. No browser, no request,
// no real record.
//
// What it pins: the two books draw the same page in every view, only the text
// differs; every button carries its record's ID whole; and each button, clicked, opens
// or moves its own record and no other.
//
// Run from the repo root:   node tests/drawn_text_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var stub=require('./page_stub.js');
var html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var failures=0,checks=0;
function check(name,ok,detail){
  checks++;
  console.log((ok?'PASS  ':'FAIL  ')+name+(ok||detail===undefined?'':'  ['+String(detail).slice(0,240)+']'));
  if(!ok)failures++;
}
// One case, never ended by an error: an error is the case's failure.
function attempt(name,fn){
  var r;try{r=fn();}catch(e){r=String(e&&e.message||e);}
  check(name,r===true,r);
}
function openBook(b){
  var storage=new Map();storage.set('earthinfra_state_v01',JSON.stringify(b));
  return stub.open(html,{storage:storage});
}
var PLAIN=' plain one two three';
var MARKS={'a quotation mark':' "one" two','an apostrophe':" 'one' two",'an ampersand':' one & two &amp; three','angle brackets':' <one> two','all of them':' "one" & <two> \'three\''};

// Every view that draws a record: how to reach it, and the element it fills.
var VIEWS={
  'the clocks':['','clocks-grid'],'the contacts':["setNetworkView('contacts')",'network-body'],'the acquaintances':["setNetworkView('acquaintances')",'network-body'],
  'the candidate rooms':["setNetworkView('candidates')",'network-body'],'the selected rooms':["setNetworkView('selected')",'network-body'],'the attended rooms':["setNetworkView('attended')",'network-body'],
  'the calls':["setNetworkView('calls')",'network-body'],'the drafts':["setCommsView('drafts')",'comms-body'],'the pipeline':["setCommsView('pipeline')",'comms-body'],
  'the archive':["setCommsView('archive')",'comms-body'],'the reports':["setCommsView('reports')",'comms-body'],'the insights':["setVaultView('insights')",'vault-body'],'the artifacts':["setVaultView('artifacts')",'vault-body'],
  'the blocked hosts':['renderBlockedHosts()','blocked-hosts'],'the comm search':["g('comm-search').value='card';renderCommSearch()",'comm-search-results'],'the city popup':["openCityPopup('Denver')",'modal-city-body'],
  'the map pins':['renderMapPins()','map-pins'],'the profile':['renderOverview()','profile-block'],'the artifact form\'s card list':['openArtifactModal()','ar-opened'],
  'the council thread':["openCouncil('comm',state.comms[0].id)",'resp-body-a'],'the fullscreen thread':["openCouncil('comm',state.comms[0].id);openFullscreen('a')",'fs-body'],
  'the fullscreen card':['openCommFullscreen(state.comms[0].id)','fs-body'],'the memory inspector':["openCouncil('comm',state.comms[0].id);openMemInspector('a')",'mem-body'],
  'the model pickers':['populateModelSelects()','model-a']
};
function draw(p,view){p.run(VIEWS[view][0]);return p.shape(p.el(VIEWS[view][1]));}

// --- D: the drawn page keeps its structure ---------------------------------
// One page per kind of mark, every view drawn on it.
var marked={};
Object.keys(MARKS).forEach(function(kind){var b=stub.book(MARKS[kind]);b.models.a='sample/model'+MARKS[kind];marked[kind]=openBook(b);});
var plainBook=stub.book(PLAIN);plainBook.models.a='sample/model'+PLAIN;
var plain=openBook(plainBook);
Object.keys(VIEWS).forEach(function(view){
  var want='';
  attempt('D0 '+view+': the book draws something here',function(){want=draw(plain,view);return want.length>0||'nothing drawn';});
  Object.keys(MARKS).forEach(function(kind){
    attempt('D1 '+view+': '+kind+' in a value is drawn as text',function(){
      var got=draw(marked[kind],view);
      return got===want||'the structure moved at '+(function(){var i=0;while(got[i]===want[i])i++;return i+': '+got.slice(Math.max(0,i-60),i+80);})();
    });
  });
});

// --- B: every button carries its record's ID and acts on that record --------
function buttons(p,bodyId,sel){return p.el(bodyId).querySelectorAll(sel);}
function byId(list){return function(id){return list.filter(function(r){return r.id===id;})[0];};}
// [what, view, button selector, the button's ID key, the book's list, the field the form shows the title in, the title's key]
var OPENS=[
  ['insight','the insights','[data-act="edit-insight"]','id','insights','i-title','title'],
  ['contact','the contacts','[data-act="edit-contact"]','id','network','c-name','name'],
  ['acquaintance','the acquaintances','[data-act="edit-contact"]','id','network','c-name','name'],
  ['candidate or skipped room','the candidate rooms','[data-act="edit-event"]','id','events','ev-title','title'],
  ['selected room','the selected rooms','[data-act="edit-event"]','id','events','ev-title','title'],
  ['attended room','the attended rooms','[data-act="edit-event"]','id','events','ev-title','title'],
  ['call','the calls','[data-act="edit-call"]','id','calls','cl-company','company'],
  ['draft','the drafts','[data-act="edit-comm"]','id','comms','k-title','title'],
  ['pipeline card','the pipeline','[data-act="edit-comm"]','id','comms','k-title','title'],
  ['archived card','the archive','[data-act="edit-comm"]','id','comms','k-title','title'],
  ['artifact','the artifacts','[data-act="edit-artifact"]','id','artifacts','ar-title','title'],
  ['search result','the comm search','[data-id]','id','comms','k-title','title'],
  ['city popup row','the city popup','[data-open-comm]','openComm','comms','k-title','title']
];
Object.keys(MARKS).forEach(function(kind){
  var b=stub.book(MARKS[kind],''),p=openBook(b);
  OPENS.forEach(function(o){
    attempt('B1 '+kind+' in the ID: every '+o[0]+' button opens its own record',function(){
      var find=byId(b[o[4]]);
      draw(p,o[1]);
      var n=buttons(p,VIEWS[o[1]][1],o[2]).length;
      if(!n)return 'no button drawn';
      for(var i=0;i<n;i++){
        draw(p,o[1]);
        var btn=buttons(p,VIEWS[o[1]][1],o[2])[i],rec=find(btn.dataset[o[3]]);
        if(!rec)return 'button '+(i+1)+' carries '+btn.dataset[o[3]];
        p.el(o[5]).value='';btn.click();
        if(p.el(o[5]).value!==rec[o[6]])return 'button '+(i+1)+' opened "'+p.el(o[5]).value+'", not "'+rec[o[6]]+'"';
      }
      return true;
    });
  });
  attempt('B2 '+kind+' in the ID: LOG writes the picked line on its own call',function(){
    draw(p,'the calls');
    var btn=buttons(p,'network-body','[data-act="log-call"]').filter(function(x){return x.dataset.id===b.calls[0].id;})[0];
    if(!btn)return 'no LOG button carries the ID';
    btn.closest('.call-log').querySelector('select').value='gatekeeper';
    btn.click();
    var lines=p.run('JSON.stringify(state.calls.map(function(c){return c.attempts.map(function(a){return a.disposition;});}))');
    return lines==='[["gatekeeper"],["connected"],["not interested"]]'||lines;
  });
  attempt('B3 '+kind+' in the ID: a clock\'s remove button and UNBLOCK act on their own row',function(){
    buttons(p,'clocks-grid','[data-act="remove-clock"]')[0].click();
    p.run('renderBlockedHosts()');buttons(p,'blocked-hosts','[data-act="unblock-host"]')[0].click();
    var left=p.run('state.worldClocks.length+","+state.blockedHosts.length');
    return left==='0,0'||left;
  });
});

console.log('');
console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
if(failures)process.exitCode=1;
