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

- **1x1** — 30 cartas de 1 a 10, três de cada. Cada jogador recebe 10 e outras 10 ficam no centro. O 5 substitui o 7 na vitória imediata e nas ligações do Picante. Espectadores não contam para o 1x1.
- **3 a 6 jogadores** — 36 cartas de 1 a 12, três de cada. Mãos ordenadas da menor para a maior; o resto fica virado no centro.
- Na sua vez, revele uma carta de cada vez: qualquer carta do centro, ou a menor/maior de qualquer mão (inclusive a sua).
- Três iguais: você ganha a trinca. Número diferente: a vez acaba e tudo volta ao lugar.
- Simples: 3 trincas vencem. Picante: 2 trincas ligadas (soma ou diferença 5 no 1x1 e 7 nas demais partidas). A trinca desse número vence na hora.
- Times (4 ou 6): parceiros frente a frente, trincas compartilhadas, troca secreta de 1 carta no início e quando o adversário pontua.

## Eventos da mesa

O anfitrião pode ajustar os eventos na sala ou durante a partida. Desmarcar um evento preserva o valor escolhido. Uma chance de 0% também desativa o evento.

- Arara, macaco e onça começam com 11% cada quando ligados.
- Todos os eventos têm dois modos de frequência. Em **Por turnos**, escolha de 1 a 20 trocas de turno desde o início da partida (0 desliga). Os intervalos sugeridos são 3 para arara, 4 para ventania, 5 para macaco e 6 para onça. Só a ventania começa nesse modo. Em **Porcentagem**, a chance inicial da ventania é de 25%.
- Os intervalos têm prioridade sobre o sorteio. Quando coincidem, ocorre o evento fixo há mais tempo sem aparecer, com preferência inicial pela ventania em empates. O outro aguarda o próximo múltiplo do intervalo.
- Depois da troca do macaco ou da onça, cada participante vê os números da carta que saiu e da que entrou na própria mão. A carta recebida fica marcada até a próxima troca de turno, mesmo se os números forem iguais.
- Há um sorteio por troca de turno sem evento fixo nem troca de equipe. Só participam os eventos possíveis naquele momento. Se a soma for 70%, sobram 30% sem evento. Acima de 100%, as chances são proporcionais. Por exemplo, 80 e 40 viram aproximadamente 66,7% e 33,3%.
- Alterações valem para os próximos eventos. Uma cena ou troca em curso termina normalmente.

## CI/CD

- **CI:** o GitHub Actions (`.github/workflows/ci.yml`) roda os testes e um teste de fumaça do servidor a cada push na `main` e em todo pull request.
- **CD:** o Render publica sozinho (`autoDeployTrigger: checksPass` no `render.yaml`) somente quando os checks do commit passam. Se os testes falharem, nada vai ao ar.
- Fluxo do dia a dia: edite, faça commit e push. Não precisa abrir o Render.

## Cartada e acessibilidade

Em **Regras da sala**, o anfitrião pode ativar **Cartada**. Na vez de outro jogador, use **Preparar Cartada**, marque as cartas e confirme. Selecione cartas do centro ou das pontas das mãos, respeitando as regras da sala. Cada ponta selecionada libera a próxima. A quantidade de cartas acompanha a configuração de cópias.

- Vale a ordem em que o servidor recebe as confirmações válidas. Começar a selecionar não reserva lugar. A latência da conexão pode influenciar a ordem.
- A jogada normal termina primeiro. Se encerrar a partida, nenhuma Cartada é executada. Se retirar uma das cartas selecionadas, passa a valer a próxima confirmação válida.
- Uma única Cartada é revelada por transição. Apenas o autor dessa tentativa gasta a ficha única da partida. Um acerto pontua normalmente, sem turno extra. Um erro pula a próxima vez do autor.
- Em times, as trocas decorrentes das duas pontuações são feitas depois da Cartada, uma vez por equipe elegível.

