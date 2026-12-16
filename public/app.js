/* TrioWeb - cliente */
(() => {
  'use strict';
  localStorage.removeItem('trioweb.session');
  const socket = io({ transports: ['websocket', 'polling'], reconnectionDelay: 1200,
    reconnectionDelayMax: 15000, randomizationFactor: 0.5 });
  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');

  const S = {
    view: 'home',
    room: null,
    session: JSON.parse(sessionStorage.getItem('trioweb.session') || 'null'),
    name: localStorage.getItem('trioweb.name') || '',
    chatSeen: 0,
    tab: 'chat',
  };

  // ---------- util ----------
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hue = v => [165, 2, 35, 263, 330, 97, 45, 20, 204, 73, 186, 233][(v - 1) % 12];
  function toast(msg, kind = 'err') {
    $toast.textContent = msg;
    $toast.className = `toast ${kind}`;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { $toast.className = 'toast hidden'; }, 2600);
  }
  function emit(ev, data) {
    return new Promise((resolve) => {
      if (!socket.connected) {
        toast('Aguarde a conexão com a sala.');
        return resolve({ok:false});
      }
      socket.timeout(12000).emit(ev, data, (err, res) => {
        if (err) res = {ok:false,error:'Sem resposta. Verifique sua conexão.'};
        if (!res || !res.ok) toast((res && res.error) || 'Erro de conexão');
        resolve(res || { ok: false });
      });
    });
  }
  function setHTML(el, html) {
    if (!el) return;
    if (el._html !== html) {
      const focused = el.contains(document.activeElement) && document.activeElement.dataset.event;
      el.innerHTML = html;
      el._html = html;
      if (focused) el.querySelector(`[data-event="${CSS.escape(focused)}"]`)?.focus({preventScroll:true});
    }
  }
  function saveSession(s) {
    S.session = s;
    if (s) sessionStorage.setItem('trioweb.session', JSON.stringify(s));
    else sessionStorage.removeItem('trioweb.session');
  }
  function linksOf(n, rules) {
    const out = [];
    for (let m = 1; m <= rules.maxNumber; m++) if (m !== n && (m + n === rules.linkTarget || Math.abs(m - n) === rules.linkTarget)) out.push(m);
    return out;
  }

  const fauna = ['Beija-flor','Arara-vermelha','Macaco-de-cheiro','Preguiça','Boto','Jacaré',
    'Tucano','Onça','Harpia','Sucuri','Borboleta','Arara-azul'];

  function cardHTML(v, opts = {}) {
    const { cls = '', action = '', rules, title = '', small = false, cid = null, extra = '' } = opts;
    const attrs = (action ? ` data-act="${esc(action)}" role="button" tabindex="0"` : '') + (cid != null ? ` data-cid="${cid}"` : '') + extra;
    const t = title ? ` title="${esc(title)}"` : '';
    if (v == null) {
      return `<div aria-label="${esc(title || 'Carta virada')}" class="card back ${small ? 'sm' : ''} ${cls}"${attrs}${t}></div>`;
    }
    const links = rules && rules.mode === 'spicy' ? linksOf(v, rules) : [];
    const special = rules && rules.instantWin && v === rules.instantNumber;
    const animal = fauna[v - 1];
    const description = [title, v, animal, special && 'vitória imediata', links.length && 'liga com ' + links.join(', ')].filter(Boolean).join(', ');
    return `<div aria-label="${esc(description)}" class="card face ${small ? 'sm' : ''} ${special ? 'special' : ''} ${cls}" style="--h:${hue(v)}"${attrs}${t}>
      ${animal && !small ? `<i aria-hidden="true" class="animal" style="background-position:${(v-1)*100/11}% 0"></i>` : ''}<span class="num">${v}</span>
      ${links.length && !small ? `<span class="links" title="Ligada com ${links.join(', ')}">⟷ ${links.join('·')}</span>` : ''}
      ${special && !small ? '<span class="star">★</span>' : ''}
    </div>`;
  }

  // ---------- telas ----------
  function preferences() {
    return `<button id="prefsBtn" class="btn sm">Ajustes</button>
      <dialog id="prefs"><form method="dialog">
        <h2>Som e acessibilidade</h2>
        <label><input type="checkbox" id="jazz"> Jazz de fundo</label>
        <label>Volume do jazz<input id="mix" type="range" min="0" max="100" value="${FX.mix}"></label>
        <label><input type="checkbox" id="contrast"> Alto contraste e números maiores</label>
        <label><input type="checkbox" id="still"> Reduzir movimento</label>
        <label><input type="checkbox" id="wind" aria-describedby="windHint"> Efeitos da ventania</label>
        <p class="muted" id="windHint">Controla o som e a animação neste aparelho. O anfitrião define a frequência em Regras da sala.</p>
        <button class="btn primary">Concluir</button>
      </form></dialog>`;
  }

  function bindPreferences() {
    const get = id => document.getElementById(id);
    get('prefsBtn').onclick = () => get('prefs').showModal();
    get('jazz').checked = FX.jazz;
    get('jazz').onchange = e => {
      if (e.target.checked && FX.muted) (get('soundBtn') || get('homeSound')).click();
      FX.setJazz(e.target.checked);
    };
    get('mix').oninput = e => FX.setMix(+e.target.value);
    const wind = get('wind');
    wind.checked = localStorage.getItem('trioweb.wind') !== '0';
    wind.onchange = () => localStorage.setItem('trioweb.wind', Number(wind.checked));
    for (const key of ['contrast','still']) {
      const input = get(key);
      input.checked = localStorage.getItem('trioweb.' + key) === '1';
      document.documentElement.classList.toggle(key, input.checked);
      input.onchange = () => {
        localStorage.setItem('trioweb.' + key, Number(input.checked));
        document.documentElement.classList.toggle(key, input.checked);
      };
    }
  }

  function renderHome() {
    clearScene();
    const params = new URLSearchParams(location.search);
    const code = (params.get('sala') || '').toUpperCase();
    $app.innerHTML = `
    <div class="home">
      <header class="brand">
        <div class="canopy" aria-hidden="true"><div class="fan"><i></i><i></i><i></i></div><div class="flying">${macawArt()}</div></div>
        <div class="eyebrow">MEMÓRIA E DEDUÇÃO · 2 A 6 JOGADORES</div>
        <h1>Trio<span>Web</span></h1>
        <p>Você viu dois setes. Onde foi parar o terceiro?<br>Junte três cartas iguais antes que o macaco mude tudo de lugar.</p>
      </header>
      <section class="ticket" aria-label="Jogar online">
        <h2 id="welcome">Chame a turma</h2>
        <nav aria-label="Sala">
          <button id="newRoom" aria-controls="createForm">Criar sala</button>
          <button id="existingRoom" aria-controls="joinForm">Tenho código</button>
        </nav>
        <label>Seu apelido<input id="name" maxlength="20" value="${esc(S.name)}" placeholder="Como quer ser chamado?" autocomplete="nickname"></label>
        <form id="joinForm">
          <label>Código da sala<input id="joinCode" maxlength="5" value="${esc(code)}" placeholder="ABCDE" autocapitalize="characters" required></label>
          <label>Senha da sala<input id="joinPw" type="password" maxlength="128" placeholder="Se houver" autocomplete="current-password"></label>
          <button class="btn accent">Entrar na sala <span>→</span></button>
        </form>
        <form id="createForm">
          <label class="wild-preset"><input type="checkbox" id="wild" checked><span>Jogar com eventos<small>Arara, macaco, onça e ventania. Você escolhe quais ficam na sala.</small></span></label>
          <label>Senha da sala<input id="createPw" type="password" maxlength="128" placeholder="Opcional" autocomplete="new-password"></label>
          <button class="btn accent">Criar sala <span>→</span></button>
        </form>
        <div class="home-links"><button class="link" id="howBtn">Como jogar</button>${preferences()}<button class="link" id="homeSound"></button></div>
      </section>
      <dialog id="guide"><form method="dialog"><button class="btn sm">Fechar</button></form>${howToHTML()}</dialog>
    </div>`;
    bindPreferences();
    const byId = id => document.getElementById(id);
    function selectRoom(join) {
      byId('joinForm').hidden = !join;
      byId('createForm').hidden = join;
      byId('welcome').textContent = join ? 'Seu lugar à mesa' : 'Chame a turma';
      byId('newRoom').setAttribute('aria-pressed', String(!join));
      byId('existingRoom').setAttribute('aria-pressed', String(join));
    }
    selectRoom(Boolean(code));
    byId('newRoom').onclick = () => selectRoom(false);
    byId('existingRoom').onclick = () => selectRoom(true);
    byId('name').onkeydown = e => {
      if (e.key === 'Enter' && !e.isComposing) {
        byId(byId('joinForm').hidden ? 'createForm' : 'joinForm').requestSubmit();
      }
    };
    const getName = () => {
      const n = document.getElementById('name').value.trim();
      if (!n) { toast('Digite seu apelido'); document.getElementById('name').focus(); return null; }
      S.name = n; localStorage.setItem('trioweb.name', n); return n;
    };
    document.getElementById('createForm').onsubmit = async (e) => {
      e.preventDefault();
      const name = getName(); if (!name) return;
      const wild = byId('wild').checked;
      const res = await emit('create', { name, password: byId('createPw').value,
        rules:{macaw:wild,monkey:wild,jaguar:wild,wind:wild,windEvery:4} });
      if (res.ok) enterRoom(res);
    };
    document.getElementById('joinForm').onsubmit = async (e) => {
      e.preventDefault();
      const name = getName(); if (!name) return;
      const code = document.getElementById('joinCode').value.trim().toUpperCase();
      const res = await emit('join', { name, code, password: document.getElementById('joinPw').value });
      if (res.ok) enterRoom(res);
    };
    const sound = byId('homeSound');
    const paintSound = () => {
      sound.textContent = FX.muted ? 'Som desligado' : 'Som ligado';
      sound.setAttribute('aria-pressed', String(!FX.muted));
    };
    paintSound();
    sound.onclick = () => {
      FX.setMuted(!FX.muted);
      paintSound();
      if (!FX.muted) FX.sfx.join();
    };
    byId('howBtn').onclick = () => byId('guide').showModal();
    if (code) document.getElementById(S.name ? 'joinPw' : 'name').focus();
  }

  const visitors = {
    macaw: ['Arara Fofoqueira', 'Conta uma pista verdadeira para todos, sem dizer quem tem a carta.', 1],
    monkey: ['Macaco Travesso', 'Troca uma carta aleatória de cada mão por uma do centro. Só aparece se houver cartas para todos.', 2],
    jaguar: ['Amigos da Onça', 'Dois sorteados escolhem uma carta em segredo para trocar entre si. Após 12 segundos, o jogo escolhe por quem faltar.', 7]
  };

  function macawArt() {
    return `<svg viewBox="0 0 200 148" aria-hidden="true">
      <path fill="#1676a4" d="M102 92Q38 111 4 146L108 110Z"/>
      <path fill="#f36439" d="M106 91L24 143L113 103Z"/>
      <path fill="#b33732" d="M140 75Q173 51 162 8Q141 30 110 40Z"/>
      <path fill="#ec4936" d="M62 94Q93 84 111 49C133 8 176 31 171 63Q158 64 151 86Q126 126 62 94"/>
      <path fill="#ffb239" d="M80 99Q128 120 151 76Q140 115 80 99"/>
      <g class="wing"><path fill="#075b8e" d="M120 81Q39 84 8 6L89 27Q115 46 120 81"/>
      <path fill="#26acaf" d="M120 81Q64 64 23 4L86 24Z"/>
      <path fill="#ffbd33" d="M120 81Q75 66 51 12Q115 21 120 81"/>
      <path fill="#fc563b" d="M120 81Q91 66 76 22Q120 27 120 81"/></g>
      <ellipse cx="149" cy="56" rx="19" ry="17" fill="#fff0cd"/>
      <path fill="#112b3e" d="M164 43Q199 42 190 79Q182 64 159 65ZM157 68L178 71L155 82Z"/>
      <circle cx="148" cy="52" r="6" fill="#152c35"/><circle cx="150" cy="50" r="2" fill="white"/>
    </svg>`;
  }

  function eventControls(rules, host) {
    const disabled = host ? '' : 'disabled';
    const entries = {...visitors,wind:['Ventania','Embaralha as cartas do centro.']};
    const random = key => rules[key+'Random'];
    const total = Object.keys(entries).reduce((sum,k) =>
      sum + (rules[k] && random(k) ? rules[k+'Chance'] : 0), 0);
    const percent = n => n.toLocaleString('pt-BR',{maximumFractionDigits:1}) + '%';
    const summary = total > 100
      ? `A soma deu ${total}%. Veja as chances proporcionais abaixo.`
      : `${100-total}% de chance de nenhum evento no sorteio com todos disponíveis.`;
    return `<p class="muted">No máximo um evento por troca de turno. Os intervalos contam desde o início da partida e têm prioridade sobre o sorteio. Se coincidirem, vem primeiro o evento fixo que está há mais tempo sem aparecer. ${host ? 'Os ajustes valem a partir da próxima troca de turno.' : 'Só o anfitrião pode ajustar.'}</p>
      <p class="odds-summary">${summary}</p>
      ${Object.entries(entries).map(([k,[name,desc,index]]) => {
        const chance = rules[k+'Chance'];
        const off = !host || !rules[k] ? 'disabled' : '';
        const icon = k === 'wind' ? '<i aria-hidden="true">🍃</i>' : `<i class="animal" style="--animal:${index}"></i>`;
        return `<div class="event-choice">
          <label class="animal-row">${icon}<span>${name}<small>${desc}</small></span>
            <input data-event="${k}" type="checkbox" ${rules[k] ? 'checked' : ''} ${disabled}></label>
          <label class="event-mode">Frequência
            <select data-event="${k}Random" aria-label="Frequência de ${name}" ${off}>
              <option value="true" ${random(k) ? 'selected' : ''}>Porcentagem</option>
              <option value="false" ${random(k) ? '' : 'selected'}>Por turnos</option>
            </select>
          </label>
          ${random(k) ? `<label class="event-odds">
            <input data-event="${k}Chance" type="range" min="0" max="100" step="1" value="${chance}" aria-label="Chance de ${name} em porcentagem" ${off}>
            <output>${chance}%</output></label>
            ${total > 100 && rules[k] ? `<small>Chance proporcional com todos disponíveis · ${percent(100*chance/total)}</small>` : ''}`
            : `<label class="wind-interval">A cada <input data-event="${k}Every" aria-label="Intervalo de ${name} em turnos" type="number" value="${rules[k+'Every']}" min="0" max="20" ${off}> trocas de turno</label>
            <small>De 1 a 20 turnos. Use 0 para desligar.</small>`}
        </div>`;
      }).join('')}`;
  }

  function howToHTML() {
    return `<div class="panel how">
      <h2>Como jogar</h2>
      <p>Encontre três cartas iguais. Você pode combinar cartas do centro, da sua mão e de outras pessoas. O segredo é lembrar o que já apareceu.</p>
      <p>Em <b>Eventos</b>, confira quais bichos podem visitar a mesa. O anfitrião pode ajustar as chances de 0 a 100% durante a partida. Cada evento pode seguir um intervalo fixo em turnos.</p>
      <p>No 1x1, são 30 cartas de 1 a 10, com 10 para cada jogador e 10 no centro. Com 3 a 6 jogadores, são 36 cartas de 1 a 12. Há três de cada número nas regras padrão. Cada jogador recebe uma mão (ordenada da menor para a maior) e o resto fica virado no centro.</p>
      <p><b>Na sua vez</b>, revele cartas uma de cada vez. Cada revelação pode ser:</p>
      <ul><li>qualquer carta virada do <b>centro</b>;</li><li>a <b>menor</b> ou a <b>maior</b> carta da mão de qualquer jogador (inclusive a sua).</li></ul>
      <p>Continue enquanto as cartas forem iguais. Se aparecerem três iguais, você ganha a <b>trinca</b>. Se aparecer um número diferente, a vez acaba e as cartas voltam para o lugar. Lembre-se do que foi revelado!</p>
      <p><b>Simples:</b> vence quem juntar 3 trincas. <b>Picante:</b> vence quem juntar 2 trincas ligadas pela soma ou diferença.</p>
      <p><b>1x1</b> — A trinca de 5 vence na hora. No Picante, a soma ou diferença deve ser 5 (ex.: 2 e 3 ou 2 e 7).</p>
      <p><b>Com 3 a 6 jogadores</b> — A trinca de 7 vence na hora. No Picante, a soma ou diferença deve ser 7 (ex.: 2 e 5 ou 2 e 9).</p>
      <p><b>Cartada opcional</b> — Durante a vez de outra pessoa, escolha as cartas do centro ou das pontas e confirme. A primeira confirmação válida recebida pelo servidor vale na transição. Uma tentativa por pessoa. Se acertar, a trinca é sua. Se errar, perde a próxima vez. Uma escolha que não seja executada preserva a ficha.</p>
      <p><b>Times</b> (4 ou 6): parceiros ficam frente a frente, dividem as trincas e trocam uma carta em segredo no início (e de novo quando o time adversário pontua).</p>
      <p><b>Casual friendly</b> (opcional): as cartas reveladas da mão de alguém continuam viradas para cima depois da vez; as do centro voltam a ficar escondidas.</p>
      <p class="muted">O anfitrião pode mudar todas essas regras na sala.</p>
    </div>`;
  }

  function enterRoom(res) {
    saveSession({ code: res.code, token: res.token, playerId: res.playerId });
    history.replaceState(null, '', `?sala=${res.code}`);
    S.view = 'room';
    S.chatSeen = 0;
    renderRoomShell();
  }

  function renderRoomShell() {
    $app.innerHTML = `
    <div class="room">
      <header class="topbar">
        <div class="logo-sm">Trio<span>Web</span></div>
        <div class="roominfo"><span>Sala <b id="roomCode"></b></span>
          <button class="btn sm ghost" id="copyLink" title="Copiar convite">🔗 Convidar</button></div>
        <button id="chatToggle" class="mobile-only btn sm ghost" aria-controls="chatSide" aria-expanded="false">Chat</button>
        <button id="menuToggle" class="mobile-only btn sm ghost" aria-controls="options" aria-expanded="false" aria-label="Menu da sala">☰</button>
        <div class="top-actions" id="options"><button class="btn sm ghost" id="eventBtn">Eventos</button>${preferences()}<button class="btn sm ghost sound-btn" id="soundBtn" title="Som"></button><button class="btn sm ghost" id="howTop">📖 Regras</button><button class="btn sm ghost" id="leaveBtn">Sair</button></div>
      </header>
      <div class="room-body">
        <main id="main"></main>
        <aside class="side" id="chatSide">
          <div class="tabs"><div class="tab active">💬 Chat</div></div>
          <div id="chatList" class="chat-list"></div>
          <form id="chatForm" class="chat-form"><input id="chatInput" maxlength="300" placeholder="Mensagem..." autocomplete="off"><button class="btn sm primary">Enviar</button></form>
        </aside>
      </div>
      <dialog id="events" aria-labelledby="eventsTitle">
        <form method="dialog"><button class="btn sm ghost">Fechar</button></form>
        <h2 id="eventsTitle">Eventos da mesa</h2><div id="eventList"></div>
      </dialog>
      <dialog id="ranking" aria-labelledby="rankTitle">
        <form method="dialog"><button class="btn sm ghost">Fechar</button></form>
        <h2 id="rankTitle">Ranking da sala</h2>
        <table><thead><tr><th>Jogador</th><th>Vitórias</th><th>Empates</th><th>Jogos</th></tr></thead>
          <tbody id="rankRows"></tbody></table>
        <p class="muted">Cada integrante da dupla recebe uma vitória. O placar vale enquanto você permanecer na sala.</p>
      </dialog>
      <div id="modal"></div>
    </div>`;
    const roomEl = $app.querySelector('.room');
    document.getElementById('eventBtn').onclick = () => document.getElementById('events').showModal();
    roomEl.addEventListener('input', e => {
      if (e.target.matches('.event-odds input'))
        e.target.nextElementSibling.textContent = e.target.value + '%';
    });
    roomEl.addEventListener('change', async e => {
      const input = e.target, key = input.dataset.event;
      if (!key) return;
      const value = input.type === 'checkbox' ? input.checked :
        input.tagName === 'SELECT' ? input.value === 'true' : Number(input.value);
      if (!input.checkValidity() || input.value === '') {
        input.value = S.room.rules[key];
        return toast('Escolha um número inteiro de 0 a ' + input.max + '.');
      }
      const result = await emit('eventRule',{key,value});
      if (!result.ok && input.isConnected) {
        if (input.type === 'checkbox') input.checked = S.room.rules[key];
        else {
          input.value = S.room.rules[key];
          if (input.type === 'range') input.nextElementSibling.textContent = input.value + '%';
        }
      }
    });
    const rankButton = document.createElement('button');
    rankButton.className = 'btn sm ghost';
    rankButton.textContent = '🏆 Ranking';
    rankButton.dataset.ranking = '';
    document.getElementById('options').prepend(rankButton);
    roomEl.addEventListener('click', e => {
      if (e.target.closest('[data-ranking]')) document.getElementById('ranking').showModal();
    });
    // O diálogo permanece acessível quando o menu móvel se fecha.
    roomEl.append(document.getElementById('prefs'));
    const chatToggle = document.getElementById('chatToggle');
    const menuToggle = document.getElementById('menuToggle');
    function showPanel(panel) {
      roomEl.dataset.panel = panel;
      chatToggle.setAttribute('aria-expanded', String(panel === 'chat'));
      menuToggle.setAttribute('aria-expanded', String(panel === 'menu'));
      chatToggle.textContent = panel === 'chat' ? 'Fechar' : 'Chat';
      if (panel === 'chat') {
        const list = document.getElementById('chatList');
        list.scrollTop = list.scrollHeight;
      }
    }
    chatToggle.onclick = () => showPanel(roomEl.dataset.panel === 'chat' ? '' : 'chat');
    menuToggle.onclick = () => showPanel(roomEl.dataset.panel === 'menu' ? '' : 'menu');
    roomEl.addEventListener('keydown', e => {
      if (e.key === 'Escape' && roomEl.dataset.panel && !e.target.closest('dialog')) showPanel('');
    });
    roomEl.addEventListener('click', e => {
      if (roomEl.dataset.panel === 'menu' && !e.target.closest('#menuToggle,dialog')) showPanel('');
    });
    document.getElementById('chatForm').onsubmit = async (e) => {
      e.preventDefault();
      const inp = document.getElementById('chatInput');
      const text = inp.value.trim();
      if (!text) return;
      inp.value = '';
      await emit('chat', text);
    };
    document.getElementById('copyLink').onclick = () => {
      const url = `${location.origin}/?sala=${S.room ? S.room.code : ''}`;
      navigator.clipboard?.writeText(url).then(() => toast('Link copiado! A senha você manda separado 😉', 'ok'), () => toast(url, 'ok'));
    };
    document.getElementById('leaveBtn').onclick = async () => {
      if (!confirmLeave()) return;
      if (!(await emit('leave')).ok) return;
      saveSession(null);
      S.room = null; S.view = 'home';
      history.replaceState(null, '', '/');
      renderHome();
    };
    bindPreferences();
    const sb = document.getElementById('soundBtn');
    const paintSound = () => { sb.textContent = FX.muted ? '🔇' : '🔊'; sb.title = FX.muted ? 'Ligar sons' : 'Silenciar'; };
    paintSound();
    sb.onclick = () => { FX.setMuted(!FX.muted); paintSound(); if (!FX.muted) FX.sfx.join(); };
    document.getElementById('howTop').onclick = () => {
      const m = document.getElementById('modal');
      m.innerHTML = `<div class="modal-bg" data-close>${howToHTML().replace('<div class="panel how">', '<div class="panel how modal-card">')}</div>`;
      m.querySelector('[data-close]').onclick = (e) => { if (e.target.hasAttribute('data-close')) m.innerHTML = ''; };
    };
    document.getElementById('main').addEventListener('click', onMainClick);
    document.getElementById('main').addEventListener('change', onMainChange);
    if (S.room) renderRoom();
  }

  function confirmLeave() {
    const g = S.room && S.room.game;
    if (g && g.phase !== 'over' && g.players.some((p) => p.id === S.room.you)) {
      return window.confirm('Sair no meio da partida? Sua vez será pulada.');
    }
    return true;
  }

  function renderRoom() {
    const r = S.room;
    document.getElementById('roomCode').textContent = r.code;
    setHTML(document.getElementById('eventList'),eventControls(r.rules,r.you === r.hostId));
    let position = 0;
    setHTML(document.getElementById('rankRows'), (r.ranking || []).map((p,i,list) => {
      const prev = list[i-1];
      if (!prev || prev.wins !== p.wins || prev.draws !== p.draws) position = i+1;
      return `<tr class="${p.id === r.you ? 'self' : ''}"><th scope="row"><span>${p.games ? position+'º' : '–'}</span> ${esc(p.name)}${p.id === r.you ? ' (você)' : ''}</th><td>${p.wins}</td><td>${p.draws}</td><td>${p.games}</td></tr>`;
    }).join(''));
    // chat
    const chatEl = document.getElementById('chatList');
    const atBottom = chatEl.scrollHeight - chatEl.scrollTop - chatEl.clientHeight < 40;
    setHTML(chatEl, r.chat.map((m) => m.sys
      ? `<div class="msg sys">${esc(m.text)}</div>`
      : `<div class="msg ${m.fromId === r.you ? 'me' : ''}"><b>${esc(m.from)}</b> ${esc(m.text)}</div>`).join(''));
    if (atBottom) chatEl.scrollTop = chatEl.scrollHeight;

    const main = document.getElementById('main');
    if (!r.game) {
      if (main.dataset.mode !== 'lobby') { main.innerHTML = '<div id="lobbyPlayers"></div><div id="lobbyRules"></div>'; main.dataset.mode = 'lobby'; }
      renderLobby();
    } else {
      if (main.dataset.mode !== 'game') { main.innerHTML = '<div id="game"></div>'; main.dataset.mode = 'game'; }
      renderGame();
    }
    syncScene(r);
  }

  function clearScene() {
    const stage = document.querySelector('.wild-scene');
    if (stage) { stage.remove(); FX.updateMusic(); }
  }

  function visitMessage(g) {
    const visit = g.visit;
    const names = Object.fromEntries(g.players.map(p => [p.id,p.name]));
    return visit.hint || (visit.pair
        ? visit.pair.map(id => names[id]).join(' e ') + (g.phase === 'swap' ? ' vão trocar uma carta.' : ' trocaram uma carta.')
        : 'Troquei uma carta de cada mão com o centro!');
  }

  function syncScene({scene,game}) {
    const table = document.getElementById('game');
    if (table) table.inert = !!scene;
    if (!scene || scene.kind === 'wind') return clearScene();
    const key = game.id + '/' + game.round;
    if (document.querySelector('.wild-scene')?.dataset.key === key) return;
    clearScene();
    const {kind,duration,remaining} = scene;
    const stage = document.createElement('div');
    stage.dataset.key = key;
    stage.className = 'wild-scene ' + kind + (FX.reduce() ? ' still' : '');
    stage.setAttribute('role','status');
    stage.style.setProperty('--duration', duration + 'ms');
    const actor = kind === 'macaw' ? macawArt() : '<i class="wild-face"></i>';
    const props = kind === 'macaw' ? '' : '<i class="wild-card"></i><i class="wild-card right"></i>';
    stage.innerHTML = `<div class="wild-shot" aria-hidden="true">
      <div class="wild-actor">${actor}</div>${props}
      ${kind === 'jaguar' ? '<div class="claws"></div>' : ''}
      </div><div class="wild-caption"><strong>${visitors[kind][0]}</strong><span></span></div>`;
    stage.querySelector('span').textContent = visitMessage(game);
    $app.querySelector('.room').append(stage);
    const elapsed = duration - remaining;
    if (elapsed > 40) for (const anim of stage.getAnimations({subtree:true})) anim.currentTime = elapsed;
    FX.updateMusic();
    if (elapsed < 200) FX.visitSound(kind);
  }

  // ---------- lobby ----------
  function renderLobby() {
    const r = S.room;
    const isHost = r.hostId === r.you;
    const n = r.players.length;
    const dp = r.dealPreview;
    const teamsBad = r.rules.teams && n !== 4 && n !== 6;
    const canStart = isHost && n >= 2 && n <= 6 && dp.ok && !teamsBad;
    const startHint = n < 2 ? 'Precisa de pelo menos 2 jogadores.' : !dp.ok ? dp.error : teamsBad ? 'Modo times precisa de 4 ou 6 jogadores.' : '';
    const teamOf = (i) => (r.rules.teams && (n === 4 || n === 6) ? i % (n / 2) : null);
    setHTML(document.getElementById('lobbyPlayers'), `
      <section class="panel">
        <div class="row-between"><h2>Jogadores (${n}/6)</h2>${r.hasPassword ? '<span class="pill">🔒 com senha</span>' : '<span class="pill warn">🔓 sem senha</span>'}</div>
        <ol class="plist">${r.players.map((p, i) => `
          <li class="${p.online ? '' : 'off'}">
            ${teamOf(i) !== null ? `<span class="team t${teamOf(i)}">Time ${teamOf(i) + 1}</span>` : ''}
            <span class="pname">${esc(p.name)}${p.id === r.hostId ? ' 👑' : ''}${p.id === r.you ? ' <em>(você)</em>' : ''}${p.online ? '' : ' <em>offline</em>'}</span>
            <span class="pctl">${isHost ? `
              <button class="icon" data-seat="up" data-pid="${p.id}" title="Subir">▲</button>
              <button class="icon" data-seat="down" data-pid="${p.id}" title="Descer">▼</button>
              <button class="icon" data-seat="spectate" data-pid="${p.id}" title="Mover para plateia">👁</button>
              ${p.id !== r.you ? `<button class="icon" data-seat="host" data-pid="${p.id}" title="Tornar anfitrião">👑</button><button class="icon" data-seat="kick" data-pid="${p.id}" title="Remover">✕</button>` : ''}` : (p.id === r.you ? '<button class="icon" data-seat="spectate" data-pid="' + p.id + '" title="Só assistir">👁</button>' : '')}
            </span>
          </li>`).join('')}</ol>
        ${r.rules.teams ? '<p class="muted">Nos times, parceiros ficam frente a frente: jogadores 1 e 3 (ou 1 e 4 com 6 jogadores) formam o Time 1. Use ▲▼ para montar os times.</p>' : ''}
        ${r.spectators.length ? `<h3>Plateia</h3><ul class="plist">${r.spectators.map((p) => `<li class="${p.online ? '' : 'off'}"><span class="pname">${esc(p.name)}${p.id === r.hostId ? ' 👑' : ''}${p.id === r.you ? ' <em>(você)</em>' : ''}</span>
          <span class="pctl">${isHost || p.id === r.you ? `<button class="icon" data-seat="play" data-pid="${p.id}" title="Entrar na mesa">🎴</button>` : ''}${isHost && p.id !== r.you ? `<button class="icon" data-seat="kick" data-pid="${p.id}" title="Remover">✕</button>` : ''}</span></li>`).join('')}</ul>` : ''}
        <div class="start-row">
          ${isHost ? `<button class="btn accent big" data-act="start" ${canStart ? '' : 'disabled'}>▶ Começar partida</button>` : '<p class="muted">Aguardando o anfitrião começar…</p>'}
          ${startHint ? `<span class="muted">${esc(startHint)}</span>` : ''}
          ${dp.ok && n >= 2 ? `<span class="muted">Distribuição: ${dp.hand} cartas por jogador, ${dp.middle} no centro.</span>` : ''}
        </div>
      </section>`);
    setHTML(document.getElementById('lobbyRules'), rulesFormHTML({ ...r.rules, ...dp.duel }, isHost, dp.duel));
  }

  function rulesFormHTML(R, editable, duel) {
    const dis = editable ? '' : 'disabled';
    const num = (key, label, min, max, hint = '') => `<label class="rule">${label}<input type="number" data-rule="${key}" min="${min}" max="${max}" value="${R[key]}" ${dis}>${hint ? `<small>${hint}</small>` : ''}</label>`;
    const chk = (key, label, hint = '') => `<label class="rule chk"><input type="checkbox" data-rule="${key}" ${R[key] ? 'checked' : ''} ${dis}><span>${label}${hint ? `<small>${hint}</small>` : ''}</span></label>`;
    return `<section class="panel rules">
      <div class="row-between"><h2>Regras da sala</h2>${editable ? '<button class="btn sm ghost" data-act="resetRules">Regras oficiais</button>' : '<span class="muted">Só o anfitrião altera</span>'}</div>
      ${duel ? `<p><b>1x1</b> · Cartas de 1 a ${R.maxNumber}. No Picante, a soma ou diferença deve ser ${R.linkTarget}.</p>` : ''}
      <div class="mode-pick">
        <button class="mode ${R.mode === 'simple' ? 'on' : ''}" data-mode="simple" ${dis}><b>Simples</b><small>Junte ${R.triosToWin} trincas</small></button>
        <button class="mode ${R.mode === 'spicy' ? 'on' : ''}" data-mode="spicy" ${dis}><b>🌶 Picante</b><small>${R.linkedToWin} trincas ligadas</small></button>
      </div>
      <div class="rules-grid">
        ${chk('teams', 'Modo times (4 ou 6 jogadores)', 'Parceiros dividem trincas e trocam 1 carta em segredo')}
        ${R.teams ? chk('swapOnScore', 'Nova troca quando o adversário pontua') : ''}
        ${chk('instantWin', `Trinca de ${R.instantNumber} vence na hora`)}
        ${R.instantWin && !duel ? num('instantNumber', 'Número da vitória instantânea', 1, R.maxNumber) : ''}
        ${R.mode === 'simple' ? num('triosToWin', 'Trincas para vencer', 1, 10) : num('linkedToWin', 'Trincas ligadas para vencer', 2, 4)}
        ${R.mode === 'spicy' && !duel ? num('linkTarget', 'Ligação: soma ou diferença igual a', 1, 40, 'Oficial: 7') : ''}
        ${chk('casual', 'Casual friendly', 'Cartas reveladas das mãos ficam viradas para cima (as do centro não)')}
        ${chk('cartada', 'Cartada', 'Uma vez por partida, tente uma trinca fora da sua vez. Se errar, perde a próxima vez.')}
        ${chk('allowOwnHand', 'Pode revelar cartas da própria mão')}
        ${num('turnSeconds', 'Tempo por vez (segundos)', 0, 300, '0 = sem limite')}
      </div>
      <h3>Eventos da mesa</h3>${eventControls(R,editable)}
      <details ${(!duel && R.maxNumber !== 12) || R.copies !== 3 || R.handSize || R.middleSize ? 'open' : ''}><summary>Baralho e distribuição</summary>
        <div class="rules-grid">
          ${duel ? '' : num('maxNumber', 'Cartas de 1 até', 4, 20, 'Oficial: 12')}
          ${num('copies', 'Cartas iguais para formar o grupo', 2, 4, 'Oficial: 3 (trinca)')}
          ${num('handSize', 'Cartas por mão', 0, 30, '0 = automático')}
          ${num('middleSize', 'Cartas no centro', 0, 60, '0 = automático')}
        </div>
      </details>
    </section>`;
  }

  async function sendRules(patch) {
    const rules = { ...S.room.rules, ...patch };
    await emit('rules', rules);
  }

  function onMainChange(e) {
    const el = e.target;
    if (el.dataset.rule) {
      const val = el.type === 'checkbox' ? el.checked : Number(el.value);
      sendRules({ [el.dataset.rule]: val });
    }
  }

  let draft = null;
  function bidKey(g) { return g.id + ':' + g.round; }

  function bidBar(g, mine) {
    if (!mine || !g.bid || g.phase !== 'playing') return '';
    if (g.bid.used) return g.bid.skip ? '<span class="pill warn">Cartada perdida · você pula a próxima vez</span>' : '';
    if (g.turn === S.room.you) return '<span class="pill">Cartada disponível na vez de outro jogador</span>';
    if (g.bid.queued) return '<span class="pill">Cartada enviada · aguardando o fim da vez</span>';
    if (!draft) return '<button class="btn sm accent" data-act="bid">Preparar Cartada</button>';
    return `<div class="bidbar">
      <strong role="status">Cartada · ${draft.ids.length}/${g.rules.copies}</strong>
      <span>Escolha o centro ou as pontas. Se errar, perde a próxima vez.</span>
      <button data-act="undo" class="btn sm" ${!draft.ids.length ? 'disabled' : ''}>Desfazer</button>
      <button data-act="cancel" class="btn sm">Cancelar</button>
      <button data-act="confirm" class="btn sm accent" ${draft.ids.length === g.rules.copies ? '' : 'disabled'}>Confirmar</button>
    </div>`;
  }

  async function onMainClick(e) {
    if (S.room?.scene) return;
    const el = e.target.closest('[data-act],[data-seat],[data-mode]');
    if (!el || el.disabled) return;
    if (el.dataset.mode) return sendRules({ mode: el.dataset.mode });
    if (el.dataset.seat) return emit('seat', { action: el.dataset.seat, playerId: el.dataset.pid });
    const act = el.dataset.act;
    if (act === 'bid' || act === 'undo' || act === 'cancel' || act === 'confirm' || act.startsWith('mark:')) {
      const g = S.room.game;
      if (act === 'bid') draft = { key: bidKey(g), ids: [] };
      else if (!draft || draft.key !== bidKey(g) || draft.sending) return;
      else if (act === 'cancel') draft = null;
      else if (act === 'undo') draft.ids.pop();
      else if (act === 'confirm') {
        const current = draft;
        current.sending = true;
        const result = await emit('cartada', { game:g.id, round:g.round, ids:current.ids });
        if (draft !== current) return;
        if (result.ok) draft = null;
        else current.sending = false;
      } else draft.ids.push(Number(act.slice(5)));
      renderGame();
      const controls = document.getElementById('game');
      const preferred = draft ? (draft.ids.length === g.rules.copies ? 'confirm' : 'mark:') : 'bid';
      controls.querySelector('[data-act^="' + preferred + '"]')?.focus({ preventScroll:true });
      return;
    }
    if (act === 'start') return emit('start');
    if (act === 'stop') { if (window.confirm('Encerrar a partida e voltar para a sala?')) emit('stop'); return; }
    if (act === 'resetRules') return emit('rules', {});
    if (act.startsWith('mid:')) return reveal({ type: 'middle', idx: Number(act.slice(4)) });
    if (act.startsWith('low:')) return reveal({ type: 'hand', playerId: act.slice(4), end: 'low' });
    if (act.startsWith('high:')) return reveal({ type: 'hand', playerId: act.slice(5), end: 'high' });
    if (act.startsWith('swap:')) return emit('swap', {game:S.room.game.id, round:S.room.game.round, cardId:Number(act.slice(5))});
  }

  let revealing = false;
  async function reveal(action) {
    if (revealing) return;
    revealing = true;
    const g = S.room.game;
    await emit('reveal', { ...action, game:g.id, round:g.round, step:g.revealed.length });
    revealing = false;
  }

  // ---------- jogo ----------
  function renderGame() {
    const r = S.room;
    const g = r.game;
    const R = g.rules;
    const me = g.players.find((p) => p.id === r.you);
    const exchange = !r.scene && g.phase !== 'over' && g.exchange;
    const receipt = exchange ? `Saiu ${exchange.sent} · Entrou ${exchange.received}` : '';
    if (draft && (draft.key !== bidKey(g) || g.phase !== 'playing' || g.bid?.queued)) draft = null;
    const marked = id => draft?.ids.includes(id);
    const canMark = draft && draft.ids.length < R.copies;
    const myTurn = g.turn === r.you && g.phase === 'playing';
    const cur = g.players.find((p) => p.id === g.turn);
    const isHost = r.hostId === r.you;
    const names = Object.fromEntries(g.players.map((p) => [p.id, p.name]));
    const teamName = (t) => R.teams ? `Time ${t + 1}` : g.players.find((p) => p.team === t).name;

    // ordem: a partir de mim (eu embaixo), outros em cima
    const myIdx = me ? g.players.indexOf(me) : -1;
    const others = me ? [...g.players.slice(myIdx + 1), ...g.players.slice(0, myIdx)] : g.players;

    let banner;
    if (g.phase === 'over') {
      const won = g.winner.playerIds.includes(r.you);
      const result = g.winner.draw ? 'empataram' : g.winner.playerIds.length > 1 ? 'venceram' : 'venceu';
      banner = `<div class="banner win">${g.winner.draw ? '🤝' : '🏆'} ${esc(g.winner.playerIds.map((id) => names[id]).join(' e '))} ${result}! <small>(${esc(g.winner.reason)})</small>${won && !g.winner.draw ? ' 🎉' : ''}
        <button class="btn sm ghost" data-ranking>Ranking</button>
        ${isHost ? '<button class="btn accent" data-act="start">Jogar de novo</button><button class="btn ghost" data-act="stop">Voltar à sala</button>' : ''}</div>`;
    } else if (g.phase === 'swap' && g.visit?.kind === 'jaguar') {
      banner = `<div class="banner turn">${g.swap.mustChoose ? 'Escolha uma carta da sua mão para trocar.' : 'Aguardando a troca secreta…'}</div>`;
    } else if (g.phase === 'swap') {
      const waiting = g.swap.waiting.map((id) => names[id]).join(', ');
      banner = g.swap.mustChoose
        ? '<div class="banner turn">🤫 Troca secreta: clique numa carta da sua mão para dar ao seu parceiro.</div>'
        : `<div class="banner">Aguardando troca secreta de: ${esc(waiting)}</div>`;
    } else if (g.phase === 'resolving') {
      const o = g.lastOutcome;
      if (o.cartada) banner = `<div class="banner" role="status">Cartada de ${esc(names[o.by])}</div>`;
      else banner = o.type === 'trio'
        ? `<div class="banner trio">✨ ${esc(names[o.by])} formou a trinca de ${o.v}!</div>`
        : `<div class="banner miss">❌ Números diferentes! As cartas voltam… memorize!</div>`;
    } else {
      banner = myTurn
        ? `<div class="banner turn">Sua vez! ${g.revealed.length ? `Ache outra carta ${g.revealed[0].v}.` : 'Escolha o centro ou uma ponta.'}</div>`
        : `<div class="banner">Vez de <b>${esc(cur.name)}</b>${g.revealed.length ? ` (procurando ${g.revealed[0].v})` : ''}</div>`;
    }
    const timer = r.turnDeadline && (g.phase === 'playing' || g.phase === 'swap') ? `<span class="timer" data-deadline="${r.turnDeadline}"></span>` : '';

    const triosHTML = (team) => {
      const list = g.trios[team] || [];
      return list.length ? `<div class="trios">${list.map((v, i) => `<div class="trio-stack" data-trio="${team}-${i}">${cardHTML(v, { small: true, rules: R })}</div>`).join('')}</div>` : '';
    };

    const handHTML = (p, mine) => {
      const canAct = myTurn && (mine ? R.allowOwnHand : true);
      const swapMode = mine && g.phase === 'swap' && g.swap.mustChoose;
      const available = draft ? p.hand.filter(c => !marked(c.id)) : [];
      const cards = p.hand.map((c, i) => {
        let action = '';
        let cls = c.up ? 'up' : c.open ? 'open' : '';
        if (marked(c.id)) cls += ' marked';
        else if (canMark && (!mine || R.allowOwnHand) && (c === available[0] || c === available.at(-1))) {
          action = 'mark:' + c.id;
          cls += ' pick';
        } else if (swapMode) { action = `swap:${c.id}`; cls += ' pick'; }
        else if (canAct && !c.up && i === p.lowIdx) { action = `low:${p.id}`; cls += ' pick'; }
        else if (canAct && !c.up && i === p.highIdx) { action = `high:${p.id}`; cls += ' pick'; }
        if (mine && c.up) cls += ' shown';
        const received = mine && exchange && exchange.cardId === c.id;
        if (received) cls += ' received';
        return cardHTML(c.v, { cid: c.id, cls, action, rules: R, small: !mine, title: (received ? 'Carta recebida. ' : '') + (action.startsWith('mark:') ? 'Cartada, ' + p.name + (c === available[0] ? ', menor' : ', maior') : action.startsWith('low') ? 'Revelar a menor' : action.startsWith('high') ? 'Revelar a maior' : '') });
      }).join('');
      const btns = canAct && p.lowIdx >= 0 && !swapMode ? `<div class="hand-btns"><button class="btn sm" data-act="low:${p.id}">⬇ Menor</button><button class="btn sm" data-act="high:${p.id}">⬆ Maior</button></div>` : '';
      return `<div class="hand ${mine ? 'mine' : ''}" style="--cards:${Math.max(1,p.hand.length)}">${cards || '<span class="muted">sem cartas</span>'}</div>${btns}`;
    };

    const initial = (n) => esc((n || '?').trim().charAt(0).toUpperCase());
    const seatHTML = (p, i, total) => {
      const x = total === 1 ? 0 : -1 + (2 * i) / (total - 1);
      const online = (r.players.find((x) => x.id === p.id) || {}).online !== false;
      return `
      <div class="seat opp ${p.id === g.turn ? 'active' : ''} ${R.teams ? `tm t${p.team}` : ''} ${online ? '' : 'away'}" style="--x:${x.toFixed(3)}" data-pid="${esc(p.id)}">
        <div class="seat-head">
          <span class="avatar a${i % 6}${R.teams ? ` t${p.team}` : ''}">${initial(p.name)}</span>
          <span class="who"><b>${esc(p.name)}</b>
            <span class="muted">${p.count} carta${p.count === 1 ? '' : 's'}${online ? '' : ' · offline'}${R.teams ? ` · Time ${p.team + 1}` : ''}</span></span>
        </div>
        ${handHTML(p, false)}
        ${!R.teams ? triosHTML(p.team) : ''}
      </div>`;
    };

    const middleAction = c => canMark && !marked(c.id) ? 'mark:' + c.id : '';
    const middleHTML = g.middle.length
      ? `<div class="middle" style="--cols:${Math.min(5,Math.ceil(g.middle.length / (g.middle.length > 5 ? 2 : 1)))};--total:${g.middle.length}">${g.middle.map((c, i) => c === null
        ? '<div class="card empty"></div>'
        : cardHTML(c.v, { cid: c.id, cls: `${c.up ? 'up' : ''} ${marked(c.id) ? 'marked' : (myTurn && !c.up || middleAction(c)) ? 'pick' : ''}`, title: `Carta do centro ${i + 1}`, action: myTurn && !c.up ? `mid:${i}` : middleAction(c), rules: R })).join('')}</div>`
      : '';

    const teamsBoard = R.teams
      ? `<div class="teams-board">${[...new Set(g.players.map((p) => p.team))].map((t) => `<div class="team-box t${t}"><b>Time ${t + 1}</b> <span class="muted">${esc(g.players.filter((p) => p.team === t).map((p) => p.name).join(' + '))}</span>${triosHTML(t) || '<span class="muted"> nenhuma trinca</span>'}</div>`).join('')}</div>`
      : '';

    const goal = R.mode === 'simple' ? `${R.triosToWin} trincas` : `${R.linkedToWin} trincas ligadas (soma/dif. ${R.linkTarget})`;
    const visit = g.visit && !g.revealed.length && g.phase !== 'over' ? g.visit : null;
    let notice = '';
    if (visit) {
      const [title,,index] = visitors[visit.kind];
      const message = receipt || visitMessage(g);
      notice = `<div class="visit" role="status">${visit.kind === 'macaw' ? macawArt() : `<i class="animal" style="--animal:${index}"></i>`}
        <span><b>${title}</b> ${esc(message)}</span></div>`;
    }
    const moved = g.windRound === g.round && g.phase === 'playing' && !g.revealed.length;

    setHTML(document.getElementById('game'), `
      <div class="game" data-phase="${g.phase}">
        <div class="game-top">${banner}${timer}</div>
        ${notice}
        ${moved ? '<div class="muted" role="status">🍃 Ventania: centro embaralhado.</div>' : ''}
        <div class="goal muted">Objetivo: ${goal}${R.instantWin ? ` · trinca de ${R.instantNumber} vence na hora` : ''}${R.teams ? ' · times' : ''}${R.casual ? ' · casual friendly' : ''}
          ${isHost && g.phase !== 'over' ? '<button class="btn sm ghost" data-act="stop">Encerrar partida</button>' : ''}</div>
        ${bidBar(g, me)}
        <div class="table-scroll">
        <div class="board">
          <div class="felt" data-count="${others.length}">
            <div class="ring">${others.map((p, i) => seatHTML(p, i, others.length)).join('')}</div>
            <div class="center">
              ${middleHTML ? `<div class="label">Centro da mesa</div>${middleHTML}` : '<div class="label">Sem cartas no centro neste modo</div>'}
              <div class="revealed-zone">${g.revealed.length ? g.revealed.map((x) => cardHTML(x.v, { rules: R, extra: ` data-rid="${x.cardId}"` })).join('') : '<span class="muted">Cartas reveladas nesta vez aparecem aqui</span>'}</div>
            </div>
          </div>
        </div>
        ${teamsBoard}
        </div>
        ${me ? `<div class="seat me ${me.id === g.turn ? 'active' : ''}">
          <div class="seat-head"><span class="avatar me${R.teams ? ` t${me.team}` : ''}">${initial(me.name)}</span><span class="who"><b>${receipt ? `<span class="swap-note">${receipt}</span>` : 'Sua mão'}</b><span class="muted">${R.teams ? `Time ${me.team + 1} · ` : ''}<span class="hand-help">${R.allowOwnHand ? 'só você vê estas cartas; pode revelar a menor ou a maior' : 'nesta sala não pode revelar a própria mão'}</span></span></span></div>
          ${handHTML(me, true)}
          ${!R.teams ? triosHTML(me.team) : ''}
        </div>` : '<div class="panel muted">Você está assistindo.</div>'}
      </div>`);
    tickTimers();
  }

  function tickTimers() {
    document.querySelectorAll('.timer[data-deadline]').forEach((el) => {
      const s = Math.max(0, Math.ceil((Number(el.dataset.deadline) - Date.now()) / 1000));
      el.textContent = `⏱ ${s}s`;
      if (s <= 5 && s > 0 && el.dataset.last !== String(s) && S.room && S.room.game && S.room.game.turn === S.room.you) FX.sfx.tick();
      el.dataset.last = String(s);
      el.classList.toggle('low', s <= 5);
    });
  }
  setInterval(tickTimers, 500);

  // ---------- animações e sons a partir das mudanças de estado ----------
  function addAnim(el, cls, delayMs = 0) {
    if (!el) return;
    if (FX.reduce()) return;
    el.style.animationDelay = delayMs ? `${delayMs}ms` : '';
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    el.addEventListener('animationend', function finish(event) {
      if (event.target !== el || event.pseudoElement) return;
      el.classList.remove(cls);
      el.style.animationDelay = '';
      el.removeEventListener('animationend', finish);
    });
  }
  function juice(prevRoom, room) {
    const sfx = FX.sfx;
    // chat
    if (prevRoom) {
      const before = prevRoom.chat.length ? prevRoom.chat[prevRoom.chat.length - 1].id : null;
      const idx = room.chat.findIndex((m) => m.id === before);
      const fresh = room.chat.slice(idx + 1);
      const list = document.getElementById('chatList');
      if (fresh.length && list) {
        const els = list.children;
        for (let i = els.length - fresh.length; i < els.length; i++) addAnim(els[i], 'slide-in');
        if (fresh.some((m) => !m.sys && m.fromId !== room.you)) sfx.chat();
      }
      if (!room.game && room.players.length > prevRoom.players.length) sfx.join();
    }
    const g = room.game;
    const pg = prevRoom && prevRoom.game && g && prevRoom.game.id === g.id ? prevRoom.game : null;
    if (!g) return;
    const $ = (sel) => document.querySelector(sel);
    const $$ = (sel) => document.querySelectorAll(sel);
    if (!room.scene && g.exchange && (prevRoom?.scene || !pg?.exchange || pg.round !== g.round)) {
      addAnim($('.mine .received'), 'receive-card');
    }
    if (!pg) {
      if (room.scene || g.exchange) return;
      // partida nova: distribuir cartas
      const cards = document.querySelectorAll('#game .card');
      const step = Math.min(24, 640 / Math.max(1, cards.length - 1));
      sfx.shuffle((cards.length - 1) * step / 1000);
      cards.forEach((el, i) => addAnim(el, 'deal', i * step));
      if (g.turn === room.you && g.phase === 'playing') setTimeout(() => sfx.yourTurn(), 900);
      return;
    }
    if (g.round > pg.round && g.windRound === g.round && document.getElementById('wind').checked) {
      FX.bigText('🍃 VENTANIA!', 'wind');
      FX.gust(pg.middle);
    }
    if (prevRoom.scene?.kind === 'monkey' && !room.scene && g.visit?.kind === 'monkey') {
      const cards = $$('.middle .card');
      g.visit.positions.forEach((idx,i) => addAnim(cards[idx], 'land', i*60));
    }
    if (pg.bid?.queued && !g.bid?.queued && !g.bid?.used && g.phase !== 'over')
      toast('A Cartada não foi executada. Sua ficha continua disponível.', 'ok');
    if (g.phase === 'resolving' && g.lastOutcome?.cartada) {
      if (pg.lastOutcome !== null && pg.lastOutcome?.cartada && pg.phase === 'resolving') return;
      const { by, type } = g.lastOutcome;
      const name = g.players.find(p => p.id === by).name;
      FX.showBid(name, g.revealed.map(c => cardHTML(c.v, { rules:g.rules })).join(''), type === 'trio', g.revealed[0].v);
      return;
    }
    // novas revelações
    const prevIds = new Set(pg.revealed.map((r) => r.cardId));
    const fresh = g.revealed.filter((r) => !prevIds.has(r.cardId));
    fresh.forEach((r) => {
      $$(`[data-cid="${r.cardId}"]`).forEach((el) => addAnim(el, 'flip'));
      addAnim($(`[data-rid="${r.cardId}"]`), 'flip-in');
    });
    if (fresh.length) {
      const vals = g.revealed.map((r) => r.v);
      const same = vals.every((v) => v === vals[0]);
      const last = fresh[fresh.length - 1].v;
      if (g.phase === 'resolving' && g.lastOutcome.type === 'trio') {
        sfx.flip(last, vals.length);
        setTimeout(() => sfx.trio(last), 230);
        const zone = $('.revealed-zone');
        zone && zone.querySelectorAll('.card').forEach((el, i) => addAnim(el, 'trio-glow', i * 60));
        const c = FX.centerOf(zone);
        setTimeout(() => FX.burst(c.x, c.y, { n: 48 }), 150);
        FX.bigText(`TRINCA DE ${last}!`, 'trio');
      } else if (g.phase === 'resolving' && g.lastOutcome.type === 'miss') {
        sfx.flip(last, 1);
        setTimeout(() => sfx.miss(), 220);
        setTimeout(() => addAnim($('.revealed-zone'), 'shake'), 150);
      } else if (same && vals.length >= 2) {
        sfx.flip(last, vals.length);
        setTimeout(() => sfx.match(last), 190);
        $$('.revealed-zone .card').forEach((el) => addAnim(el, 'pulse-match'));
      } else {
        sfx.flip(last, 1);
      }
    }
    // cartas que voltaram a ficar viradas (erro)
    if (pg.phase === 'resolving' && pg.lastOutcome && pg.lastOutcome.type === 'miss' && g.phase !== 'resolving') {
      pg.revealed.forEach((r) => $$(`[data-cid="${r.cardId}"]`).forEach((el) => addAnim(el, 'flipback')));
    }
    // trinca guardada
    Object.keys(g.trios).forEach((t) => {
      const before = (pg.trios[t] || []).length;
      for (let i = before; i < g.trios[t].length; i++) {
        const el = $(`[data-trio="${t}-${i}"]`);
        addAnim(el, 'land');
        if (el) { const c = FX.centerOf(el); FX.burst(c.x, c.y, { n: 18, speed: 4, size: 5 }); }
      }
    });
    // troca secreta concluída
    if (pg.phase === 'swap' && g.phase !== 'swap') sfx.swap();
    // fim de jogo
    if (g.phase === 'over' && pg.phase !== 'over') {
      if (g.winner.draw) return FX.bigText('EMPATE!');
      const won = g.winner.playerIds.includes(room.you);
      const spectator = !g.players.some((p) => p.id === room.you);
      setTimeout(() => (won || spectator ? sfx.win() : sfx.lose()), 250);
      FX.fireworks();
      FX.bigText(won ? 'VOCÊ VENCEU!' : 'FIM DE JOGO', won ? 'win' : '');
      addAnim($('.banner.win'), 'bounce-in');
      return;
    }
    // minha vez
    const myTurnNow = !room.scene && g.turn === room.you && g.phase === 'playing';
    const myTurnBefore = !prevRoom.scene && pg.turn === room.you && pg.phase === 'playing';
    if (myTurnNow && !myTurnBefore) {
      sfx.yourTurn();
      addAnim($('.seat.me'), 'glow-turn');
      addAnim($('.banner.turn'), 'bounce-in');
      if (document.hidden) document.title = '👉 Sua vez! - TrioWeb';
    } else if (g.turn !== pg.turn || g.phase !== pg.phase) {
      addAnim($('.game-top .banner'), 'slide-down');
    }
  }

  // Cartas interativas também respondem ao teclado.
  $app.addEventListener('keydown', e => {
    if (!e.target.matches('.card[data-act]') || !['Enter', ' '].includes(e.key)) return;
    e.preventDefault();
    if (!e.repeat) e.target.click();
  });

  // som suave nos botões
  document.addEventListener('click', (e) => { if (e.target.closest('.btn, .mode, .icon, .tab')) FX.sfx.click(); }, true);

  // ---------- socket ----------
  socket.on('room', (room) => {
    const prev = S.room;
    if (room.game?.phase !== 'resolving' || !room.game.lastOutcome?.cartada) FX.closeBid();
    S.room = room;
    if (S.view !== 'room') return;
    renderRoom();
    try { juice(prev, room); } catch (e) { console.warn(e); }
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) document.title = 'TrioWeb'; });

  socket.on('kicked', () => {
    saveSession(null);
    S.view = 'home'; S.room = null;
    history.replaceState(null, '', '/');
    renderHome();
    toast('Você foi removido da sala.');
  });

  socket.on('connect', async () => {
    const params = new URLSearchParams(location.search);
    const code = (params.get('sala') || '').toUpperCase();
    if (S.session && (!code || code === S.session.code)) {
      const previous = S.session;
      const res = await emit('join', { code: previous.code, token: previous.token });
      if (S.session !== previous || !socket.connected) return;
      if (res && res.ok && res.playerId === S.session.playerId) {
        saveSession({code: res.code, token:res.token, playerId:res.playerId});
        if (S.view !== 'room') enterRoom(res);
        return;
      }
      saveSession(null);
      if (S.view === 'room') { S.view = 'home'; renderHome(); toast('Sessão encerrada. Entre novamente.'); }
    }
  });
  socket.on('disconnect', () => { if (S.view === 'room') toast('Conexão perdida, tentando reconectar…'); });

  renderHome();
})();
