import { useEffect, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { SOLO_SETTINGS, type Level } from '@batalha-naval/rules';
import { newRoom, savedName } from '@ribeirolabs/multiplayer/client';
import { stayAwake } from './awake.ts';
import { HowCards } from './cards.tsx';
import { keepMatch, keepName, keptMatch, keptName } from './kept.ts';
import { newMatch, playLocal, type LocalMatch, type Standing } from './local.ts';
import { Match } from './match.tsx';
import { Choice, Sound, Switch, Title } from './parts.tsx';
import { Room } from './room-screen.tsx';
import { wakeSound } from './scene/sounds.ts';
import { Frame, TableProvider, useHomeBoard } from './table.tsx';
import { whyOf } from './words.ts';

/** GitHub Pages only serves files, so its build has no rooms to play in. */
const ONLINE = import.meta.env.MODE !== 'pages';

type Screen = { at: 'home' | 'friend' | 'computer' } | { at: 'code'; code: string; why?: string } | { at: 'room'; code: string; name: string } | { at: 'solo'; id: number; match: LocalMatch };

function first(): Screen {
  const code = new URLSearchParams(location.search).get('room');
  if (!code || !ONLINE) return { at: 'home' };
  const name = savedName('/', code);
  return name ? { at: 'room', code, name } : { at: 'code', code };
}

export function App() {
  const [screen, go] = useState(first), code = 'code' in screen ? screen.code : '';
  // The address holds the room, so that reloading the page comes back to it.
  const room = screen.at === 'room' ? code : '';
  useEffect(() => history.replaceState(null, '', room ? `?room=${encodeURIComponent(room)}` : location.pathname), [room]);
  useEffect(() => {
    // A phone counts a touch only once the finger is up.
    for (const name of ['pointerdown', 'pointerup', 'keydown']) addEventListener(name, wakeSound);
  }, []);
  const playing = screen.at === 'solo' || screen.at === 'room';
  useEffect(() => (playing ? stayAwake() : undefined), [playing]);
  const home = () => go({ at: 'home' });
  const solo = (standing: Standing) => {
    const match = playLocal(standing);
    // They left from the pause screen, and now asked to go on.
    match.act({ type: 'pause', on: false });
    go({ at: 'solo', id: Date.now(), match });
  };
  return (
    <TableProvider>
      {screen.at === 'home' && <Home go={go} />}
      {screen.at === 'friend' && <Friend onRoom={(code, name) => go({ at: 'room', code, name })} onBack={home} />}
      {screen.at === 'code' && <Code code={screen.code} why={screen.why} onRoom={(code, name) => go({ at: 'room', code, name })} onBack={home} />}
      {screen.at === 'computer' && <Computer onPlay={solo} onBack={home} />}
      {screen.at === 'solo' && <Solo key={screen.id} match={screen.match} onAgain={solo} onExit={home} />}
      {screen.at === 'room' && <Room code={screen.code} name={screen.name} onExit={home} onFail={(why) => go({ at: 'code', code: screen.code, why })} />}
    </TableProvider>
  );
}

const Menu = ({ children }: { children: ReactNode }) => {
  useHomeBoard();
  return <Frame aside top={<div className="bar"><Title /><Sound /></div>} panel={children} />;
};

function Home({ go }: { go(screen: Screen): void }) {
  return (
    <Menu>
      <div className="menu">
        {ONLINE ? <>
          <button className="yellow big" onClick={() => go({ at: 'friend' })}>Jogar com um amigo</button>
          <div className="row"><button className="blue" onClick={() => go({ at: 'code', code: '' })}>Tenho um código</button><button className="blue" onClick={() => go({ at: 'computer' })}>Computador</button></div>
        </> : <button className="yellow big" onClick={() => go({ at: 'computer' })}>Jogar contra o computador</button>}
      </div>
    </Menu>
  );
}

const Name = ({ name, onChange }: { name: string; onChange(name: string): void }) => (
  <label className="field">Seu nome<input value={name} maxLength={20} required autoComplete="nickname" onChange={(e) => onChange(e.target.value)} /></label>
);

function Friend({ onRoom, onBack }: { onRoom(code: string, name: string): void; onBack(): void }) {
  const [name, setName] = useState(keptName), [why, setWhy] = useState(''), [busy, setBusy] = useState(false);
  async function create(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    keepName(name.trim());
    setBusy(true);
    const answer = await newRoom('/');
    setBusy(false);
    if ('error' in answer) setWhy(whyOf(answer.error)); else onRoom(answer.code, name.trim());
  }
  return (
    <Menu>
      <form className="card" onSubmit={create}>
        <h2>Jogar com um amigo</h2>
        <p>Crie uma sala e mande o link para quem vai jogar com você.</p>
        <Name name={name} onChange={setName} />
        {why && <p role="alert">{why}</p>}
        <div className="row"><button type="button" className="blue" onClick={onBack}>Voltar</button><button className="yellow" disabled={busy || !name.trim()}>{busy ? 'Criando…' : 'Criar sala'}</button></div>
      </form>
    </Menu>
  );
}

function Code({ code: given, why, onRoom, onBack }: { code: string; why?: string; onRoom(code: string, name: string): void; onBack(): void }) {
  const [code, setCode] = useState(given.toUpperCase()), [name, setName] = useState(() => savedName('/', given) ?? keptName());
  const enter = (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) return;
    keepName(name.trim());
    onRoom(code.trim(), name.trim());
  };
  return (
    <Menu>
      <form className="card" onSubmit={enter}>
        <h2>Entrar numa sala</h2>
        <label className="field">Código<input className="code" value={code} required autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setCode(e.target.value.toUpperCase())} /></label>
        <Name name={name} onChange={setName} />
        {why && <p role="alert">{why}</p>}
        <div className="row"><button type="button" className="blue" onClick={onBack}>Voltar</button><button className="yellow" disabled={!code.trim() || !name.trim()}>Entrar</button></div>
      </form>
    </Menu>
  );
}

