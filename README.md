# Batalha naval

Para duas pessoas online, ou uma contra o computador, no próprio aparelho.

Visual "Maleta": o brinquedo de plástico dos anos 80, em 3D com three.js.

| Onde | O quê |
|---|---|
| [`packages/rules`](packages/rules) | As regras e a mira do computador, sem rede, relógio nem tela |
| [`apps/web/src/room.ts`](apps/web/src/room.ts) | Liga as regras à lib [`@ribeirolabs/multiplayer`](https://github.com/ribeirolabs/multiplayer), que cuida de salas, códigos, reconexão e relógio |
| [`apps/web/src/local.ts`](apps/web/src/local.ts) | A partida contra o computador, sem servidor. `standing()` dá o que guardar para continuar depois |
| [`apps/web/src/match.tsx`](apps/web/src/match.tsx) | Posicionar a frota, batalha e fim. As outras telas: `app.tsx` (início) e `room-screen.tsx` (sala) |
| [`apps/web/src/cards.tsx`](apps/web/src/cards.tsx) | As cartas: desenhos, textos, a mão, a chegada e a troca. Jogar uma delas no tabuleiro fica em `match.tsx` |
| [`apps/web/src/awake.ts`](apps/web/src/awake.ts) | Não deixa a tela do celular apagar na sala e durante a partida. Igual ao do Pedrito e do Scoop |
| [`apps/web/src/scene`](apps/web/src/scene) | A mesa em 3D. `stage.ts` cuida da câmera e da fila de jogadas, `board.ts` de um tabuleiro e seus efeitos, `sounds.ts` dos sons, feitos na hora |
| [`apps/web/src/music`](apps/web/src/music) | A música da partida, também feita na hora. `tune.ts` tem as melodias, quem toca e a ordem, que muda sempre; `music.ts` toca, para no pause e abaixa nas explosões |
| [`apps/web/server`](apps/web/server) | O Worker da Cloudflare |

## Rodar

```
pnpm install
pnpm check                                                  # tipos, build e testes, com uma partida online inteira no Worker local
pnpm build && pnpm --filter @batalha-naval/web run server   # o jogo em http://localhost:8787
pnpm dev                                                    # em outro terminal: a página, com recarga
```

Se o estado, as ações ou a visão mudarem, aqui ou nas regras, aumente `version` em `room.ts`. As salas abertas nesse momento acabam.

## Publicar

Como no Pedrito, a Cloudflare se conecta a este repositório (Workers & Pages > Create > Import a repository):

| Campo | Valor |
|---|---|
| Project name | `batalha-naval` |
| Root directory | `apps/web` |
| Build command | `pnpm build` |
| Deploy command | `pnpm exec wrangler deploy` |

### GitHub Pages, provisório

https://ribeirolabs.github.io/games-battleship/ serve o branch `gh-pages`, só com o jogo contra o computador: o online precisa do Worker. A cada push na `main`, [`pages.yml`](.github/workflows/pages.yml) gera e publica essa versão.

## As regras

Uma partida é um JSON puro (`Game`). O servidor, ou `local.ts`, passa a hora e o sorteio.

| Função | Para quê |
|---|---|
| `createGame(settings, env)` | Começa a partida, com as duas frotas sorteadas |
| `step(game, event, env)` | A única forma de mudar a partida. Eventos: ação de um jogador, presença, saída, relógio |
| `wakeAt(game)` | Quando mandar o próximo evento de relógio |
| `viewFor(game, jogador)` | O que aquele jogador pode ver. **É a única coisa que pode ir ao navegador** |
| `decide(view, level, sorteio)` | O que o computador faz agora: posiciona, troca carta, joga carta ou atira (`aim`). Recebe a mesma visão que uma pessoa, então não trapaceia |

### Cartas especiais

Modo opcional: `settings.cards: 1`. As regras de cada uma estão em [`cards.ts`](packages/rules/src/cards.ts), e a origem delas na [pesquisa](https://claude.ai/artifact/JKXB6jSLfAoqVyNvwGSoe4).

| Carta | O que faz | Gasta o tiro? |
|---|---|---|
| `mirror`, Espelho | Escondido na sua água. Um tiro ali mostra a você o 3 × 3 em volta da mesma casa do adversário | Não |
| `mines`, Minas | Duas, escondidas na sua água. Quem atira em uma perde a próxima vez | Não |
| `manoeuvre`, Manobra | Um navio atingido uma única vez vai para outro lugar, consertado. O acerto antigo vira água | Sim |
| `sonar`, Sonar | Mostra um 2 × 2 do adversário e continua ligado: se um navio entrar ou sair dali, aparece | Sim |
| `salvo`, Salva | Um tiro a mais nesta vez | Não |

- A cada 5 tiros na água vem uma carta sorteada, diferente das que estão na mão, e vai direto para ela (`dealt`, em `moves`). A mão tem no máximo 2.
- Com a mão cheia, a carta fica em `view.cards.offer` e a partida espera (`view.choosing`) até a ação `swap` dizer qual sai, ou `null` para ficar com as que tem.
- A ação `card` joga uma, antes do primeiro tiro da vez (`view.turn.mayPlay`).
- `seas[x].seen` são as casas mostradas sem tiro. As do Sonar estão sempre como são agora. `old`, só no que o Espelho mostrou: um navio mudou de lugar depois, então pode não ser mais assim.
- `seas[x].traps`: no seu mar, todas as suas; no do adversário, só as que já levaram tiro.
- `canHide`, `manoeuvresFor` e `squareAt` dizem à tela onde cada carta pode ir.

`moves`, na visão, conta o que acabou de acontecer. As animações não dependem dele: comparam a visão nova com a que está na mesa, porque uma visão pode se perder sem sinal.

## Decisões que podem mudar

- Mar de 10 × 10 e cinco navios: 5, 4, 3, 3 e 2 casas. Eles podem encostar, mas não ficar um sobre o outro.
- Um tiro por vez, acertando ou não. No lobby dá para ligar "acertou, atira de novo" (`again`).
- Quem atira sabe se acertou e, quando afunda, qual navio e onde ele estava. Um acerto não diz em qual navio foi.
- Os dois posicionam ao mesmo tempo, em 90 s. Quem começa é sorteado.
- Online, 30 s por tiro. Acabou o tempo, sai um tiro sorteado, para toda partida ter fim. Contra o computador não há relógio.
- Um ausente atira sozinho, assim, após 5 s (a sala espera 60 s sem sinal antes de contar alguém como ausente). Com os dois ausentes, a partida para.
- Pausa: para o jogo para os dois, a qualquer momento. Contra o computador, sem limite. Online, cada um pode pausar 2 vezes por partida, por até 2 minutos; só quem pausou volta antes disso. O tabuleiro fica coberto, e o relógio continua de onde estava (com 5 s, no mínimo).
- Quem é tirado da sala durante a partida perde. Ninguém assiste: a sala tem dois lugares.
- No fim, as duas frotas aparecem.
- Cartas: o adversário vê quando você joga Manobra, Sonar ou Salva. Do Sonar, não sabe para onde você olhou; da Manobra, sabe qual acerto virou água. De Espelho e Minas, só sabe que algo foi escondido, não o quê nem onde.
- Duas minas na mesma vez custam uma vez só. Quem acerta uma mina no primeiro tiro da Salva ainda dá o segundo.
- Online, a troca com a mão cheia tem 20 s. Acabou o tempo, a mão fica como estava. Quem joga depois de uma carta chegar ganha 4 s, o tempo da animação.
- Jogar uma carta não aumenta o tempo da vez. O segundo tiro da Salva tem um relógio novo.
