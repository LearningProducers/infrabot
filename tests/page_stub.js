// page_stub.js: the page, run whole under node, for the checks that need it
// to open, draw and answer a click (not a check itself: CI runs *_check.js).
//
// open(html, opts) parses the static body of infrabot.html into a small
// element tree, runs the page's own script against it and fires
// DOMContentLoaded, the way a browser opens the file. Nothing of the page is
// re-implemented here: only the browser around it is. No browser, no request.
//
// opts.storage  a Map standing in for localStorage; pass the same Map again
//               and the second open is a reload
// opts.fetch    a stand-in for fetch; without one the page is served from
//               file:// and every request is refused
// opts.noDots   leave out the map's background dots, the same for every book
//               and half the cost of an open, in a check that opens many
// opts.indexedDB  a stand-in for the browser's second store; without one the
//               page has none
// opts.asking   what goes on elsewhere while a question of the browser stands. The page then reads its store as a tab
//               does: as it was when the question opened, and fresh only once opts.staleFor ms of its timers have fired
// Timers are held, never waited on: runTimers() fires what is due.

var vm=require('vm');
process.on('unhandledRejection',function(){}); // a browser logs a page's rejected promise and goes on
var VOID={area:1,base:1,br:1,col:1,hr:1,img:1,input:1,link:1,meta:1};
var NAMED={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",middot:'·',ldquo:'“',rdquo:'”',nbsp:' ',times:'×'};
function decode(s){
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,function(all,k){
    if(k[0]==='#')return String.fromCodePoint(/^#x/i.test(k)?parseInt(k.slice(2),16):parseInt(k.slice(1),10));
    return NAMED[k]===undefined?all:NAMED[k];
  });
}
// One selector: a list of descendant chains of tag, #id, .class, [attr] and
// [attr="value"]. Anything else throws, as a browser does.
var parsed={}; // each selector read once
function parseSelector(sel){return parsed[sel]||(parsed[sel]=readSelector(sel));}
function readSelector(sel){
  return String(sel).split(',').map(function(chain){
    return chain.trim().split(/\s+(?![^\[]*\])/).map(function(part){
      var rest=part,want=[];
      while(rest){
        var m=/^([a-z][a-z0-9]*)/i.exec(rest);
        if(m&&!want.length){want.push(['tag',m[1].toLowerCase()]);rest=rest.slice(m[0].length);continue;}
        if((m=/^#([\w-]+)/.exec(rest))){want.push(['id',m[1]]);rest=rest.slice(m[0].length);continue;}
        if((m=/^\.([\w-]+)/.exec(rest))){want.push(['class',m[1]]);rest=rest.slice(m[0].length);continue;}
        if((m=/^\[([\w-]+)(?:="([^"\\]*)")?\]/.exec(rest))){want.push(['attr',m[1],m[2]]);rest=rest.slice(m[0].length);continue;}
        throw new SyntaxError('not a valid selector: '+sel);
      }
      return want;
    });
  });
}
function El(tag,doc){this.tag=tag;this.tagName=tag.toUpperCase();this.doc=doc;this.attrs={};this.childNodes=[];this.parentNode=null;this.style={};this.on={};this.raw='';this._value=undefined;this._checked=undefined;}
El.prototype={
  get id(){return this.attrs.id||'';},set id(v){this.attrs.id=String(v);},
  get className(){return this.attrs['class']||'';},set className(v){this.attrs['class']=String(v);},
  get children(){return this.childNodes.filter(function(n){return n instanceof El;});},
  get options(){return this.querySelectorAll('option');},
  get isConnected(){var n=this;while(n.parentNode)n=n.parentNode;return n===this.doc.body;},
  get classList(){
    var el=this,list=function(){return el.className.split(/\s+/).filter(Boolean);};
    var api={contains:function(c){return list().indexOf(c)>=0;},add:function(){[].forEach.call(arguments,function(c){if(!api.contains(c))el.className=list().concat(c).join(' ');});},
      remove:function(){var gone=[].slice.call(arguments);el.className=list().filter(function(c){return gone.indexOf(c)<0;}).join(' ');},
      toggle:function(c,on){var want=on===undefined?!api.contains(c):!!on;if(want)api.add(c);else api.remove(c);return want;}};
    return api;
  },
  get dataset(){
    var el=this,key=function(k){return 'data-'+String(k).replace(/[A-Z]/g,function(c){return '-'+c.toLowerCase();});};
    return new Proxy({},{get:function(_,k){return typeof k==='string'?el.attrs[key(k)]:undefined;},set:function(_,k,v){el.attrs[key(k)]=String(v);return true;}});
  },
  getAttribute:function(k){return this.attrs[k]===undefined?null:this.attrs[k];},
  setAttribute:function(k,v){this.attrs[k]=String(v);},
  get textContent(){return this.childNodes.map(function(n){return n instanceof El?n.textContent:n;}).join('');},
  set textContent(v){this.childNodes=v===''?[]:[String(v)];this.raw='';},
  get innerHTML(){return this.raw;},
  set innerHTML(v){this.raw=String(v);this.childNodes=[];this._value=undefined;parseInto(this,this.raw);},
  get value(){
    if(this.tag==='select'){
      var o=this.options;if(this._value!==undefined)return o.some(function(x){return x.value===this._value;},this)?this._value:'';
      var hit=o.filter(function(x){return x.attrs.selected!==undefined;})[0]||o[0];return hit?hit.value:'';
    }
    if(this.tag==='option')return this._value!==undefined?this._value:this.attrs.value!==undefined?this.attrs.value:this.textContent;
    if(this._value!==undefined)return this._value;
    return this.tag==='textarea'?this.textContent:(this.attrs.value||'');
  },
  set value(v){this._value=v===null||v===undefined?'':String(v);},
  get checked(){return this._checked!==undefined?this._checked:this.attrs.checked!==undefined;},set checked(v){this._checked=!!v;},
  appendChild:function(c){if(c.parentNode)c.parentNode.removeChild(c);this.childNodes.push(c);c.parentNode=this;return c;},
  removeChild:function(c){this.childNodes=this.childNodes.filter(function(n){return n!==c;});c.parentNode=null;return c;},
  matches:function(sel){
    var el=this;
    var one=function(node,want){return node instanceof El&&want.every(function(w){
      if(w[0]==='tag')return node.tag===w[1];if(w[0]==='id')return node.id===w[1];if(w[0]==='class')return node.classList.contains(w[1]);
      return node.attrs[w[1]]!==undefined&&(w[2]===undefined||node.attrs[w[1]]===w[2]);});};
    return parseSelector(sel).some(function(chain){
      var i=chain.length-1;if(!one(el,chain[i]))return false;
      var up=el.parentNode;i--;
      while(i>=0){while(up&&!one(up,chain[i]))up=up.parentNode;if(!up)return false;up=up.parentNode;i--;}
      return true;
    });
  },
  closest:function(sel){var n=this;while(n){if(n.matches(sel))return n;n=n.parentNode;}return null;},
  querySelectorAll:function(sel){parseSelector(sel);var out=[];(function walk(n){n.children.forEach(function(c){if(c.matches(sel))out.push(c);walk(c);});})(this);return out;},
  querySelector:function(sel){return this.querySelectorAll(sel)[0]||null;},
  addEventListener:function(k,f){(this.on[k]=this.on[k]||[]).push(f);},
  dispatchEvent:function(e){
    if(!e.target)e.target=this;
    var stopped=false;e.stopPropagation=function(){stopped=true;};e.preventDefault=e.preventDefault||function(){};
    for(var n=this;n&&!stopped;n=e.bubbles===false?null:n.parentNode){e.currentTarget=n;(n.on[e.type]||[]).slice().forEach(function(f){f.call(n,e);});}
    return true;
  },
  click:function(){this.dispatchEvent({type:'click',bubbles:true,isTrusted:true});},
  focus:function(){},blur:function(){},scrollIntoView:function(){},setSelectionRange:function(){}
};
function parseInto(root,src){
  var at=0,cur=root,low=null;
  var text=function(s){if(s)cur.childNodes.push(decode(s));};
  while(at<src.length){
    var lt=src.indexOf('<',at);
    if(lt<0){text(src.slice(at));break;}
    text(src.slice(at,lt));
    if(src.startsWith('<!--',lt)){var end=src.indexOf('-->',lt);at=end<0?src.length:end+3;continue;}
    var close=/^<\/([a-z][^\s>\/]*)[^>]*>/i.exec(src.slice(lt,lt+200));
    if(close){var t=close[1].toLowerCase(),n=cur;while(n!==root&&n.tag!==t)n=n.parentNode;if(n!==root)cur=n.parentNode;at=lt+close[0].length;continue;}
    var open=/^<([a-z][^\s>\/]*)/i.exec(src.slice(lt,lt+200));
    if(!open){text('<');at=lt+1;continue;}
    var el=new El(open[1].toLowerCase(),root.doc);
    at=lt+open[0].length;
    for(;;){
      var sp=/^[\s\/]*/.exec(src.slice(at,at+400))[0];at+=sp.length;
      if(at>=src.length)break;
      if(src[at]==='>'){at++;break;}
      var name=/^=?[^\s=>\/]*/.exec(src.slice(at,at+400))[0];at+=name.length;
      var eq=/^\s*=\s*/.exec(src.slice(at,at+100)),val='';
      if(eq){
        at+=eq[0].length;var q=src[at];
        if(q==='"'||q==="'"){var e2=src.indexOf(q,at+1);if(e2<0)e2=src.length;val=src.slice(at+1,e2);at=e2+1;}
        else{val=/^[^\s>]*/.exec(src.slice(at))[0];at+=val.length;}
      }
      name=name.toLowerCase();if(el.attrs[name]===undefined)el.attrs[name]=decode(val);
    }
    cur.childNodes.push(el);el.parentNode=cur;
    if(el.tag==='textarea'||el.tag==='style'||el.tag==='script'||el.tag==='title'){
      low=low||src.toLowerCase();var stop=low.indexOf('</'+el.tag,at);if(stop<0)stop=src.length;
      var body=src.slice(at,stop);if(body)el.childNodes.push(el.tag==='textarea'||el.tag==='title'?decode(body):body);
      at=src.indexOf('>',stop)+1||src.length;continue;
    }
    var selfClosed=src[at-2]==='/'&&!!el.closest('svg'); // only drawing elements close themselves
    if(!VOID[el.tag]&&!selfClosed)cur=el;
  }
}

// What the page drew inside an element, without the values: every element's
// tag and its attribute names, in order. A value drawn as text never changes it.
function shape(el){
  return el.children.map(function(c){return '<'+[c.tag].concat(Object.keys(c.attrs)).join(' ')+'>'+shape(c)+'</>';}).join('');
}

function open(html,opts){
  opts=opts||{};
  var scriptOpen=html.indexOf('\n<script>\n'),scriptClose=html.lastIndexOf('\n</script>\n'),bodyOpen=html.indexOf('\n<body>\n');
  if(scriptOpen<0||scriptClose<0||bodyOpen<0)throw new Error('page_stub: the body or script anchors are missing');
  var storage=opts.storage||new Map(),timers=new Map(),lastTimer=0,page={storage:storage,toasts:[],confirms:[],answer:true,warnings:[]};
  var doc={on:{},visibilityState:'visible'};
  doc.body=new El('body',doc);
  parseInto(doc.body,html.slice(bodyOpen+8,scriptOpen));
  var seen={}; // the last element found per id, kept while it is still in the page
  doc.getElementById=function(id){
    var hit=seen[id];if(hit&&hit.attrs.id===id&&hit.isConnected)return hit;
    hit=null;(function walk(n){n.children.some(function(c){if(c.attrs.id===id){hit=c;return true;}walk(c);return !!hit;});})(doc.body);seen[id]=hit;return hit;
  };
  doc.createElement=function(t){return new El(t,doc);};
  doc.querySelector=function(s){return doc.body.querySelector(s);};
  doc.querySelectorAll=function(s){return doc.body.querySelectorAll(s);};
  doc.addEventListener=function(k,f){(doc.on[k]=doc.on[k]||[]).push(f);};
  var timer=function(f,ms){timers.set(++lastTimer,{f:f,ms:ms||0});return lastTimer;};
  var old=null,waited=0; // the store as a waiting tab still sees it
  var stands=function(m){page.confirms.push(String(m));if(opts.asking){old=new Map(storage);waited=0;for(var t=Date.now();Date.now()-t<60;);opts.asking(m);}};
  var said=function(){page.warnings.push([].slice.call(arguments).join(' '));};
  var win={document:doc,console:{log:said,warn:said,error:said},
    localStorage:{getItem:function(k){var s=old||storage;return s.has(k)?s.get(k):null;},setItem:function(k,v){if(old)old.set(k,String(v));storage.set(k,String(v));},removeItem:function(k){if(old)old.delete(k);storage.delete(k);}},
    location:{protocol:opts.fetch?'http:':'file:'},navigator:{clipboard:{writeText:function(t){page.copied=String(t);return Promise.resolve();}}},
    fetch:opts.fetch||function(){return Promise.reject(new Error('no request here'));},
    setTimeout:timer,clearTimeout:function(n){timers.delete(n);},setInterval:function(){return 0;},clearInterval:function(){},requestAnimationFrame:function(){},
    confirm:function(m){stands(m);return page.answer;},prompt:function(m,d){if(opts.asking)stands(m);return d;},performance:performance,addEventListener:function(){},
    FileReader:function(){this.readAsText=function(f){this.onload({target:{result:f.text}});};},
    Event:function(type,o){this.type=type;this.bubbles=!!(o&&o.bubbles);},URL:URL,TextEncoder:TextEncoder,btoa:btoa,Blob:function(parts){this.text=parts.join('');}};
  if(opts.indexedDB)win.indexedDB=opts.indexedDB;
  win.window=win;
  var ctx=vm.createContext(win);
  page.run=function(code){return vm.runInContext(code,ctx);};
  // Every timer held now fires, or only those of ms or less; the rest stay held.
  page.runTimers=function(ms){
    var due=Array.from(timers).filter(function(t){return ms===undefined||t[1].ms<=ms;});
    due.forEach(function(t){if(!timers.delete(t[0]))return;if(old&&(waited+=t[1].ms)>=(opts.staleFor||50))old=null;t[1].f();});
  };
  page.held=function(){return Array.from(timers.values()).map(function(t){return t.ms;});};
  page.el=doc.getElementById;page.body=doc.body;page.shape=shape;
  vm.runInContext(html.slice(scriptOpen+10,scriptClose+1),ctx,{filename:'infrabot.html'});
  if(opts.noDots)page.run('CONTINENT_POLYS.length=0');
  var toast=win.toast;
  win.toast=function(m,k){page.toasts.push(String(m));return toast(m,k);};
  (doc.on.DOMContentLoaded||[]).forEach(function(f){f();});
  // A file picked in one of the page's file inputs.
  page.pick=function(inputId,text){var el=doc.getElementById(inputId);el.files=[{text:text}];el.dispatchEvent({type:'change',bubbles:true});};
  return page;
}

// A full invented book: at least one record in every list the page keeps, one
// in every view that draws cards. tail is added to every ID and tail or text to
// every line a person would type, so a check can ask for awkward characters.
function book(tail,text){
  tail=tail||'';text=text===undefined?tail:text;
  var now=new Date().toISOString(),day=now.slice(0,10);
  var I=function(s){return s+tail;},T=function(s){return s+text;};
  var comm=function(id,status,extra){return Object.assign({id:I(id),title:T('Card '+id),direction:'outbound',channel:'email',target:id+'@example.com'+text,city:'Denver',person:T('Fixture Sample'),company:T('Sample Co '+id),
    hook:T('A hook'),sources:[{claim:T('A claim'),url:'https://example.com/'+id,section:T('para 2'),sentence:''},{claim:T('B claim'),url:'https://example.com/b',section:'',sentence:T('Not in the body')}],
    subject:T('A subject'),body:T('A body.'),trail:'',status:status,sentDate:status==='draft'?'':day,createdAt:now,updatedAt:now,
    history:[{body:T('Before'),timestamp:T('2026-01-01')}],statusHistory:[{status:'draft',timestamp:now},{status:status,timestamp:now}]},extra||{});};
  var person=function(id,tier,extra){return Object.assign({id:I(id),name:T('Person '+id),company:T('Sample Co'),website:'https://example.com/'+id,email:id+'@example.com',channel:T('555-0100'),city:T('Denver'),tz:'America/Denver',
    notes:T('Some notes'),addedAt:now,lastTouchAt:null,touches:[],metAt:[],tier:tier,tierHistory:[{tier:tier,timestamp:now}],updatedAt:now},extra||{});};
  var room=function(id,status){return {id:I(id),title:T('Room '+id),organizer:T('Host '+id),organizerId:T('host:'+id),coHosts:[{name:T('Second host '+id),organizerId:''}],venue:T('Sample Hall'),city:T('Denver'),tz:'America/Denver',start:day+'T12:00',
    url:'https://example.com/room/'+id,cost:T('ten'),status:status,whyThisRoom:T('A reason'),outcome:'none',notes:T('Notes'),met:[I('p2')],createdAt:now,updatedAt:now,statusHistory:[{status:status,timestamp:now}]};};
  var call=function(id,attempts,closedAt){return {id:I(id),company:T('Dial Co '+id),location:T('Denver'),phone:T('555-0101'),website:'https://example.com/call/'+id,door:T('The desk'),hook:T('Why now'),ask:T('Ten minutes'),
    support:[{quote:T('Words'),url:'https://example.com/s',checked:day,unverified:false,answer:T('An answer')},{quote:T('More'),url:'',checked:T('no day'),unverified:true,answer:''}],
    attempts:attempts,closedAt:closedAt||'',followName:'',followChannel:T('ext 2'),contactId:'',notes:T('One note'),status:'queued',createdAt:now,updatedAt:now,statusHistory:[{status:'queued',timestamp:now}]};};
  var artifact=function(id,status){return {id:I(id),title:T('Piece '+id),type:'piece',url:'https://example.com/piece/'+id,forWhom:T('Readers'),whyItEarned:T('It earned it'),delivered:status==='delivered'?day:'',openedCardId:I('k1'),notes:T('Notes'),
    outcome:'none',status:status,created:now,updated:now,statusHistory:[{status:status,timestamp:now}]};};
  var turn=function(n){return {timestamp:T('turn '+n),prompt:T('A prompt'),responses:[{slot:'A',modelLabel:T('MODEL'),model:'openai/gpt-oss-120b',text:T('A reply'),thinking:false,error:false}]};};
  var threads={};threads['comm:'+I('k1')]=[turn(1),turn(2),turn(3),turn(4)];
  return {appVersion:'infrabot-v0.23.2',profile:{name:T('Sam Fixture'),company:T('Fixture Co'),website:'https://example.com',offering:T('Samples'),needing:T('Readers'),homeCity:'Chicago',homeTz:'America/Chicago'},
    worldClocks:[{id:I('w1'),label:T('London'),tz:'Europe/London'}],
    network:[person('p1','contact'),person('p2','acquaintance',{metAt:[{eventId:I('e1'),title:T('Room e1')}]})],
    posts:[{id:I('o1'),title:T('An old post')}],
    comms:[comm('k1','draft'),comm('k2','sent'),comm('k3','scheduled'),comm('k4','ghosted'),comm('k5','replied',{direction:'inbound'})],
    events:[room('e1','candidate'),room('e2','selected'),room('e3','attended'),room('e4','skipped')],
    artifacts:[artifact('a1','planned'),artifact('a2','delivered')],
    calls:[call('c1',[]),call('c2',[{at:now,disposition:'connected',note:T('Spoke')}]),call('c3',[{at:now,disposition:'not interested',note:''}],now)],
    blockedHosts:[{id:I('b1'),name:T('Blocked Collective'),organizerId:T('host:blocked'),blockedAt:now}],
    insights:[{id:I('i1'),title:T('First insight'),note:T('Why it matters'),tags:[T('field')],createdAt:now,updatedAt:now},{id:I('i2'),title:T('Second insight'),note:'',tags:[],createdAt:now,updatedAt:now}],
    customCities:{},models:{a:'openai/gpt-oss-120b',b:'qwen/qwen3.8-27b'},crew:{a:true,b:true},councilHistory:threads,commsView:'drafts'};
}
// Every view, drawn: the page as a person can reach it.
function tour(p){
  p.run("['overview','network','comms','vault'].forEach(switchTab);NETWORK_VIEWS.forEach(setNetworkView);['insights','artifacts'].forEach(setVaultView);"
    +"var was=state.commsView;['reports','archive','pipeline','drafts'].forEach(function(v){state.commsView=v;renderComms();});state.commsView=was;renderComms();"
    +"renderBlockedHosts();renderMapPins();buildStateExport();buildStatusMirror();");
}
// The book as the page, the browser's storage and the screen hold it.
function snap(p){
  return JSON.stringify([p.run('JSON.stringify(state)'),Array.from(p.storage),['clocks-grid','network-body','comms-body','vault-body','stats-grid','map-pins'].map(function(id){return p.el(id).innerHTML;})]);
}
module.exports={open:open,shape:shape,book:book,tour:tour,snap:snap};