function Computer({ onPlay, onBack }: { onPlay(standing: Standing): void; onBack(): void }) {
  const [level, setLevel] = useState<Level>('easy'), [again, setAgain] = useState(false), [cards, setCards] = useState(false), [kept] = useState(keptMatch);
  return (
    <Menu>
      <div className="card">
        <h2>Contra o computador</h2>
        {kept && <button className="blue" onClick={() => onPlay(kept)}>Continuar a partida anterior</button>}
        <Choice<Level> label="Nível" value={level} options={[['easy', 'Fácil'], ['hard', 'Difícil']]} onChange={setLevel} />
        <Switch label="Acertou, atira de novo" on={again} onChange={setAgain} />
        <Switch label="Cartas especiais" on={cards} onChange={setCards} />
        <HowCards />
        <div className="row"><button className="blue" onClick={onBack}>Voltar</button><button className="yellow" onClick={() => onPlay(newMatch({ ...SOLO_SETTINGS, again: again ? 1 : 0, cards: cards ? 1 : 0 }, level))}>Jogar</button></div>
      </div>
    </Menu>
  );
}

function Solo({ match, onAgain, onExit }: { match: LocalMatch; onAgain(standing: Standing): void; onExit(): void }) {
  const view = useSyncExternalStore(match.subscribe, match.view), problem = useSyncExternalStore(match.subscribe, match.problem);
  useEffect(() => { keepMatch(view.phase === 'finished' ? null : match.standing()); }, [match, view]);
  const leave = (then: () => void) => () => { match.stop(); then(); };
  return (
    <Match
      view={view} names={['Você', 'Computador']} offset={0} act={match.act} problem={problem && whyOf(problem)} present solo
      warning="Dá para continuar depois, neste aparelho." onExit={leave(onExit)}
      again={<button className="yellow" onClick={leave(() => { const { game, level } = match.standing(); onAgain(newMatch(game.settings, level)); })}>Jogar de novo</button>}
    />
  );
}
