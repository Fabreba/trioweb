'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {spawnSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const {tmpdir} = require('node:os');
const {pathToFileURL} = require('node:url');
const {Game, DEFAULT_RULES} = require('../server/game');

// Usa o cliente real e estados do motor, com um transporte em memória.
function exercise(room, visits) {
  const $ = selector => document.querySelector(selector);
  const check = (condition, message) => { if (!condition) throw Error(message); };
  const fits = el => el.scrollWidth <= el.clientWidth + 1;
  const errors = [];
  window.onerror = message => errors.push(message);
  window.runChecks = async () => {
    try {
      check(fits(document.documentElement) && fits($('.ticket')), 'largura da abertura');
      $('#existingRoom').click();
      check(!$('#joinForm').hidden && fits($('.ticket')), 'entrada com código');
      $('#newRoom').click();
      $('#name').value = 'Lia';
      $('#createForm').requestSubmit();
      await new Promise(resolve => setTimeout(resolve,20));
      check(window.sent.rules.monkey && window.sent.rules.macaw && window.sent.rules.jaguar, 'criação');
      window.handlers.room(room);
      check($('#lobbyRules [data-event=macaw]'), 'eventos na sala');
      if (innerWidth <= 860) $('#menuToggle').click();
      $('#eventBtn').click();
      check($('#events').open && fits($('#events')), 'largura do painel');
      $('#eventList [data-event=monkey]').click();
      check(window.sent.key === 'monkey' && window.sent.value === false, 'controle do anfitrião');
      const chance = $('#eventList [data-event=macawChance]');
      chance.value = '65';
      chance.dispatchEvent(new Event('input',{bubbles:true}));
      check(chance.nextElementSibling.textContent === '65%','prévia da chance');
      chance.dispatchEvent(new Event('change',{bubbles:true}));
      check(window.sent.key === 'macawChance' && window.sent.value === 65,'chance da arara');
      const setMode = (key,value) => {
        const mode = $('#eventList [data-event='+key+']');
        mode.value = String(value);
        mode.dispatchEvent(new Event('change',{bubbles:true}));
        check(window.sent.key === key && window.sent.value === value,'modo '+key);
      };
      setMode('macawRandom',false);
      setMode('windRandom',true);
      check(window.sent.key === 'windRandom' && window.sent.value === true,'modo da ventania');
      const custom = {...room.rules,windRandom:true,windChance:90,monkeyChance:90,macawRandom:false};
      window.handlers.room({...room,rules:custom});
      check($('#eventList [data-event=windChance]').value === '90' && fits($('#events')), 'chance da ventania');
      const every = $('#eventList [data-event=macawEvery]');
      every.value = '5';
      every.dispatchEvent(new Event('change',{bubbles:true}));
      check(window.sent.key === 'macawEvery' && window.sent.value === 5,'intervalo da arara');
      check($('.odds-summary').textContent.includes('proporcionais'),'ajuste proporcional');
      window.handlers.room({...room,rules:custom,hostId:'p0'});
      check($('#eventList [data-event=windChance]').disabled,'somente anfitrião');
      $('#events').close();
      for (const [before, after, completed] of visits) {
        window.handlers.room({...room, game:before});
        const frame = {...room,game:after,scene:{kind:after.visit.kind,duration:2400,remaining:2400}};
        window.handlers.room(frame);
        const stage = $('.wild-scene');
        check(stage && $('#game').inert && fits($('.wild-caption')), 'cena '+after.visit.kind);
        check($('.wild-caption').getBoundingClientRect().bottom <= innerHeight, 'legenda cortada');
        window.handlers.room({...frame,chat:[{sys:true,text:'oi'}]});
        check(stage === $('.wild-scene'), 'reiniciou com o chat');
        window.handlers.room({...room, game:after});
        check(!$('.wild-scene') && !$('#game').inert, 'mesa não liberada');
        const box = $('.visit');
        check(box && fits(box) && fits($('.game')), 'aviso '+after.visit.kind);
        const rect = $('.seat.me').getBoundingClientRect();
        check(rect.bottom <= innerHeight+1 && rect.height > 0, 'mão visível');
        if (after.visit.kind === 'macaw') check($('.visit svg') && box.textContent.includes(after.visit.hint), 'pista');
        if (after.visit.kind === 'jaguar') {
          check($('.mine [data-act^=swap]') && !$('.received'), 'escolha secreta');
          window.handlers.room({...room,game:completed});
        }
        if (after.visit.kind !== 'macaw') {
          const x = completed.exchange;
          check($('.mine .received')?.dataset.cid === String(x.cardId),'identidade da carta recebida');
          check(!$('.opp .received') && $('.swap-note').textContent === 'Saiu '+x.sent+' · Entrou '+x.received,'aviso da troca');
          check(fits($('.game')), 'largura após troca');
        }
      }
      check(!errors.length,errors.join(', '));
      parent.document.body.textContent = 'visitas-ok';
    } catch (e) { parent.document.body.textContent = 'falha: ' + e.message; }
  };
}

