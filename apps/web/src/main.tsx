// A bare page to try the game on, until the design is chosen. Only `room.ts` and `local.ts` are meant to stay.
import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import {
  CELLS, cellsOf, FLEET, isLegal, otherOf, randomFleet, SIZE, SOLO_SETTINGS,
  type Action, type Fleet, type GameView, type Level, type SeaView,
} from '@batalha-naval/rules';
import { newRoom, savedName } from '@ribeirolabs/multiplayer/client';
import { useRoom } from '@ribeirolabs/multiplayer/react';
import { newMatch, playLocal, type LocalMatch } from './local.ts';
import { game, type RoomAction, type RoomView } from './room.ts';

const SHIPS = ['Porta-aviões', 'Encouraçado', 'Cruzador', 'Submarino', 'Destróier'];
const nameOf = (cell: number) => `${String.fromCharCode(65 + (cell % SIZE))}${Math.floor(cell / SIZE) + 1}`;

function App() {
  const [name, setName] = useState(''), [code, setCode] = useState(new URLSearchParams(location.search).get('room') ?? '');
  const [problem, setProblem] = useState(''), [online, setOnline] = useState(false), [solo, setSolo] = useState<LocalMatch | null>(null);
  const play = (level: Level) => setSolo(playLocal(newMatch(SOLO_SETTINGS, level)));
  if (solo) return <Solo match={solo} onExit={() => { solo.stop(); setSolo(null); }} />;
  if (online) return <Online code={code} name={name.trim()} onExit={() => setOnline(false)} />;
  return (
    <main>
      <h1>Batalha naval</h1>
      <p>Página de teste, sem visual.</p>
      <p>
        <button onClick={() => play('easy')}>Contra o computador (fácil)</button>{' '}
        <button onClick={() => play('hard')}>Contra o computador (difícil)</button>
      </p>
      <p>
        <label>Nome <input value={name} onChange={(e) => setName(e.target.value)} /></label>{' '}
        <button disabled={!name.trim()} onClick={async () => {
          const answer = await newRoom('/');
          if ('error' in answer) return setProblem(answer.error);
          setCode(answer.code);
          setOnline(true);
        }}>Criar sala</button>
      </p>
      <p>
        <label>Código <input value={code} onChange={(e) => { setCode(e.target.value); setName(savedName('/', e.target.value) ?? name); }} /></label>{' '}
        <button disabled={!name.trim() || !code} onClick={() => setOnline(true)}>Entrar</button>
      </p>
      <p role="alert">{problem}</p>
    </main>
  );
}

function Solo({ match, onExit }: { match: LocalMatch; onExit(): void }) {
  const view = useSyncExternalStore(match.subscribe, match.view), problem = useSyncExternalStore(match.subscribe, match.problem);
  return <main><Match view={view} names={['Você', 'Computador']} offset={0} act={match.act} /><p role="alert">{problem}</p><button onClick={onExit}>Sair</button></main>;
}

function Online({ code, name, onExit }: { code: string; name: string; onExit(): void }) {
  const { link, room, view, problem, clockOffset, send, leave, retry } = useRoom<RoomView, RoomAction>({ server: '/', code, name, gameVersion: game.version });
  const why = typeof problem === 'string' ? problem : problem?.refused;
  if (link === 'closed') return <main><p role="alert">{why ?? 'Você saiu'}</p>{problem === 'elsewhere' && <button onClick={retry}>Jogar aqui</button>}<button onClick={onExit}>Voltar</button></main>;
  if (!room || !view) return <p>Conectando…</p>;
  const host = room.creator === room.you;
  return (
    <main>
      <h1>Sala {code.toUpperCase()}</h1>
      {link === 'lost' && <p>Sem sinal. Tentando de novo…</p>}
      <p>{room.seats.map((s) => s.name + (s.connected ? '' : ' (sem sinal)')).join(' × ')}</p>
      {view.match
        ? <Match view={view.match} names={view.people.map((p) => p.name)} offset={clockOffset} act={(action) => send({ type: 'play', action })} />
        : host ? (
          <>
            <label><input type="checkbox" checked={view.settings.again === 1} onChange={(e) => send({ type: 'settings', settings: { ...view.settings, again: e.target.checked ? 1 : 0 } })} /> Acertou, atira de novo</label>{' '}
            <button onClick={() => send({ type: 'start' })}>Começar</button>
          </>
        ) : <p>Esperando o anfitrião começar…</p>}
      {view.match?.phase === 'finished' && host && <button onClick={() => send({ type: 'again' })}>Jogar de novo</button>}
      <p role="alert">{why}</p>
      <button onClick={leave}>Sair</button>
    </main>
  );
}

