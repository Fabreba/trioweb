'use strict';
(() => {
  const get = id => document.getElementById(id);
  const form = document.querySelector('form'), panel = document.querySelector('section');
  const fields = {
    current:{rooms:'Salas',sockets:'Conexões',onlinePlayers:'Jogadores online',onlineSpectators:'Espectadores online'},
    sample:{cpuPercent:'CPU (%)',memoryMiB:'Memória (MiB)',eventLoopP99ms:'Event loop p99 (ms)',
      meanHandlerMs:'Processamento médio (ms)',messagesPerSecond:'Mensagens por segundo',
      limitedLastMinute:'Limites acionados',rejectedLastMinute:'Rejeições'},
    total:{alerts:'Picos de rejeições',messages:'Mensagens',rejected:'Rejeições',invalid:'Pedidos inválidos',
      limited:'Limites acionados',reconnects:'Reconexões',disconnects:'Desconexões',errors:'Erros internos'}
  };
  let timer, token, controller;
  function clear() {
    clearTimeout(timer);
    controller?.abort();
    token = '';
    form.reset();
    panel.hidden = true;
    form.hidden = false;
    for (const id of Object.keys(fields)) get(id).replaceChildren();
    get('status').textContent = '';
  }
  async function refresh() {
    controller = new AbortController();
    try {
      const response = await fetch('/internal/metrics', {
        headers:{Authorization:'Bearer ' + token}, cache:'no-store', redirect:'error', signal:controller.signal
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      for (const [id, group] of Object.entries(fields)) {
        const list = get(id);
        list.replaceChildren();
        for (const [key,label] of Object.entries(group)) {
          const box = document.createElement('div');
          const term = document.createElement('dt'), value = document.createElement('dd');
          term.textContent = label;
          value.textContent = data[key]?.toLocaleString('pt-BR') ?? '—';
          box.append(term,value);
          list.append(box);
        }
      }
      panel.hidden = false;
      get('status').textContent = 'Atualizado às ' + new Date().toLocaleTimeString('pt-BR') + ' · Consulta a cada 30 segundos';
      timer = setTimeout(refresh,30000);
    } catch (error) {
      if (error.name === 'AbortError') return;
      clear();
      get('status').textContent = 'Consulta indisponível. Confira a chave e a conexão.';
    }
  }
  form.onsubmit = e => {
    e.preventDefault();
    token = get('secret').value.trim();
    form.reset();
    form.hidden = true;
    refresh();
  };
  get('logout').onclick = clear;
  window.addEventListener('pagehide',clear);
})();
