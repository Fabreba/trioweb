# TrioWeb

Jogo de cartas de memória e dedução para jogar online com os amigos, inspirado nas regras do Trio.
Salas com código e senha, chat, modos Simples, Picante e Times, e regras ajustáveis pelo anfitrião.

## Rodar localmente

```bash
npm install
npm start        # http://localhost:3000
npm test
```

## Publicar (Render, grátis)

1. Entre em https://render.com com sua conta do GitHub.
2. New → Blueprint → escolha este repositório → Apply. O `render.yaml` já configura tudo.
3. O site fica em `https://trioweb-xxxx.onrender.com`.

No plano grátis o servidor dorme após 15 minutos sem uso e leva cerca de 1 minuto para acordar.
As salas ficam na memória: se o servidor reiniciar, as salas abertas somem.

## Regras (padrão)

- 36 cartas de 1 a 12, três de cada. Mãos ordenadas da menor para a maior; o resto fica virado no centro.
- Na sua vez, revele uma carta de cada vez: qualquer carta do centro, ou a menor/maior da mão de outro jogador (nesta versão, a própria mão não pode ser revelada).
- Três iguais: você ganha a trinca. Número diferente: a vez acaba e tudo volta ao lugar.
- Simples: 3 trincas vencem. Picante: 2 trincas ligadas (soma ou diferença 7). A trinca de 7 vence na hora.
- Times (4 ou 6): parceiros frente a frente, trincas compartilhadas, troca secreta de 1 carta no início e quando o adversário pontua.