test('abertura e visitas no Chrome em celular e desktop', {timeout:45000}, t => {
  const chrome = ['google-chrome','chromium','chromium-browser'].find(bin =>
    spawnSync(bin,['--version'],{timeout:2000}).status === 0);
  if (!chrome) return t.skip('Chrome indisponível');
  const dir = fs.mkdtempSync(path.join(tmpdir(),'trio-visitas-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  const players = ['Lia','Caio','Beto'].map((name,i)=>({id:'p'+i,name,online:true}));
  const room = {players,hostId:'p1',you:'p1',chat:[],spectators:[],ranking:[],code:'ARARA',
    rules:{...DEFAULT_RULES,macaw:true,monkey:true,jaguar:true},dealPreview:{ok:true,hand:9,middle:9}};
  const visits = ['macaw','monkey','jaguar'].map(kind => {
    const g = new Game(players,{[kind]:true},()=>0);
    const before = g.viewFor(room.you);
    g.forfeitTurn();
    const after = g.viewFor(room.you);
    if (g.friends) g.finishFriends();
    return [before,after,g.viewFor(room.you)];
  });
  const assets = path.join(__dirname,'../public');
  for (const file of ['app.js','fx.js','style.css','fauna.svg','bird.svg','back.svg','grove.svg'])
    fs.copyFileSync(path.join(assets,file),path.join(dir,file));
  const stub = `<script>
    history.replaceState = () => {};
    window.handlers = {};
    function io(){return {connected:true,timeout(){return this},on:(key,fn)=>window.handlers[key]=fn,
      emit(key,data,cb){window.sent=data;cb(null,{ok:true,code:'ARARA',playerId:'p1',token:'demo'})}}}
    (${exercise})(${JSON.stringify(room)},${JSON.stringify(visits)});
    window.addEventListener('load',window.runChecks);
    </script>`;
  const html = fs.readFileSync(path.join(assets,'index.html'),'utf8')
    .replace('<script src="/socket.io/socket.io.js"></script>',()=>stub)
    .replaceAll('src="/','src="').replaceAll('href="/','href="');
  const file = path.join(dir,'index.html');
  for(const size of ['320,568','390,844','1366,840']){
    const [w,h] = size.split(',');
    const source = html.replaceAll('&','&amp;').replaceAll('"','&quot;');
    fs.writeFileSync(file,`<body><iframe width="${w}" height="${h}" srcdoc="${source}"></iframe></body>`);
    const run = spawnSync(chrome,['--headless','--disable-gpu','--no-first-run',
      '--user-data-dir='+path.join(dir,size),'--window-size='+size,'--virtual-time-budget=2500',
      '--dump-dom',pathToFileURL(file).href],{encoding:'utf8',timeout:12000});
    assert.equal(run.status,0,run.stderr?.slice(-400));
    const result = run.stdout.match(/<body[^>]*>([^<]*)/i)?.[1]?.trim();
    assert.equal(result,'visitas-ok',size+' '+result);
  }
});
