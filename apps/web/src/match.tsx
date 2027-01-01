import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { FLEET, isLegal, otherOf, randomFleet, SIZE, type Action, type Berth, type Fleet, type GameView } from '@batalha-naval/rules';
import { Clock, Exit, FleetList, SmallSea, Sound } from './parts.tsx';
import type { Impact } from './scene/board.ts';
import { sounds } from './scene/sounds.ts';
import { cellsOfShip, nameOf, settle, SHIPS, type Shot } from './sea.ts';
import { Frame, useTable } from './table.tsx';

interface MatchProps {
  view: GameView;
  /** By player. */
  names: string[];
  /** The server's clock minus this one's, ms. */
  offset: number;
  act(action: Action): void;
  problem: string | null;
  /** Against the computer: it is not a name. */
  solo?: boolean;
  /** The other one is there. */
  present: boolean;
  /** What leaving halfway means. */
  warning: string;
  onExit(): void;
  /** What to offer next, at the end. */
  again: ReactNode;
}

const STEPS: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const within = (n: number, most = SIZE - 1) => Math.max(0, Math.min(most, n));
/** With its first cell there, or as near as fits the board. */
const fitted = (ship: number, column: number, row: number, down: boolean): Berth => {
  const most = SIZE - FLEET[ship]!.length;
  return { cell: within(row, down ? most : undefined) * SIZE + within(column, down ? undefined : most), down };
};

export function Match(props: MatchProps) {
  const { view } = props, table = useTable();
  // The screens follow what is on the table, so that no text tells a shot before it lands.
  const [laid, setShown] = useState<GameView | null>(null), shown = laid ?? view, [said, setSaid] = useState<Said | null>(null);
  useEffect(() => {
    if (!table) return;
    table.forget();
    table.onShown = setShown;
    table.onImpact = (what, shot, mine) => setSaid({ what, shot, mine });
    return () => { table.onShown = table.onImpact = () => {}; };
  }, [table]);
  useEffect(() => table?.show(view), [table, view]);
  return shown.phase === 'place' ? <Placing {...props} laid={!!laid} /> : <Battle {...props} shown={shown} said={said} />;
}

interface Said { what: Impact; shot: Shot; mine: boolean }

function Bar({ title, note, view, offset, warning, onExit }: Pick<MatchProps, 'view' | 'offset' | 'onExit'> & { title: string; note: string; warning: string | null }) {
  return (
    <div className="bar">
      <div className="status" role="status"><h1>{title}</h1><p>{note}</p></div>
      <span className="tools">{view.deadline !== null && <Clock until={view.deadline - offset} />}<Sound /><Exit warning={warning} onExit={onExit} /></span>
    </div>
  );
}

// ---- Placing the fleet

interface Drag { ship: number; /** Which of its cells is under the finger. */ part: number; x: number; y: number; moved: boolean }