Em **Ajustes**, cada jogador pode ativar jazz instrumental, regular seu volume, usar cartas de alto contraste com números ampliados ou reduzir o movimento. O botão de som silencia também a música. O navegador guarda essas preferências. As cartas interativas aceitam Enter ou espaço.

## Segurança e operação

O servidor é a autoridade de cada partida. A identidade vem da conexão ativa, a visão é individual e as ações informam a partida e a rodada. Revelações também informam a etapa da vez. Reconexões giram a credencial, que fica no navegador apenas durante a sessão da aba. Após 30 minutos offline a credencial expira. Sair explicitamente revoga o acesso. Uma sala pública continua aberta a quem tiver o código. Para partidas privadas, defina uma senha e compartilhe-a separadamente.

### Publicação

- O protocolo mudou. Publique fora de partidas ativas e recarregue as abas após o deploy. Salas, cotas e sessões ficam na memória de uma única instância.
- O serviço deve receber tráfego público por HTTPS/WSS. Na Render, mantenha a terminação TLS do domínio. Para desenvolvimento HTTP use localhost ou 127.0.0.1.
- A variável opcional `ALLOWED_ORIGINS` aceita origens HTTPS exatas separadas por vírgulas, sem caminho nem barra final. Sem ela, a origem HTTPS segue o host da requisição. Configure apenas os domínios que hospedam o jogo. O cliente e o servidor usam a mesma origem.
- Por padrão, o endereço de rede é o do par TCP. Se houver um proxy, clientes podem compartilhar a cota. Configure `TRUST_PROXY_HOPS` apenas depois de confirmar o número de saltos confiáveis, a partir da direita de X-Forwarded-For, e que não há acesso direto à origem. Não confie em cabeçalhos arbitrários.
- A CI instala dependências com o lockfile, exige auditoria npm de produção abaixo da gravidade alta, testes e resposta saudável em /health. Configure a proteção da branch principal e o requisito do check Testes no GitHub se desejar impedir merges sem validação. Essas configurações pertencem ao administrador do repositório.

### Limites iniciais por processo

| Recurso | Limite |
| --- | --- |
| Salas e membros | 150 salas, 20 pessoas por sala, até 6 jogadores |
| Conexões | 500 globais, 40 por endereço de rede |
| Entrada | 40 solicitações por minuto por endereço, incluindo no máximo 8 criações e 12 verificações de senha de entrada |
| Mensagens recebidas | 8 KiB por pacote, 30 eventos por conexão a cada 5 segundos e 300 por endereço no mesmo intervalo |
| Chat | 300 caracteres, 8 envios por 10 segundos e intervalo mínimo de 400 ms |
| Salas sem atividade | 30 minutos vazias ou 3 horas sem ação recebida, mais até 1 minuto de coleta |

As cotas usam reposição gradual. Os valores são pontos de partida. Observe usuários em redes compartilhadas antes de ajustar. Os limites da aplicação complementam a proteção de infraestrutura. Eles não garantem disponibilidade diante de um ataque distribuído.

### Monitoramento opcional

Defina `METRICS_TOKEN` como segredo de ambiente na Render, com pelo menos 32 caracteres aleatórios. Não coloque o segredo no Git, em links ou no chat. Enquanto a variável estiver ausente ou curta, as rotas de monitoramento ficam desativadas.

Abra `/internal/monitor.html` pelo domínio HTTPS do jogo e informe a chave. A interface só consulta dados após autenticação com Bearer em `/internal/metrics`. A página mantém a chave na memória até encerrar a consulta ou sair da página. A primeira amostra de desempenho leva até um minuto. Contadores são zerados a cada reinicialização.

Os logs agregados `trio.security` sinalizam pressão de CPU, memória, atrasos do event loop, erros internos e picos de rejeições. Essas ocorrências pedem análise e não constituem prova de trapaça. O painel mede tempo de processamento do servidor, sem medir a latência de rede de cada jogador. Notificações externas dependem de integração com o provedor de logs.
