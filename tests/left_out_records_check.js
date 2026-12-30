// left_out_records_check.js: A SHORT LIST IS ASKED ABOUT (infrabot v0.23.16).
// Another program writes the state file with most of the records missing. The
// page keeps them, puts them back in the file, and shows one line that stays
// until the person answers: KEEP THEM or DELETE THEM. A smaller drop, and a
// deletion made in another tab, work as before. A wipe is told by its mark.
//
// Runs the REAL serve.py on a spare port in a throwaway folder, and whole
// pages through tests/page_stub.js talking to it: one tab, two tabs on one
// browser's storage, and two browsers. Invented records only. No browser; no
// address but 127.0.0.1.
//
// Run from the repo root:   node tests/left_out_records_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
var stub=require('./page_stub.js');
var root=path.join(__dirname,'..');
var html=fs.readFileSync(process.argv[2]||path.join(root,'infrabot.html'),'utf8');
var KEY='earthinfra_state_v01',BACKUP='earthinfra_state_backup_v01',LEFT='earthinfra_left_out_v01',GO='earthinfra_let_go_v01',failures=0,checks=0;
async function attempt(name,fn){
  var r;try{r=await fn();}catch(e){r=String(e&&e.message||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,300)+']'));
}
var tick=function(){return new Promise(function(r){setImmediate(r);});};
var LISTS=['comms','network','events','artifacts','calls','blockedHosts'];

// --- the server and the other program ------------------------------------------
var dir=fs.mkdtempSync(path.join(os.tmpdir(),'infrabot-left-')),stateFile=path.join(dir,'state','infrabot_state.json'),base='',child=null;
async function startServer(){
  var port=await new Promise(function(r){var s=net.createServer();s.listen(0,'127.0.0.1',function(){var p=s.address().port;s.close(function(){r(p);});});});
  base='http://127.0.0.1:'+port;
  child=require('child_process').spawn('python3',['-B',path.join(root,'serve.py')],{stdio:'ignore',
    env:Object.assign({},process.env,{INFRABOT_PORT:String(port),LPI_STATE_DIR:path.join(dir,'state'),LPI_EXPORT_DIR:path.join(dir,'exports')})});
  for(var i=0;i<100;i++){try{await fetch(base+'/state');return;}catch(e){await new Promise(function(r){setTimeout(r,50);});}}
  throw new Error('the server did not start');
}
function file(){return JSON.parse(fs.readFileSync(stateFile,'utf8'));}
// The other program rewrites the file by hand and moves rev on by one.
function rewrite(change){var s=file();change(s);s.rev++;fs.writeFileSync(stateFile,JSON.stringify(s));}
function without(list,ids){return function(s){s[list]=s[list].filter(function(r){return ids.indexOf(r.id)<0;});};}
function ids(s){return LISTS.map(function(l){return (s[l]||[]).map(function(r){return r.id;}).sort().join();}).join('|');}

