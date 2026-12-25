// error_text_check.js: AN ERROR IS SHOWN AND KEPT WITHOUT THE KEY (infrabot
// v0.23.11). Whatever a provider's error says, the page, the browser's
// console, the history, the transcript, the copied text and the exports carry
// it without the key, and the person still reads what went wrong.
//
// Runs the whole page through tests/page_stub.js with a stand-in for the model
// provider. The key is invented for this file and has no provider's shape; the
// errors are invented too. No real request.
//
// Run from the repo root:   node tests/error_text_check.js
// Optional first argument: a path to a different infrabot.html to measure.
// Exit 0 on pass; exit 1 on any failure.

var stub=require('./page_stub.js');
var html=require('fs').readFileSync(process.argv[2]||require('path').join(__dirname,'..','infrabot.html'),'utf8');
var KEY='Jw5_Kq7Zp2Wm9Xv4Rt6Yb3Nc8Ld5Tf1',TYPED='Bd3_Hs4Gj8Qw2Ex6Uz9Mk3Pf7Va1Rn6';
var failures=0,checks=0;
async function attempt(name,fn){
  var r;try{r=await fn();}catch(e){r=String(e&&e.stack||e);}
  checks++;if(r!==true)failures++;
  console.log((r===true?'PASS  ':'FAIL  ')+name+(r===true?'':'  ['+String(r).slice(0,300)+']'));
}
async function quiet(){for(var i=0;i<30;i++)await new Promise(function(r){setImmediate(r);});}
var b64=function(s){return Buffer.from(s).toString('base64');},each=function(s,f){return s.split('').map(f).join('');},hex=function(c){return c.charCodeAt(0).toString(16).padStart(2,'0');};
// How an error may repeat a key: [name, the key as it stands in the message]
var WAYS=[['whole',function(k){return k;}],['after Bearer',function(k){return 'Bearer '+k;}],['cut in two by a line end',function(k){return k.slice(0,17)+'\n'+k.slice(17);}],['cut in two, words between',function(k){return k.slice(0,15)+' and then '+k.slice(15);}],
  ['its middle starred out',function(k){return k.slice(0,11)+'********'+k.slice(-9);}],['in other case',function(k){return k.toUpperCase();}],['in base64',b64],['in base64 with a word before it',function(k){return b64('Bearer '+k);}],['in base64 for an address',function(k){return b64('x:'+k).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}],
  ['in hex',function(k){return each(k,hex);}],['for an address, each letter',function(k){return each(k,function(c){return '%'+hex(c).toUpperCase();});}],['as \\u escapes',function(k){return each(k,function(c){return '\\u00'+hex(c);});}],['as page entities',function(k){return each(k,function(c){return '&#'+c.charCodeAt(0)+';';});}],
  ['letter by letter',function(k){return k.split('').join(' ');}],['in fives',function(k){return k.match(/.{1,5}/g).join('-');}],['backwards',function(k){return k.split('').reverse().join('');}],
  ['as a list of byte numbers',function(k){return JSON.stringify(Buffer.from(k));}],['as numbered bytes',function(k){return JSON.stringify(new Uint8Array(Buffer.from(k)));}],['as bytes in hex, one by one',function(k){return each(k,function(c){return '0x'+hex(c)+', ';});}]];