function Placing({ view, names, offset, act, problem, present, solo, warning, onExit, laid }: MatchProps & { /** The ships are on the board. */ laid: boolean }) {
  const sea = view.seas[view.you], table = useTable(), other = names[otherOf(view.you)]!, { ready } = sea;
  const [fleet, setFleet] = useState<Fleet>(sea.fleet!), [chosen, setChosen] = useState(0), [draft, setDraft] = useState<Fleet | null>(null), drag = useRef<Drag | null>(null);
  const legal = !draft || isLegal(draft);

  useEffect(() => {
    table?.setFleet(draft ?? fleet, draft && chosen);
    FLEET.forEach((_, ship) => table?.mine.paint(ship, ready || ship !== chosen ? 'plain' : legal ? 'held' : 'bad'));
  }, [table, laid, fleet, draft, chosen, ready, legal]);

  // The server gets each new fleet, so that running out of time keeps it.
  const put = (next: Fleet) => { setFleet(next); sounds.drop(); act({ type: 'place', fleet: next, ready: false }); };
  const turn = (ship: number) => {
    const { cell, down } = fleet[ship]!;
    put(settle(fleet, ship, fitted(ship, cell % SIZE, Math.floor(cell / SIZE), !down)));
  };

  const down = (e: PointerEvent) => {
    const at = !ready && e.isPrimary ? table?.cellAt(table.mine, e.clientX, e.clientY) : null;
    if (!at) return;
    const cell = at.row * SIZE + at.column, ship = fleet.findIndex((berth, i) => cellsOfShip(i, berth).includes(cell));
    if (ship < 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { ship, part: cellsOfShip(ship, fleet[ship]!).indexOf(cell), x: e.clientX, y: e.clientY, moved: false };
    setChosen(ship);
    setDraft(fleet);
    sounds.lift();
  };
  const move = (e: PointerEvent) => {
    const held = drag.current;
    if (!held || !e.isPrimary) return;
    held.moved ||= Math.hypot(e.clientX - held.x, e.clientY - held.y) > 8;
    const at = held.moved && table?.cellAt(table.mine, e.clientX, e.clientY, true);
    if (!at) return;
    const old = (draft ?? fleet)[held.ship]!, berth = fitted(held.ship, at.column - (old.down ? 0 : held.part), at.row - (old.down ? held.part : 0), old.down);
    if (berth.cell !== old.cell) setDraft(fleet.map((one, i) => (i === held.ship ? berth : one)));
  };
  const up = (e: PointerEvent) => {
    const held = drag.current;
    if (!held || !e.isPrimary) return;
    drag.current = null;
    setDraft(null);
    if (e.type === 'pointercancel') return;
    if (held.moved) put(settle(fleet, held.ship, draft![held.ship]!)); else turn(held.ship);
  };
  const key = (e: KeyboardEvent) => {
    const way = STEPS[e.key], ship = Number(e.key) - 1;
    if (ready || !(way || FLEET[ship] || e.key === ' ' || e.key === 'Enter')) return;
    e.preventDefault();
    if (FLEET[ship]) return setChosen(ship);
    if (!way) return turn(chosen);
    // To the first free place that way, over the ships between.
    const { cell, down } = fleet[chosen]!;
    for (let n = 1; n < SIZE; n++) {
      const column = (cell % SIZE) + way[0] * n, row = Math.floor(cell / SIZE) + way[1] * n, next = fleet.map((one, i) => (i === chosen ? { cell: row * SIZE + column, down } : one));
      if (column >= 0 && column < SIZE && row >= 0 && isLegal(next)) return put(next);
    }
  };

  const title = ready ? 'Tudo pronto' : 'Sua frota';
  const note = problem ?? (ready ? `Esperando ${other}…` : !present ? `${other} está sem sinal` : view.seas[otherOf(view.you)].ready && !solo ? `${other} já está pronto` : 'Arraste para mover, toque para girar');
  return (
    <Frame
      top={<Bar title={title} note={note} view={view} offset={offset} warning={warning} onExit={onExit} />}
      panel={
        <div className="panel">
          <p className="ship" aria-live="polite">{ready ? 'Sua frota está no mar' : <>{SHIPS[chosen]}: {FLEET[chosen]!.length} casas, em {nameOf((draft ?? fleet)[chosen]!.cell)}</>}</p>
          <div className="row">
            <button className="blue" disabled={ready} onClick={() => turn(chosen)}>Girar</button>
            <button className="blue" disabled={ready} onClick={() => put(randomFleet((below) => Math.floor(Math.random() * below)))}>Sortear</button>
          </div>
          <button className={ready ? 'blue big' : 'yellow big'} onClick={() => act({ type: 'place', fleet, ready: !ready })}>{ready ? 'Mudar a frota' : 'Pronto'}</button>
        </div>
      }
    >
      <div
        className="touch placing" tabIndex={0} role="application" aria-label="Seu mar. Teclas 1 a 5 escolhem o navio, as setas movem e Enter gira."
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}
      />
    </Frame>
  );
}

// ---- Shooting

