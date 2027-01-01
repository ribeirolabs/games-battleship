# Batalha naval

Para duas pessoas online, ou uma contra o computador, no próprio aparelho.

Visual "Maleta": o brinquedo de plástico dos anos 80, em 3D com three.js.

| Onde | O quê |
|---|---|
| [`packages/rules`](packages/rules) | As regras e a mira do computador, sem rede, relógio nem tela |
| [`apps/web/src/room.ts`](apps/web/src/room.ts) | Liga as regras à lib [`@ribeirolabs/multiplayer`](https://github.com/ribeirolabs/multiplayer), que cuida de salas, códigos, reconexão e relógio |
| [`apps/web/src/local.ts`](apps/web/src/local.ts) | A partida contra o computador, sem servidor. `standing()` dá o que guardar para continuar depois |
| [`apps/web/src/match.tsx`](apps/web/src/match.tsx) | Posicionar a frota, batalha e fim. As outras telas: `app.tsx` (início) e `room-screen.tsx` (sala) |
| [`apps/web/src/scene`](apps/web/src/scene) | A mesa em 3D. `stage.ts` cuida da câmera e da fila de jogadas, `board.ts` de um tabuleiro e seus efeitos, `sounds.ts` dos sons, feitos na hora |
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

## As regras

Uma partida é um JSON puro (`Game`). O servidor, ou `local.ts`, passa a hora e o sorteio.

| Função | Para quê |
|---|---|
| `createGame(settings, env)` | Começa a partida, com as duas frotas sorteadas |
| `step(game, event, env)` | A única forma de mudar a partida. Eventos: ação de um jogador, presença, saída, relógio |
| `wakeAt(game)` | Quando mandar o próximo evento de relógio |
| `viewFor(game, jogador)` | O que aquele jogador pode ver. **É a única coisa que pode ir ao navegador** |
| `aim(view, level, sorteio)` | Onde o computador atira. Recebe a mesma visão que uma pessoa, então não trapaceia |

`moves`, na visão, conta o que acabou de acontecer. As animações não dependem dele: comparam a visão nova com a que está na mesa, porque uma visão pode se perder sem sinal.

## Decisões que podem mudar

- Mar de 10 × 10 e cinco navios: 5, 4, 3, 3 e 2 casas. Eles podem encostar, mas não ficar um sobre o outro.
- Um tiro por vez, acertando ou não. No lobby dá para ligar "acertou, atira de novo" (`again`).
- Quem atira sabe se acertou e, quando afunda, qual navio e onde ele estava. Um acerto não diz em qual navio foi.
- Os dois posicionam ao mesmo tempo, em 90 s. Quem começa é sorteado.
- Online, 30 s por tiro. Acabou o tempo, sai um tiro sorteado, para toda partida ter fim. Contra o computador não há relógio.
- Um ausente atira sozinho, assim, após 5 s (a sala espera 60 s sem sinal antes de contar alguém como ausente). Com os dois ausentes, a partida para.
- Quem é tirado da sala durante a partida perde. Ninguém assiste: a sala tem dois lugares.
- No fim, as duas frotas aparecem.