function Match({ view, names, offset, act }: { view: GameView; names: string[]; offset: number; act(action: Action): void }) {
  const { you, phase, turn, seas, winner, moves } = view, other = otherOf(you);
  const shot = moves.find((m) => m.type === 'fired');
  return (
    <>
      <p role="status">
        {phase === 'place' ? 'Posicione seus navios' : turn ? (turn.player === you ? 'Sua vez' : `Vez de ${names[turn.player]}`) : winner === you ? 'Você venceu!' : `${names[other]} venceu`}
        {view.deadline !== null && <Clock until={view.deadline - offset} />}
      </p>
      {shot && <p>{names[shot.player]}: {nameOf(shot.cell)}, {shot.sunk !== null ? `afundou ${SHIPS[shot.sunk]}` : shot.hit ? 'acertou' : 'água'}{shot.auto && ' (tempo esgotado)'}</p>}
      {phase === 'place' ? <Placing sea={seas[you]} act={act} /> : (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 }}>
          <section><h2>{names[other]}</h2><Sea sea={seas[other]} label="Mar do adversário" onCell={turn?.player === you ? (cell) => act({ type: 'fire', turn: turn.id, cell }) : undefined} /></section>
          <section><h2>{names[you]}</h2><Sea sea={seas[you]} label="Seu mar" /></section>
        </div>
      )}
    </>
  );
}

/** Pick a ship, then tap where its first cell goes. The server gets each legal fleet, so that running out of time keeps it. */
function Placing({ sea, act }: { sea: SeaView; act(action: Action): void }) {
  const [fleet, setFleet] = useState<Fleet>(sea.fleet!), [ship, setShip] = useState(0), legal = isLegal(fleet);
  const change = (next: Fleet) => {
    setFleet(next);
    if (isLegal(next)) act({ type: 'place', fleet: next, ready: false });
  };
  const move = (to: Partial<Fleet[number]>) => change(fleet.map((berth, i) => (i === ship ? { ...berth, ...to } : berth)));
  return (
    <>
      <p>
        {SHIPS.map((name, i) => <button key={name} aria-pressed={ship === i} disabled={sea.ready} onClick={() => setShip(i)}>{ship === i ? '▶ ' : ''}{name} ({FLEET[i]!.length})</button>)}
        {' '}<button disabled={sea.ready} onClick={() => move({ down: !fleet[ship]!.down })}>Girar</button>
        {' '}<button disabled={sea.ready} onClick={() => change(randomFleet((below) => Math.floor(Math.random() * below)))}>Sortear</button>
        {' '}<button disabled={!legal} onClick={() => act({ type: 'place', fleet, ready: !sea.ready })}>{sea.ready ? 'Mudar' : 'Pronto'}</button>
        {!legal && ' Posição inválida'}
      </p>
      <Sea sea={{ ...sea, fleet }} label="Seu mar" onCell={sea.ready ? undefined : (cell) => move({ cell })} />
    </>
  );
}

function Sea({ sea, label, onCell }: { sea: SeaView; label: string; onCell?: (cell: number) => void }) {
  const ships = new Map((sea.fleet ?? sea.sunk).flatMap((berth, i) => (berth ? (cellsOf(FLEET[i]!.length, berth) ?? []).map((cell) => [cell, i + 1] as const) : [])));
  return (
    <div role="group" aria-label={label} style={{ display: 'grid', gridTemplateColumns: `repeat(${SIZE}, 30px)` }}>
      {Array.from({ length: CELLS }, (_, cell) => {
        const hit = sea.hits.includes(cell), miss = sea.misses.includes(cell);
        return <button key={cell} aria-label={`${nameOf(cell)}${hit ? ' acerto' : miss ? ' água' : ''}`} style={{ height: 30, padding: 0, background: hit ? '#f99' : ships.has(cell) ? '#ccc' : '#fff' }} disabled={!onCell || hit || miss} onClick={() => onCell?.(cell)}>{hit ? 'X' : miss ? '•' : ships.get(cell) ?? ''}</button>;
      })}
    </div>
  );
}

function Clock({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  return <> ({Math.max(0, Math.ceil((until - now) / 1000))} s)</>;
}

createRoot(document.getElementById('root')!).render(<App />);