function Battle({ view, shown, said, names, offset, act, problem, present, solo, warning, onExit, again }: MatchProps & { shown: GameView; said: Said | null }) {
  const { you, turn, seas, phase, winner } = shown, table = useTable(), other = names[otherOf(you)]!, of = solo ? 'do computador' : `de ${other}`, theirs = seas[otherOf(you)], mine = seas[you];
  const [aimed, setAimed] = useState<number | null>(null), [sent, setSent] = useState(false);
  const yours = phase === 'battle' && shown === view && turn?.player === you, fired = (cell: number) => theirs.hits.includes(cell) || theirs.misses.includes(cell);
  const over = yours ? aimed : null, target = over !== null && !fired(over) ? over : null;

  // While a shot flies, the frame stays until it lands.
  useEffect(() => { if (!sent) table?.aim(over); }, [table, over, sent]);
  useEffect(() => { setSent(false); setAimed(null); }, [turn?.id, problem]);
  useEffect(() => {
    if (!sent) return;
    // No answer: let them try again.
    const timer = setTimeout(() => shown === view && setSent(false), 4_000);
    return () => clearTimeout(timer);
  }, [sent, shown, view]);

  const aim = (cell: number) => { if (yours && !sent && !fired(cell)) { setAimed(cell); sounds.aim(); } };
  const fire = () => { if (target !== null && !sent) { setSent(true); act({ type: 'fire', turn: turn!.id, cell: target }); } };
  const tap = (e: PointerEvent) => {
    const at = table?.cellAt(table.theirs, e.clientX, e.clientY);
    if (at) aim(at.row * SIZE + at.column);
  };
  const key = (e: KeyboardEvent) => {
    const way = STEPS[e.key];
    if (!way && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (!way) return fire();
    if (!yours || sent) return;
    // The arrows also go over the cells already shot, or those would be a wall.
    setAimed(aimed === null ? 44 : within(Math.floor(aimed / SIZE) + way[1]) * SIZE + within((aimed % SIZE) + way[0]));
    sounds.aim();
  };

  const title = phase === 'finished' ? (winner === you ? 'Você venceu!' : 'Você perdeu') : turn?.player === you ? 'Sua vez' : solo ? 'Vez do rival' : `Vez de ${other}`;
  const shots = theirs.hits.length + theirs.misses.length;
  const note = problem ?? (!present ? (phase === 'finished' ? `${other} saiu da partida` : `${other} está sem sinal`) : said ? tell(said, other) : turn?.player === you ? 'Toque numa casa para mirar' : `${other} está mirando…`);
  return (
    <Frame
      top={<Bar title={title} note={note} view={view} offset={offset} warning={phase === 'finished' ? null : warning} onExit={onExit} />}
      panel={
        <div className="panel battle">
          <div className="seas"><SmallSea sea={mine} /><FleetList title={`Frota ${of}`} sea={theirs} /></div>
          {phase === 'finished' ? (
            <div className="end">
              <p>{shots} {shots === 1 ? 'tiro' : 'tiros'}, {shots ? Math.round((theirs.hits.length / shots) * 100) : 0}% de acerto</p>
              <div className="row"><button className="blue" onClick={onExit}>Sair</button>{again}</div>
            </div>
          ) : <button className="red big" disabled={target === null || sent} onClick={fire}>{sent ? 'Fogo!' : !yours ? 'Espere a sua vez' : over === null ? 'Escolha uma casa' : target === null ? `Já atirou em ${nameOf(over)}` : `Atirar em ${nameOf(target)}`}</button>}
          <FleetList title="Sua frota" sea={mine} />
        </div>
      }
    >
      <div className="touch" tabIndex={0} role="application" aria-label={`Mar ${of}. As setas miram${aimed === null ? '' : `, agora em ${nameOf(aimed)}`}, Enter atira.`} onPointerDown={tap} onKeyDown={key} />
      {said?.what === 'sunk' && <p key={`${said.mine}-${said.shot.cell}`} className={said.mine ? 'shout lost' : 'shout'} aria-hidden="true">{said.mine ? 'Perdeu!' : 'Afundou!'}<small>{SHIPS[said.shot.sunk!]}</small></p>}
    </Frame>
  );
}

function tell({ what, shot, mine }: Said, other: string): string {
  const cell = nameOf(shot.cell), who = mine ? other : 'Você';
  return what === 'miss' ? `${who} atirou em ${cell}: água` : what === 'hit' ? `${who} acertou em ${cell}` : `${who} afundou o ${SHIPS[shot.sunk!]}`;
}