// Every place text can end up, read back through every way above.
function pieces(k){var out=[];for(var i=0;i+7<=k.length;i++)out.push(k.slice(i,i+7).toLowerCase());return out;}
function found(text,key){
  var t=String(text),forms=[t];
  forms.push(t.replace(/%([0-9a-f]{2})/gi,function(_,h){return String.fromCharCode(parseInt(h,16));}),t.replace(/\\+u00([0-9a-f]{2})/gi,function(_,h){return String.fromCharCode(parseInt(h,16));}),t.replace(/&(?:amp;)?#(\d+);/g,function(_,n){return String.fromCharCode(+n);}),t.split('').reverse().join(''),t.replace(/[^A-Za-z0-9_]/g,''),t.replace(/[^A-Za-z0-9]/g,''));
  (t.match(/[0-9a-f]{14,}/gi)||[]).forEach(function(h){forms.push(Buffer.from(h,'hex').toString('latin1'),Buffer.from(h.slice(1),'hex').toString('latin1'));});
  (t.match(/[A-Za-z0-9+\/_-]{10,}/g)||[]).forEach(function(b){for(var i=0;i<4;i++)forms.push(Buffer.from(b.slice(i),'base64').toString('latin1'));});
  forms.push((t.replace(/\\*"\d+\\*"\s*:/g,'').match(/0x[0-9a-f]{2}|\d+/gi)||[]).map(function(n){return +n>31&&+n<127?String.fromCharCode(+n):'';}).join(''));
  var p=pieces(key).concat(pieces(key.replace(/_/g,'')));
  for(var i=0;i<forms.length;i++){var f=forms[i].toLowerCase();for(var j=0;j<p.length;j++)if(f.indexOf(p[j])>=0)return p[j];}
  return '';
}
function places(p){
  p.run("var out_=[];Blob=function(parts){out_.push(parts.join(''));};URL={createObjectURL:function(){return '';},revokeObjectURL:function(){}};exportAll();exportState();downloadCouncilTranscript();openMemInspector('a');openFullscreen('a')");
  p.run("copyResponseAtIndex('a',0,null)");
  var kept={};p.storage.forEach(function(v,k){if(!/state_v01|state_backup/.test(k))kept[k]=v;});
  return {'the page':p.body.textContent,'the page as drawn':['resp-body-a','resp-status-a','fs-body','mem-body','groq-status','toast'].map(function(id){return p.el(id).innerHTML+' '+p.el(id).textContent;}).join(' '),'the console':p.warnings.join('\n'),'a toast':p.toasts.join('\n'),
    'the history':p.run('JSON.stringify(state.councilHistory)'),'the stored book, its key field aside':p.run("JSON.stringify(Object.assign({},JSON.parse(localStorage.getItem(STATE_KEY)),{groqKey:''}))"),'the rest of the store':JSON.stringify(kept),
    'the transcript':p.run('councilTranscriptText()'),'an export':p.run("out_.join('\\n')"),'the copied text':p.copied||''};
}
// The settings line shows a saved key's first seven characters on purpose, so
// the person can tell which key is in; that line is no error and is set aside.
function nowhere(p,key){var w=places(p),bad=Object.keys(w).filter(function(k){return found(String(w[k]).split('Key saved · '+key.slice(0,7)+'…').join(''),key);});return bad.length?bad.map(function(k){return k+' ('+found(w[k],key)+')';}).join(', '):'';}
function provider(status,body){
  return {fetch:function(url,o){
    if(/\/models$/.test(url))return Promise.resolve({ok:false,status:status,headers:{get:function(){return null;}},text:function(){return Promise.resolve(body);},json:function(){return Promise.reject(new Error(body));}});
    if(status==='down')return Promise.reject(new TypeError(body));
    var a={ok:status===200,status:status,headers:{get:function(){return null;}},text:function(){return Promise.resolve(body);},json:function(){return Promise.reject(new SyntaxError('Unexpected token in '+body));}};a.clone=function(){return a;};return Promise.resolve(a);
  }};
}
async function fired(status,body){
  var b=stub.book();b.councilHistory={};b.groqKey=KEY;var m=new Map();m.set('earthinfra_state_v01',JSON.stringify(b));
  var p=stub.open(html,{storage:m,fetch:provider(status,body).fetch,noDots:true});p.run('buildMap=renderMapPins');await quiet();
  p.run("openCouncil('comm','k1')");p.el('council-prompt').value='A question';p.run("fireSlot('a')");await quiet();return p;
}
function reply(p){return JSON.parse(p.run("JSON.stringify(state.councilHistory['comm:k1'][0].responses[0])"));}

(async function(){
  // What the person still reads, for each kind.
  var READS={400:/Groq error \(400\)/,401:/auth error \(401\)[^]*check the API key/i,429:/Groq 429/,500:/server error \(500\)/i};
  for(var status of [400,401,429,500])await (async function(status){
    for(var w of WAYS)await (async function(w){
      await attempt('E'+status+' the key '+w[0]+': found nowhere, and the person reads what went wrong',async function(){
        var said='The request was refused for '+w[1](KEY)+' today.',body=JSON.stringify({error:{message:said,type:'invented_error',code:w[1](KEY)}});
        var p=await fired(status,body),r=reply(p),at=nowhere(p,KEY);
        return at?'in '+at:r.error===true&&READS[status].test(r.text)&&r.text.length<900||r.text;
      });
    })(w);
  })(status);
  await attempt('T1 a rate limit\'s own words are kept around the place where the key stood',async function(){
    var t=reply(await fired(429,JSON.stringify({error:{message:'Rate limit reached for key '+KEY+' in organization org_invented1: Limit 8000, Used 7000. Please try again in 700s.',type:'tokens'}}))).text;
    return /Rate limit reached for key \[key\] in organization org_\[masked\]: Limit 8000, Used 7000\. Please try again in 700s\./.test(t)&&/type: tokens/.test(t)||t;
  });
  await attempt('T2 an error with no key in it is word for word what it was',async function(){
    var p=await fired(500,'A plain body, with an address https://example.com/a?b=c%20d and numbers 1234567890abcdef.');
    return p.warnings.join('\n').indexOf('A plain body, with an address https://example.com/a?b=c%20d and numbers 1234567890abcdef.')>0||p.warnings.join('\n');
  });
  for(var long of [['backslashes','\\'],['backslashes, each with a u','\\u'],['percent signs','%'],['a percent sign and 25s','25','%'],['ampersands','&'],['an ampersand and amps','amp;','&'],['zeros in an entity','0','&#'],['zeros in a hex entity','0','&#x'],['digits','1'],['quotes and digits','"1'],['blanks after the wait',' ','try again in'],['digits after the wait','1','try again in '],['org ids','org_']])await (async function(l){
    await attempt('S1 sixty thousand signs of '+l[0]+': the error is read at once',async function(){
      var body=(l[2]||'')+l[1].repeat(Math.ceil(60000/l[1].length))+'!',t0=Date.now(),p=await fired(429,body),all=Date.now()-t0;
      t0=Date.now();await fired(429,'short');return all-(Date.now()-t0)<700&&reply(p).error===true||all+' ms';
    });
  })(long);
  await attempt('N1 an answer that is not whole, and no answer at all: the same',async function(){
    var p=await fired(200,'half '+KEY),a=nowhere(p,KEY),t=reply(p).text;p=await fired('down','Failed: Bearer '+KEY+' is not a header value');var b=nowhere(p,KEY),u=reply(p).text;
    return !a&&!b&&/Unexpected token/.test(t)&&/Failed/.test(u)||[a,b,t,u].join(' / ');
  });
  await attempt('N2 a key typed in the settings and refused, repeated by the browser\'s own error: not shown',async function(){
    var b=stub.book();b.councilHistory={};var m=new Map();m.set('earthinfra_state_v01',JSON.stringify(b));var p=stub.open(html,{storage:m,fetch:provider('down','fetch: Bearer '+TYPED+' is an invalid header value.').fetch,noDots:true});await quiet();
    p.el('groq-key-input').value=TYPED;p.run('saveGroqKey()');await quiet();var t=p.el('groq-status').textContent;return !found(t,TYPED)&&!found(p.warnings.join(),TYPED)&&/Network error/.test(t)&&/invalid header value/.test(t)||t;
  });
  await attempt('N3 the key changed while the answer was out: the one the request used is taken out too',async function(){
    var go,b=stub.book();b.councilHistory={};b.groqKey=KEY;var m=new Map();m.set('earthinfra_state_v01',JSON.stringify(b)),body=JSON.stringify({error:{message:'Not for '+KEY+' nor '+TYPED}});
    var p=stub.open(html,{storage:m,noDots:true,fetch:function(url){if(/models$/.test(url))return Promise.reject(new Error('x'));return new Promise(function(r){go=function(){var a={ok:false,status:429,headers:{get:function(){return null;}},text:function(){return Promise.resolve(body);}};a.clone=function(){return a;};r(a);};});}});
    await quiet();p.run("openCouncil('comm','k1')");p.el('council-prompt').value='Q';p.run("fireSlot('a')");await quiet();p.run('state.groqKey='+JSON.stringify(TYPED));go();await quiet();
    return !nowhere(p,KEY)&&!nowhere(p,TYPED)||nowhere(p,KEY)+' / '+nowhere(p,TYPED);
  });

  console.log('');
  console.log(failures===0?'ALL GREEN: '+checks+' checks':'FAILURES: '+failures+' of '+checks);
  if(failures)process.exitCode=1;
})().catch(function(e){console.log('FAIL  the check itself: '+e.stack);process.exitCode=1;});
