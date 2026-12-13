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
- Na sua vez, revele uma carta de cada vez: qualquer carta do centro, ou a menor/maior de qualquer mão (inclusive a sua).
- Três iguais: você ganha a trinca. Número diferente: a vez acaba e tudo volta ao lugar.
- Simples: 3 trincas vencem. Picante: 2 trincas ligadas (soma ou diferença 7). A trinca de 7 vence na hora.
- Times (4 ou 6): parceiros frente a frente, trincas compartilhadas, troca secreta de 1 carta no início e quando o adversário pontua.

## CI/CD

- **CI:** o GitHub Actions (`.github/workflows/ci.yml`) roda os testes e um teste de fumaça do servidor a cada push na `main` e em todo pull request.
- **CD:** o Render publica sozinho (`autoDeployTrigger: checksPass` no `render.yaml`) somente quando os checks do commit passam. Se os testes falharem, nada vai ao ar.
- Fluxo do dia a dia: edite, faça commit e push. Não precisa abrir o Render.