// --- a page in a browser of its own ----------------------------------------------
function browser(storage){
  var b={storage:storage||new Map(),out:0};
  b.fetch=function(url,o){
    b.out++;
    return fetch(base+new URL(url,base).pathname,{method:(o&&o.method)||'GET',headers:(o&&o.headers)||{},body:o&&o.body}).then(async function(r){
      var text=await r.text();b.out--;
      return {ok:r.ok,status:r.status,text:function(){return Promise.resolve(text);},json:function(){return Promise.resolve().then(function(){return JSON.parse(text);});}};
    },function(e){b.out--;throw e;});
  };
  b.open=async function(){b.page=stub.open(html,{storage:b.storage,fetch:b.fetch,noDots:true});b.page.run('buildMap=renderMapPins');await b.quiet();return b;};
  b.quiet=async function(){var still=0;for(var i=0;i<4000&&still<4;i++){await tick();still=b.out?0:still+1;if(b.out)await new Promise(function(r){setTimeout(r,1);});}};
  b.save=async function(){for(var i=0;i<3;i++){b.page.runTimers();await b.quiet();}};
  b.read=async function(){b.page.run('refetchServerState()');await b.quiet();};
  b.run=function(code){return b.page.run(code);};
  b.get=function(code){return JSON.parse(b.page.run('JSON.stringify('+code+')'));};
  b.ids=function(){return ids(b.get('state'));};
  b.stored=function(key){return ids(JSON.parse(b.storage.get(key)));};
  b.type=function(id,text){var el=b.page.el(id);el.value=text;el.dispatchEvent({type:'input',bubbles:true});};
  b.line=function(){var el=b.page.el('merge-asks').querySelectorAll('.merge-ask').filter(function(x){return /LEFT OUT|DELETE TH/.test(x.textContent);});return el.length>1?'two lines':el.length?el[0].textContent:'';};
  b.press=function(label){var x=b.page.el('merge-asks').querySelectorAll('button').filter(function(x){return x.textContent===label;})[0];if(!x)throw new Error('no button '+label);x.click();};
  b.answer=function(label){b.press(label);if(/^DELETE TH/.test(b.line()))b.press('YES');}; // DELETE THEM with its YES
  return b;
}
var LINE=function(n){return 'THE STATE FILE LEFT OUT '+n+' RECORDS. They were kept.KEEP THEMDELETE THEM';};
var ASK=function(names){return 'DELETE THESE '+names.length+' RECORDS? This cannot be undone.'+names.join('\n')+'YESNO, GO BACK';},CARDS=['Card "Card k2"','Card "Card k3"','Card "Card k4"'];
// Four cards, three people, and one or two of the rest, written an hour ago.
function start(){
  var b=stub.book();b.councilHistory={};b.commsView='pipeline';b.comms=b.comms.slice(0,4);
  var p=JSON.parse(JSON.stringify(b.network[0]));p.id='p3';p.name='Person p3';b.network.push(p);
  b.events=b.events.slice(0,2);b.events[1].met=['p1','p2'];b.calls=b.calls.slice(0,2);
  var now=b.comms[0].createdAt;return JSON.parse(JSON.stringify(b).split(now).join(new Date(Date.parse(now)-3600000).toISOString()));
}
// A fresh file and n browsers that have read it.
async function browsers(n){
  fs.rmSync(path.join(dir,'state'),{recursive:true,force:true});
  var out=[],book=JSON.stringify(start());
  for(var i=0;i<n;i++){var b=browser();b.storage.set(KEY,book);await b.open();await b.save();await b.read();out.push(b);}
  for(i=0;i<n;i++){await out[i].read();await out[i].save();}
  return out;
}
function short(s){s.comms=s.comms.slice(0,1);s.network=[];}
var DELETE={comms:"editingCommId='#';deleteComm()",network:"editingContactId='#';deleteContact()"};

(async function(){
  await startServer();
  var a,b,c,all,two;

  // --- S: the short file ----------------------------------------------------------
  await attempt('S1 one card of four and no people in the file: all stay on the screen, in the browser\'s two copies, and the next save puts them back in the file',async function(){
    [a]=await browsers(1);all=a.ids();if(ids(file())!==all)return 'the file began with '+ids(file());rewrite(short);await a.read();
    var here=[a.ids(),a.stored(KEY),a.stored(BACKUP)];await a.save();here.push(a.ids(),ids(file()));
    return here.every(function(x){return x===all;})||here.join('  ');
  });
  await attempt('S2 one line says so, and stays through saves and reads',async function(){
    var at=a.line();a.page.runTimers();await a.read();await a.save();return at===LINE(6)&&a.line()===at||at+' then '+a.line();
  });
  await attempt('S3 the line survives a reload',async function(){await a.open();await a.save();return a.line()===LINE(6)&&a.ids()===all||a.line();});
  await attempt('S4 the browser keeps the IDs alone, each with its list, in a key of their own',async function(){
    var t=a.storage.get(LEFT);return JSON.stringify(JSON.parse(t).sort())==='["comms:k2","comms:k3","comms:k4","network:p1","network:p2","network:p3"]'||t;
  });
  await attempt('S5 a second short read adds to the set',async function(){
    rewrite(function(s){s.events=[];});await a.read();await a.save();return a.line()===LINE(8)&&a.ids()===all&&ids(file())===all||a.line();
  });
  await attempt('S6 no export carries either set',async function(){
    a.run("window.said_=[];Blob=function(p){said_.push(p.join(''));this.size=1;};URL.createObjectURL=function(){return 'x';};URL.revokeObjectURL=function(){};exportAll();exportState();snapshotSave()");
    var t=a.run('said_.join()+buildStateExport()+JSON.stringify(state)');return a.run('said_.length')===3&&!/left_out|let_go|comms:k2|LEFT OUT/.test(t)||'found, or '+a.run('said_.length')+' exports';
  });

  // --- W: which drops are asked about --------------------------------------------------
  var drops=[
    ['two cards of four',without('comms',['k3','k4']),0],['a card and a person',function(s){without('comms',['k4'])(s);without('network',['p3'])(s);},0],
    ['three cards of four',without('comms',['k2','k3','k4']),3],['a card, a person and a call',function(s){without('comms',['k4'])(s);without('network',['p3'])(s);without('calls',['c2'])(s);},3],
    ['a list of two that arrives empty',function(s){s.events=[];},2],['a list of one that arrives empty',function(s){s.blockedHosts=[];},0]];
  for(var d of drops)await (async function(d){
    await attempt('W1 '+d[0]+': '+(d[2]?'kept, with the line':'they go, as before, with no line'),async function(){
      [a]=await browsers(1);all=a.ids();rewrite(d[1]);var want=d[2]?all:ids(file());await a.read();var at=a.ids();await a.save();
      return at===want&&a.ids()===want&&ids(file())===want&&a.line()===(d[2]?LINE(d[2]):'')||a.ids()+' '+a.line();
    });
  })(d);
  await attempt('W2 a card open in its form and one edited here since stay on their own account and are not counted',async function(){
    [a]=await browsers(1);all=a.ids();a.run("openCommModal('k3')");a.type('k-hook','Edited here');a.run('closeCommModal()');a.run("openCommModal('k2')");
    rewrite(function(s){s.comms=s.comms.slice(0,1);});await a.read();var k=[a.line(),/Card k3" stays/.test(a.page.el('merge-asks').textContent),!!a.get("state.comms.find(function(r){return r.id==='k2';})||null"),a.get("state.comms.find(function(r){return r.id==='k4';})||null")];
    return k[0]===''&&k[1]&&k[2]&&k[3]===null||JSON.stringify(k);
  });
  await attempt('W3 three cards deleted in one tab go in the other too, with no line',async function(){
    [a]=await browsers(1);b=browser(a.storage);await b.open();await b.save();
    ['k2','k3','k4'].forEach(function(id){a.run(DELETE.comms.replace('#',id));});await a.save();await b.read();await b.save();await a.read();
    return file().comms.length===1&&a.get('state.comms.length')===1&&b.get('state.comms.length')===1&&a.line()+b.line()===''||[file().comms.length,a.get('state.comms.length'),b.get('state.comms.length'),b.line()].join(' ');
  });

  // --- K: KEEP THEM ---------------------------------------------------------------------
  await attempt('K1 KEEP THEM takes the line away and nothing else; the next short read keeps them and asks again',async function(){
    [a]=await browsers(1);all=a.ids();rewrite(short);await a.read();await a.save();var rev=file().rev;a.press('KEEP THEM');var at=a.line(),same=a.ids()===all;await a.save();await a.open();await a.save();var after=a.line(),wrote=file().rev-rev;
    rewrite(short);await a.read();await a.save();return at===''&&same&&after===''&&!wrote&&a.line()===LINE(6)&&a.ids()===all&&ids(file())===all||[at,same,after,wrote,a.line()].join(' / ');
  });

  // --- D: DELETE THEM --------------------------------------------------------------------
  await attempt('D1 DELETE THEM asks once in the page, with the names; NO changes nothing and brings the line back',async function(){
    [a]=await browsers(1);all=a.ids();rewrite(short);await a.read();await a.save();a.page.confirms.length=0;a.press('DELETE THEM');await a.save();var q=a.line();a.press('NO, GO BACK');await a.save();
    return q===ASK(CARDS.concat(['Person "Person p1"','Person "Person p2"','Person "Person p3"']))&&!a.page.confirms.length&&a.ids()===all&&ids(file())===all&&a.line()===LINE(6)||q+a.page.confirms.join()+a.line();
  });
  await attempt('D2 a yes takes each out of its list, the browser and the file, marks each deletion and saves once; a deleted person leaves the rooms',async function(){
    a.run('var saves_=0,save_=saveState;saveState=function(){saves_++;return save_();}');a.answer('DELETE THEM');var marks=Object.keys(a.get('syncBase().gone')).sort().join(),n=a.run('saves_');await a.save();
    var got=[a.get('state.comms.length'),a.get('state.network.length'),file().comms.length,file().network.length,JSON.stringify(file().events.map(function(e){return e.met;})),n,a.line()].join(' ');
    if(marks!=='comms:k2,comms:k3,comms:k4,network:p1,network:p2,network:p3')return 'marked: '+marks;
    await a.open();await a.save();return got==='1 0 1 0 [[],[]] 1 '&&a.get('state.comms.length+state.network.length')===1&&a.line()===''||got;
  });
  await attempt('D3 the count and the question name only what is still in the page',async function(){
    [a]=await browsers(1);rewrite(short);await a.read();await a.save();a.run(DELETE.comms.replace('#','k2'));a.run(DELETE.network.replace('#','p1'));await a.save();var at=a.line();
    a.press('DELETE THEM');var q=a.line();a.press('YES');await a.save();return at===LINE(4)&&!/k2|p1/.test(q)&&/k3/.test(q)&&file().comms.length+file().network.length===1||at+' / '+q;
  });
  await attempt('D4 deleted rooms, artifacts, calls and hosts go too, and the people lose those rooms',async function(){
    [a]=await browsers(1);rewrite(function(s){s.events=[];s.artifacts=[];s.calls=[];s.blockedHosts=[];});await a.read();await a.save();var at=a.line();a.answer('DELETE THEM');await a.save();
    var f=file(),n=[f.events,f.artifacts,f.calls,f.blockedHosts].map(function(l){return l.length;}).join(),met=f.network.map(function(p){return p.metAt.length;}).join();return at===LINE(7)&&n==='0,0,0,0'&&met==='0,0,0'||[at,n,met].join(' / ');
  });
  await attempt('D5 what DELETE THEM let go is remembered here, and never kept a second time',async function(){
    [a]=await browsers(1);var was=file();rewrite(short);await a.read();await a.save();a.answer('DELETE THEM');await a.save();
    var t=JSON.parse(a.storage.get(GO)).sort().join();if(t!=='comms:k2,comms:k3,comms:k4,network:p1,network:p2,network:p3')return 'remembered '+t;
    rewrite(function(s){s.comms=was.comms;s.network=was.network;});await a.read();if(a.get('state.comms.length')!==4)return 'they did not come in';await a.open();rewrite(short);await a.read();await a.save();
    return a.get('state.comms.length+state.network.length')===1&&file().comms.length===1&&a.line()===''||a.ids()+a.line();
  });

  // --- T: two tabs of one browser ----------------------------------------------------------
  for(var first of ['KEEP THEM','DELETE THEM'])for(var then of ['KEEP THEM','DELETE THEM'])await (async function(first,then){
    await attempt('T1 '+first+' in one tab, then '+then+' on the old line in the other: the first answer stands',async function(){
      [a]=await browsers(1);all=a.ids();b=browser(a.storage);await b.open();await b.save();await a.read();rewrite(short);await a.read();await a.save();await b.read();await b.save();
      if(a.line()!==LINE(6)||b.line()!==LINE(6))return 'the lines: '+a.line()+' / '+b.line();
      a.answer(first);b.answer(then);await a.save();await b.save();await a.read();await b.read();await a.open();await b.open();await a.save();await b.save();
      var want=first==='KEEP THEM'?all:ids(file()),n=file().comms.length+file().network.length;
      return n===(first==='KEEP THEM'?7:1)&&[a.ids(),b.ids(),ids(file())].every(function(x){return x===want;})&&a.line()+b.line()===''||[n,a.ids(),b.ids(),a.line(),b.line()].join('  ');
    });
  })(first,then);

  // A second short file while the first question is up: KEEP THEM takes away only what its line stood for.
  var more=function(s){s.network=[];},three=function(s){s.comms=s.comms.slice(0,1);};
  for(var saved of [false,true])await (async function(saved){
    await attempt('T2 KEEP THEM on a line about three, after the other tab '+(saved?'saved':'read')+' a second short file: the next three are still asked about, in both tabs',async function(){
      [a]=await browsers(1);all=a.ids();b=browser(a.storage);await b.open();await b.save();await a.read();await a.save();rewrite(three);await a.read();await a.save();await b.read();await b.save();
      rewrite(more);await b.read();if(saved)await b.save();if(a.line()!==LINE(3)||b.line()!==LINE(6))return 'the lines: '+a.line()+' / '+b.line();
      a.press('KEEP THEM');var at=a.line();await a.save();await b.save();await a.read();await b.read();var up=[at,a.line(),b.line()];
      if(!up.every(function(x){return x===LINE(3);}))return 'after the answer, the lines: '+JSON.stringify(up);a.press('KEEP THEM');await a.save();await b.read();await b.save();
      return a.line()+b.line()===''&&[a.ids(),b.ids(),ids(file())].every(function(x){return x===all;})||[a.line(),b.line(),a.ids(),b.ids(),ids(file())].join(' / ');
    });
  })(saved);
  await attempt('T3 the other tab kept three cards this one has not read, and OK on another line draws the box again: KEEP THEM leaves their question',async function(){
    [a]=await browsers(1);b=browser(a.storage);await b.open();await b.save();await a.read();await a.save();rewrite(three);await a.read();a.run("tellMerge('Another line.')");await a.save();await b.read();await b.save();
    ['One','Two','Three'].forEach(function(t){b.run('openCommModal()');b.type('k-title',t);b.run('closeCommModal()');});await b.save();all=b.ids();
    rewrite(function(s){s.comms=s.comms.filter(function(c){return /^k/.test(c.id);});});await b.read();await b.save();a.press('OK');var up=[a.line(),b.line()];a.press('KEEP THEM');await b.save();await b.read();await a.read();up.push(a.line(),b.line());
    return up.join()===[LINE(3),LINE(6),LINE(3),LINE(3)].join()&&[a.ids(),b.ids(),ids(file())].every(function(x){return x===all;})||JSON.stringify(up);
  });

  // The question stands in the page, so this tab still sees what the other one stores (v0.23.20).
  var stands=async function(){
    [a]=await browsers(1);all=a.ids();b=browser(a.storage);await b.open();await b.save();await a.read();await a.save();rewrite(three);await a.read();await a.save();await b.read();await b.save();a.press('DELETE THEM');return a.line()+b.line()===ASK(CARDS)+LINE(3);
  };
  await attempt('T4 DELETE THEM\'s question about three stands while the other tab keeps three more: YES deletes the ones it named, and the rest are asked about in both tabs, a second press of a double answering nothing',async function(){
    if(!await stands())return 'no question: '+a.line()+b.line();rewrite(more);await b.read();await b.save();await a.save();var q=a.line();a.press('YES');a.page.el('merge-asks').querySelectorAll('button')[0].dispatchEvent({type:'click',bubbles:true,detail:2});var at=a.line();await a.save();await b.read();await b.save();await a.read();
    return q===ASK(CARDS)&&at===LINE(3)&&a.line()+b.line()===LINE(3)+LINE(3)&&file().comms.length===1&&file().network.length===3||[q,at,a.line(),b.line(),ids(file())].join(' / ');
  });
  for(var drawn of [false,true])await (async function(drawn){
    await attempt('T5 KEEP THEM in the other tab while the question stands: '+(drawn?'the question goes':'a YES deletes nothing')+', and the next short file gets the line, not the question',async function(){
      if(!await stands())return 'no question: '+a.line()+b.line();b.press('KEEP THEM');if(drawn)a.run('saveState()');else a.press('YES');var at=a.line();await a.save();await b.save();await a.read();await b.read();
      var up=at+a.line()+b.line(),kept=[a.ids(),b.ids(),ids(file())].every(function(x){return x===all;});rewrite(three);await a.read();
      return up===''&&kept&&a.line()===LINE(3)||[at,up,kept,a.line()].join(' / ');
    });
  })(drawn);
  for(var how of ['a backup is imported','it is renamed here','it is renamed in the file'])await (async function(how){
    await attempt('T7 a named card has another name when '+how+' while the question stands: the question names it as it now is',async function(){
      [a]=await browsers(1);rewrite(three);await a.read();await a.save();a.press('DELETE THEM');var to=function(s){s.comms.find(function(c){return c.id==='k2';}).title='Another name';return s;};
      if(how==='a backup is imported')a.page.pick('import-file',JSON.stringify(to(start())));else if(how==='it is renamed here')a.run("state.comms.find(function(c){return c.id==='k2';}).title='Another name';saveState()");
      else{rewrite(function(s){to(s).comms.find(function(c){return c.id==='k2';}).updatedAt=new Date().toISOString();});await a.read();}
      await a.quiet();return a.line()===ASK(['Card "Another name"'].concat(CARDS.slice(1)))||a.line()+' held: '+a.run("state.comms.map(function(c){return c.title;}).join()");
    });
  })(how);
  // Both lines set their buttons in one fixed-width font, so as many letters is as wide.
  await attempt('T6 a double press on DELETE THEM deletes nothing: NO, GO BACK stands there and is as wide, and YES is no wider than KEEP THEM',async function(){
    [a]=await browsers(1);all=a.ids();rewrite(short);await a.read();await a.save();var row=function(){return a.page.el('merge-asks').querySelectorAll('button');},was=row(),now;was[1].click();now=row();now[1].click();await a.save();
    was=was.concat(now).map(function(x){return x.textContent;});return was.join()==='KEEP THEM,DELETE THEM,YES,NO, GO BACK'&&was[3].length>=was[1].length&&was[2].length<=was[0].length&&a.ids()===all&&ids(file())===all&&a.line()===LINE(6)||was+a.line();
  });

  // --- B: two browsers ----------------------------------------------------------------------
  var settle=async function(){for(var i=0;i<4;i++){await a.read();await a.save();await b.read();await b.save();}};
  await attempt('B1 DELETE THEM in one browser: the other still holds them, puts them back and asks; DELETE THEM there ends it, everywhere',async function(){
    [a,b]=await browsers(2);all=a.ids();rewrite(short);await a.read();await a.save();a.answer('DELETE THEM');await a.save();if(file().comms.length!==1)return 'the first browser did not delete';
    await settle();var mid=[a.ids()===all,b.ids()===all,ids(file())===all,a.line()===''?'':'a line in the first',b.line()].join();b.answer('DELETE THEM');await b.save();await settle();var rev=file().rev;await settle();
    return mid==='true,true,true,,'+LINE(6)&&[a,b].every(function(p){return p.get('state.comms.length+state.network.length')===1&&p.line()==='';})&&file().comms.length===1&&file().rev===rev||mid+' then '+[a.ids(),b.ids(),a.line(),b.line(),file().rev-rev].join('  ');
  });
  await attempt('B2 KEEP THEM in the other browser instead: both keep them, and nothing goes round',async function(){
    [a,b]=await browsers(2);all=a.ids();rewrite(short);await a.read();await a.save();a.answer('DELETE THEM');await a.save();await settle();b.press('KEEP THEM');await settle();var rev=file().rev;await settle();
    return a.ids()===all&&b.ids()===all&&ids(file())===all&&a.line()+b.line()===''&&file().rev===rev||[a.ids(),b.ids(),a.line(),b.line(),file().rev-rev].join('  ');
  });

  // --- M: a wipe, told from a broken file by its mark (v0.23.17) ----------------------------------
  var STAMP=/^\d{4}-\d\d-\d\dT[\d:.]+Z$/,none='|||||';
  await attempt('M1 WIPE ALL DATA in one browser: the other lets its old records go and says how many; both and the file stay empty, with no line',async function(){
    [a,b]=await browsers(2);var n=b.run('Object.keys(allStateIds()).length');a.run('wipeAll()');await a.save();b.page.toasts.length=0;await b.read();var said=b.page.toasts.join();await settle();
    var got=[a.ids(),b.ids(),ids(file()),a.stored(KEY),b.stored(KEY)];return got.every(function(x){return x===none;})&&a.line()+b.line()===''&&said.indexOf(n+' RECORDS DROPPED')>=0&&STAMP.test(file().wipedAt)||got.join('  ')+' '+b.line()+' said: '+said;
  });
  await attempt('M2 a wipe in one tab, a new card made and saved in the other, and then a second browser opens with its old copy: the old records stay gone, the new card is everywhere',async function(){
    [a,b]=await browsers(2);var tab=browser(a.storage);await tab.open();await tab.save();a.run('wipeAll()');await a.save();
    tab.run('openCommModal()');tab.type('k-title','Made after the wipe');tab.run('closeCommModal()');await tab.save();var id=file().comms.map(function(c){return c.id;}).join();
    await b.open();await b.save();await settle();await tab.read();var got=[a.ids(),tab.ids(),b.ids(),ids(file())];
    return id!==''&&got.every(function(x){return x===id+none;})&&a.line()+b.line()+tab.line()===''&&STAMP.test(file().wipedAt)||'the new card '+id+': '+got.join('  ')+' '+b.line();
  });
  await attempt('M3 the mark is used once: new records, and then a short file with the same mark, an earlier one, none, no date, or one ahead of the clock: kept, and the line asks, each time',async function(){
    [a,b]=await browsers(2);a.run('wipeAll()');await a.save();await b.read();
    ['One','Two','Three','Four'].forEach(function(t){a.run('openCommModal()');a.type('k-title',t);a.run('closeCommModal()');});await a.save();await b.read();await b.save();all=b.ids();
    var mark=file().wipedAt,bad=[];if(!STAMP.test(mark)||file().comms.length!==4||all!==ids(file()))return 'before the short files: '+mark+' '+all;
    var marks={same:mark,earlier:new Date(Date.parse(mark)-60000).toISOString(),none:undefined,'no date':'soon 7',ahead:new Date(Date.now()+3600000).toISOString()};
    for(var k of Object.keys(marks)){
      rewrite(function(s){s.comms=s.comms.slice(0,1);s.wipedAt=marks[k];});if(k==='earlier')await b.open();else await b.read();var at=b.ids();await b.save();
      if(at!==all||ids(file())!==all||b.line()!==LINE(3)||file().wipedAt!==mark)bad.push(k+': '+at+' '+b.line()+' '+file().wipedAt);else b.press('KEEP THEM');
    }
    return !bad.length||bad.join(' / ');
  });
  await attempt('M3 the same in a browser that was never wiped: a word, a number or an instant ahead is no mark',async function(){
    [a]=await browsers(1);all=a.ids();var bad=[];
    for(var m of ['soon 7',7,new Date(Date.now()+3600000).toISOString()]){rewrite(function(s){short(s);s.wipedAt=m;});await a.read();await a.save();if(a.ids()!==all||ids(file())!==all||a.line()!==LINE(6)||'wipedAt' in file())bad.push(m+': '+a.ids()+' '+a.line());else a.press('KEEP THEM');}
    return !bad.length||bad.join(' / ');
  });
  for(var other of ['a second browser','a second tab'])await (async function(other){
    await attempt('M5 '+other+' saves before the wipe reaches the file, and the first has not read it: the wipe still holds',async function(){
      [a,b]=await browsers(2);if(other==='a second tab'){b=browser(a.storage);await b.open();await b.save();}await a.read();
      b.run("openCommModal('k2')");b.type('k-hook','Saved just before');b.run('closeCommModal()');a.run('wipeAll()');await b.save();if(file().comms.length!==4)return 'the other save did not reach the file';
      await a.save();var at=ids(file());await settle();await a.open();await b.open();await settle();
      return [at,a.ids(),b.ids(),ids(file())].every(function(x){return x===none;})&&a.line()+b.line()===''||[at,a.ids(),b.ids(),ids(file())].join('  ');
    });
  })(other);
  await attempt('M4 a later mark on a file that still holds every record: no record changes, and there is no line',async function(){
    [a]=await browsers(1);var was=a.run('JSON.stringify(FILE_LISTS.map(function(l){return state[l];}))'),mark=new Date().toISOString();rewrite(function(s){s.wipedAt=mark;});a.page.toasts.length=0;await a.read();await a.save();
    return a.run('JSON.stringify(FILE_LISTS.map(function(l){return state[l];}))')===was&&a.get('state.wipedAt||null')===mark&&a.line()===''&&!/DROPPED/.test(a.page.toasts.join())||[a.ids(),a.get('state.wipedAt||null'),a.line(),a.page.toasts.join()].join(' ');
  });
  await attempt('M6 a wipe in one browser, then IMPORT JSON in a second that has not read the file since: the backup stands in both and in the file',async function(){
    [a,b]=await browsers(2);all=b.ids();var copy=b.run('JSON.stringify(state)');a.run('wipeAll()');await a.save();b.page.pick('import-file',copy);await b.save();var at=b.ids();await settle();
    return [at,a.ids(),b.ids(),ids(file())].every(function(x){return x===all;})&&a.line()+b.line()===''||[at,a.ids(),b.ids(),ids(file())].join('  ')+' '+b.page.toasts.join();
  });
  for(var off of [false,true])await (async function(off){
    await attempt('M7 a wipe '+(off?'while serve.py is stopped':'whose page closes before its save')+', the book put back by an import in the other browser, and the first opens again: the backup stands',async function(){
      [a,b]=await browsers(2);all=b.ids();var copy=b.run('JSON.stringify(state)'),live=base;a.run('wipeAll()');if(off){base='http://127.0.0.1:1';await a.save();base=live;}
      b.page.pick('import-file',copy);await b.save();await a.open();await a.save();await settle();
      return [a.ids(),b.ids(),ids(file())].every(function(x){return x===all;})&&a.line()+b.line()===''||[a.ids(),b.ids(),ids(file())].join('  ')+' '+b.page.toasts.join();
    });
  })(off);

  // --- R: the browser's room, and a wipe ---------------------------------------------------------
  await attempt('R1 a browser that refuses to store the set: the line is up until the tab closes, and its buttons work',async function(){
    [a]=await browsers(1);all=a.ids();var set=a.storage.set.bind(a.storage);a.storage.set=function(k,v){if(k===LEFT||k===GO)throw new Error('QuotaExceededError');return set(k,v);};
    rewrite(short);await a.read();await a.save();var at=a.line();if(a.storage.has(LEFT))return 'it was stored';a.answer('DELETE THEM');await a.save();var n=file().comms.length;
    var gone=a.line();rewrite(function(s){s.comms=start().comms;s.network=start().network;});await a.read();rewrite(short);await a.read();await a.save();
    return at===LINE(6)&&n===1&&gone===''&&a.line()===''&&file().comms.length===1||[at,n,gone,a.line()].join(' / ');
  });
  await attempt('R2 WIPE ALL DATA clears both sets',async function(){
    [a]=await browsers(1);rewrite(short);await a.read();await a.save();a.answer('DELETE THEM');await a.save();rewrite(function(s){s.events=[];s.calls=[];});await a.read();await a.save();if(!a.storage.has(LEFT)||!a.storage.has(GO))return 'nothing to clear: '+Array.from(a.storage.keys()).join();
    a.run('wipeAll()');return !a.storage.has(LEFT)&&!a.storage.has(GO)&&a.line()===''&&a.run('leftOut().length+letGo().length')===0||Array.from(a.storage.keys()).join();
  });

  console.log('');
  console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
  if(failures)process.exitCode=1;
})().catch(function(e){console.log('FAIL  the check itself: '+e.stack);process.exitCode=1;}).then(function(){if(child)child.kill();fs.rmSync(dir,{recursive:true,force:true});});
