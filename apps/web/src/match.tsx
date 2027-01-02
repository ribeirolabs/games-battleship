import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { canHide, FLEET, hitsOn, isLegal, manoeuvresFor, otherOf, randomFleet, SIZE, squareAt, type Action, type Berth, type Card, type Fleet, type GameView, type Play, type SeaView } from '@batalha-naval/rules';
import { CARD_TEXT, CardArt, cardNews, Hand, Played, type CardNews } from './cards.tsx';
import { Clock, Exit, FleetStrip, Sound, type Blow } from './parts.tsx';
import { PauseButton, PauseScreen } from './pause.tsx';
import type { Impact } from './scene/board.ts';
import { sounds } from './scene/sounds.ts';
import { cellsOfShip, nameOf, settle, SHIPS, type Shot } from './sea.ts';
import { Frame, useTable } from './table.tsx';

/** Ways to lay out the battle, to compare. top: fleet above, hand and button below. tap: no button, hand and fleet below. peek: the fleet only when it is hit. */
export type Layout = 'top' | 'tap' | 'peek';

interface MatchProps {
  layout?: Layout;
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
  const [fresh, setFresh] = useState<Said | null>(null), [card, setCard] = useState<News | null>(null), names = useRef(''), count = useRef(0);
  names.current = props.names[otherOf(view.you)]!;
  useEffect(() => {
    if (!table) return;
    table.forget();
    table.onShown = (next) => { setShown(next); setFresh(null); };
    table.onImpact = (what, shot, mine) => { setCard(null); setSaid({ what, shot, mine }); setFresh({ what, shot, mine }); };
    table.onCards = (next) => { const news = cardNews(next, names.current); if (news) setCard({ ...news, id: ++count.current }); };
    return () => { table.onShown = table.onImpact = table.onCards = () => {}; };
  }, [table]);
  // A pause changes nothing on the table, where a shot may still be in the air.
  const paused = !!view.paused;
  useEffect(() => { if (!paused || !laid) table?.show(view); }, [table, view]);
  useEffect(() => { if (!table) return; table.paused = paused; return () => { table.paused = false; }; }, [table, paused]);
  return (
    <>
      {shown.phase === 'place' ? <Placing {...props} laid={!!laid} /> : <Battle {...props} shown={shown} said={said} fresh={fresh} news={card} />}
      {view.paused && <PauseScreen paused={view.paused} {...props} />}
    </>
  );
}

/** What a card just did. */
interface News extends CardNews { id: number }

interface Said { what: Impact; shot: Shot; mine: boolean }

/** `fleet` takes the place of the words, which are then only read aloud, and `need` is the one line that must still be seen. */
function Bar({ title, note, tall = false, quiet = false, fleet, need, view, offset, act, warning, onExit }: Pick<MatchProps, 'view' | 'offset' | 'act' | 'onExit'> & { title: string; note: string; tall?: boolean; quiet?: boolean; fleet?: ReactNode; need?: string | null; warning: string | null }) {
  return (
    <div className="bar">
      {fleet}
      <div className={quiet ? 'hidden' : tall ? 'status tall' : 'status'} role="status"><h1>{title}</h1><p>{note}</p></div>
      <span className="tools">{view.deadline !== null && <Clock until={view.deadline - offset} />}{view.phase === 'finished' || view.pauses === 0 ? <Sound /> : <PauseButton onPause={() => act({ type: 'pause', on: true })} />}<Exit warning={warning} onExit={onExit} /></span>
      {quiet && need && <p className="need" aria-hidden="true">{need}</p>}
    </div>
  );
}

// ---- Placing the fleet

interface Drag { ship: number; /** Which of its cells is under the finger. */ part: number; x: number; y: number; moved: boolean }

function Placing({ view, names, offset, act, problem, present, solo, warning, onExit, laid }: MatchProps & { /** The ships are on the board. */ laid: boolean }) {
  const sea = view.seas[view.you], table = useTable(), other = names[otherOf(view.you)]!, { ready } = sea;
  const [fleet, setFleet] = useState<Fleet>(sea.fleet!), [chosen, setChosen] = useState(0), [draft, setDraft] = useState<Fleet | null>(null), drag = useRef<Drag | null>(null);
  const legal = !draft || isLegal(draft);
  // A second tap on "Jogar" must not start the battle before anyone saw this screen.
  const [seen, setSeen] = useState(false);
  useEffect(() => { if (!laid) return; const timer = setTimeout(() => setSeen(true), 800); return () => clearTimeout(timer); }, [laid]);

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

  const title = ready ? 'Tudo pronto' : 'Posicione seus navios';
  const note = problem ?? (ready ? `Esperando ${other}…` : !present ? `${other} está sem sinal` : view.seas[otherOf(view.you)].ready && !solo ? `${other} já está pronto` : 'Do jeito que você quiser');
  return (
    <Frame
      top={<Bar tall title={title} note={note} view={view} offset={offset} act={act} warning={warning} onExit={onExit} />}
      panel={
        <div className="panel">
          <p className="ship">{ready ? 'Sua frota está no mar' : 'Arraste para mover, toque para girar'}</p>
          <p className="hidden" aria-live="polite">{SHIPS[chosen]}: {FLEET[chosen]!.length} casas, em {nameOf((draft ?? fleet)[chosen]!.cell)}</p>
          <button className={ready ? 'blue big' : 'yellow big'} disabled={!seen} onClick={() => act({ type: 'place', fleet, ready: !ready })}>{ready ? 'Mudar a frota' : 'Começar a batalha'}</button>
          <div className="row">
            <button className="blue" disabled={ready} onClick={() => turn(chosen)}>Girar</button>
            <button className="blue" disabled={ready} onClick={() => put(randomFleet((below) => Math.floor(Math.random() * below)))}>Sortear</button>
          </div>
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

/** A card out of the hand, with where it goes so far. */
interface Playing { card: Card; cells: number[]; ship: number; berth: Berth | null; down: boolean }

const ASKS: Record<Card, string> = { mirror: 'Toque numa água sua', mines: 'Toque em duas águas suas', manoeuvre: 'Toque onde o navio vai ficar', sonar: 'Toque no mar do rival', salvo: CARD_TEXT.salvo.does };

/** The rules ask for the shots at a sea in one list. */
const ownOf = (sea: SeaView) => ({ fleet: sea.fleet!, shots: [...sea.hits, ...sea.misses], traps: sea.traps });
const hurtShips = (sea: SeaView) => FLEET.flatMap((_, ship) => (hitsOn(ownOf(sea), ship) === 1 && manoeuvresFor(ownOf(sea), ship).length ? [ship] : []));

function playOf({ card, cells, ship, berth }: Playing): Play | null {
  const [a, b] = cells;
  switch (card) {
    case 'salvo': return { card };
    case 'mirror': return a === undefined ? null : { card, cell: a };
    case 'sonar': return a === undefined ? null : { card, cell: a };
    case 'mines': return a === undefined || b === undefined ? null : { card, cells: [a, b] };
    case 'manoeuvre': return berth && { card, ship, berth };
  }
}

/** The sea with a shot that landed after `sea` was shown. `next`: the same sea, as new as it gets. */
function withShot(sea: SeaView, { what, shot: { cell, sunk } }: Said, next: SeaView): SeaView {
  if (what === 'miss') return sea;
  return { ...sea, hits: sea.hits.includes(cell) ? sea.hits : [...sea.hits, cell], sunk: sea.sunk.map((berth, ship) => (what === 'sunk' && ship === sunk ? next.sunk[ship]! : berth)) };
}

function Battle({ view, shown, said, fresh, news, names, offset, act, problem, present, solo, warning, onExit, again, layout = 'top' }: MatchProps & { shown: GameView; said: Said | null; /** The same, until `shown` has it. */ fresh: Said | null; news: News | null }) {
  const { you, turn, seas, phase, winner, cards } = shown, table = useTable(), other = names[otherOf(you)]!, of = solo ? 'do computador' : `de ${other}`, theirs = seas[otherOf(you)], mine = seas[you];
  const [aimed, setAimed] = useState<number | null>(null), [sent, setSent] = useState<'shot' | 'card' | null>(null), [playing, setPlaying] = useState<Playing | null>(null);
  const yours = phase === 'battle' && shown === view && turn?.player === you, fired = (cell: number) => theirs.hits.includes(cell) || theirs.misses.includes(cell);
  const over = yours ? aimed : null, target = over !== null && !fired(over) ? over : null;

  // Why the card on the table can't be played now.
  const hurt = playing?.card === 'manoeuvre' ? hurtShips(mine) : [];
  const stop = !playing ? null : !yours ? 'Só dá para jogar na sua vez.' : !turn!.mayPlay ? 'Uma carta por vez, antes de atirar.' : playing.card === 'manoeuvre' && !hurt.length ? 'Nenhum navio seu foi atingido uma vez só.' : null;
  const placing = playing && !stop ? playing : null, atHome = !!placing && ['mirror', 'mines', 'manoeuvre'].includes(placing.card);
  const play = placing && playOf(placing);

  // While a shot flies, the frame stays until it lands.
  useEffect(() => {
    if (!table || sent) return;
    const framed = placing?.card === 'sonar' && placing.cells.length ? squareAt(placing.cells[0]!)! : over !== null && !placing ? [over] : [];
    table.theirs.aim(framed);
    table.mine.aim(atHome && placing!.card !== 'manoeuvre' ? placing!.cells : []);
  }, [table, over, sent, playing, stop]);
  useEffect(() => {
    if (!table || sent || !yours) return;
    table.peek(atHome ? 'mine' : 'theirs');
    // The ship goes along with the finger, and back when they give up.
    table.setFleet(mine.fleet!.map((berth, ship) => (placing?.card === 'manoeuvre' && ship === placing.ship && placing.berth) || berth), placing?.card === 'manoeuvre' && placing.berth ? placing.ship : null);
    FLEET.forEach((_, ship) => mine.sunk[ship] || table.mine.paint(ship, placing?.card === 'manoeuvre' && ship === placing.ship ? 'held' : 'plain'));
  }, [table, sent, yours, atHome, playing]);
  useEffect(() => { setSent(null); setAimed(null); setPlaying(null); }, [turn?.id, problem]);
  // A card may be played without the turn going on.
  useEffect(() => { setSent(null); }, [cards?.hand.length, turn?.mayPlay]);
  useEffect(() => {
    if (!sent) return;
    // No answer: let them try again.
    const timer = setTimeout(() => shown === view && setSent(null), 4_000);
    return () => clearTimeout(timer);
  }, [sent, shown, view]);

  const open = (card: Card) => { sounds.card(); setPlaying({ card, cells: [], ship: hurtShips(mine)[0] ?? 0, berth: null, down: mine.fleet![hurtShips(mine)[0] ?? 0]!.down }); };
  /** The nearest place for the ship with this cell, lying as asked or else the other way. */
  const goTo = (from: Playing, cell: number, down: boolean) => {
    const away = ({ cell: to }: Berth) => Math.hypot((to % SIZE) - (cell % SIZE), Math.floor(to / SIZE) - Math.floor(cell / SIZE));
    const free = manoeuvresFor(ownOf(mine), from.ship), same = free.filter((berth) => berth.down === down), [best] = (same.length ? same : free).sort((a, b) => away(a) - away(b));
    if (best) { setPlaying({ ...from, berth: best, down: best.down }); sounds.aim(); }
  };
  const choose = (cell: number) => {
    if (!placing || sent) return;
    const { card, cells } = placing;
    if (card === 'sonar') setPlaying({ ...placing, cells: [within(Math.floor(cell / SIZE), SIZE - 2) * SIZE + within(cell % SIZE, SIZE - 2)] });
    else if (card === 'manoeuvre') {
      const ship = hurt.find((one) => cellsOfShip(one, mine.fleet![one]!).includes(cell));
      if (ship === undefined || ship === placing.ship) return goTo(placing, cell, placing.down);
      setPlaying({ ...placing, ship, berth: null, down: mine.fleet![ship]!.down });
    } else {
      if (cells.includes(cell)) setPlaying({ ...placing, cells: cells.filter((one) => one !== cell) });
      else if (canHide(ownOf(mine), cell)) setPlaying({ ...placing, cells: [...cells, cell].slice(card === 'mines' ? -2 : -1) });
      else return;
    }
    sounds.aim();
  };
  const use = () => { if (play && !sent) { setSent('card'); setPlaying(null); act({ type: 'card', turn: turn!.id, play }); } };

  const aim = (cell: number) => { if (yours && !sent && !fired(cell)) { setAimed(cell); sounds.aim(); } };
  const fire = () => { if (target !== null && !sent) { setSent('shot'); act({ type: 'fire', turn: turn!.id, cell: target }); } };
  const tap = (e: PointerEvent) => {
    if (playing && !placing) return setPlaying(null);
    const at = table?.cellAt(atHome ? table.mine : table.theirs, e.clientX, e.clientY);
    if (!at) return;
    const cell = at.row * SIZE + at.column;
    if (layout === 'tap' && !placing && cell === target) return fire();
    (placing ? choose : aim)(cell);
  };
  const cursor = useRef(44);
  const key = (e: KeyboardEvent) => {
    const way = STEPS[e.key];
    if (!way && e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    if (!way) return placing ? use() : fire();
    if (!yours || sent) return;
    const from = placing ? cursor.current : aimed, to = from === null ? 44 : within(Math.floor(from / SIZE) + way[1]) * SIZE + within((from % SIZE) + way[0]);
    if (placing) { cursor.current = to; return placing.card === 'mines' && placing.cells.includes(to) ? undefined : choose(to); }
    // The arrows also go over the cells already shot, or those would be a wall.
    setAimed(to);
    sounds.aim();
  };

  // The fleet of the board on the table: the one being shot at.
  const home = fresh ? fresh.mine : phase === 'battle' && turn?.player !== you, side = home ? you : otherOf(you), sea = fresh ? withShot(seas[side], fresh, view.seas[side]) : seas[side];
  const blow: Blow | null = said && said.mine === home && said.what !== 'miss' && sea.hits.includes(said.shot.cell) ? { sunk: said.what === 'sunk', cell: said.shot.cell, ship: said.what === 'sunk' ? said.shot.sunk : home ? mine.fleet!.findIndex((berth, ship) => cellsOfShip(ship, berth).includes(said.shot.cell)) : null } : null;

  const title = phase === 'finished' ? (winner === you ? 'Você venceu!' : 'Você perdeu') : turn?.player === you ? (turn.shots > 1 ? `Sua vez: ${turn.shots} tiros` : 'Sua vez') : solo ? 'Vez do rival' : `Vez de ${other}`;
  // What nothing else on the screen tells.
  const need = problem ?? (!present ? (phase === 'finished' ? `${other} saiu da partida` : `${other} está sem sinal`) : placing && !sent ? ASKS[placing.card] : null);
  const shots = theirs.hits.length + theirs.misses.length;
  const hint = need ?? (layout !== 'tap' || !yours || sent || placing ? null : target !== null ? `Toque de novo em ${nameOf(target)} para atirar` : turn!.shots > 1 ? `${turn!.shots} tiros` : null);
  const strip = <FleetStrip key={home ? 'mine' : 'theirs'} title={home ? 'Sua frota' : `Frota ${of}`} sea={sea} blow={blow} />;
  const note = need ?? (news ? `${news.title.replace('!', '')}: ${news.text}` : said ? tell(said, other) : turn?.player === you ? 'Toque numa casa para mirar' : `${other} está mirando…`);
  return (
    <Frame
      top={<Bar
        title={title} note={phase === 'finished' ? need ?? '' : note} need={hint} view={view} offset={offset} act={act} warning={phase === 'finished' ? null : warning} onExit={onExit}
        quiet={phase !== 'finished'} fleet={phase === 'finished' || layout === 'tap' ? null : layout === 'peek' ? <Peek key={home ? 'mine' : 'theirs'} sea={sea} blow={blow}>{strip}</Peek> : strip}
      />}
      panel={playing ? (
        <div className="playing">
          <div className="about"><CardArt card={playing.card} /><div><h2>{CARD_TEXT[playing.card].name}</h2><p>{stop ?? CARD_TEXT[playing.card].does}</p></div></div>
          <div className="row">
            <button className="blue" onClick={() => setPlaying(null)}>Voltar</button>
            {placing?.card === 'manoeuvre' && placing.berth && <button className="blue" onClick={() => goTo(placing, placing.berth!.cell, !placing.down)}>Girar</button>}
            {!stop && <button className="yellow" disabled={!play} onClick={use}>{useLabel(placing!)}</button>}
          </div>
        </div>
      ) : (
        phase === 'finished' ? (
          <div className="end">
            <p>{shots} {shots === 1 ? 'tiro' : 'tiros'}, {shots ? Math.round((theirs.hits.length / shots) * 100) : 0}% de acerto</p>
            <div className="row"><button className="blue" onClick={onExit}>Sair</button>{again}</div>
          </div>
        ) : (
          <div className={`battle ${layout}`}>
            {cards && <Hand cards={cards} onOpen={open} act={act} />}
            {layout === 'tap' ? strip : layout === 'peek' ? <button className="red round" disabled={target === null || !!sent} onClick={fire}>{target !== null && <small>{nameOf(target)}</small>}{sent ? 'Fogo!' : !yours ? 'Espere' : target !== null ? 'Fogo!' : 'Mire'}</button> : <button className="red fire" disabled={target === null || !!sent} onClick={fire}>{sent ? (sent === 'card' ? 'Jogando a carta…' : 'Fogo!') : !yours ? 'Espere a sua vez' : over === null ? (turn!.shots > 1 ? `Escolha uma casa: ${turn!.shots} tiros` : 'Escolha uma casa') : target === null ? `Já atirou em ${nameOf(over)}` : `Atirar em ${nameOf(target)}`}</button>}
          </div>
        )
      )}
    >
      <div className="touch" tabIndex={0} role="application" aria-label={`${atHome ? 'Seu mar' : `Mar ${of}`}. As setas miram${aimed === null ? '' : `, agora em ${nameOf(aimed)}`}, Enter ${placing ? 'joga a carta' : 'atira'}.`} onPointerDown={tap} onKeyDown={key} />
      {news?.played ? <Played key={news.id} news={news} other={other} />
        : news ? <p key={news.id} className="shout news" aria-hidden="true">{news.title}<small>{news.text}</small></p>
        : said?.what === 'sunk' && <p key={`${said.mine}-${said.shot.cell}`} className={said.mine ? 'shout lost' : 'shout'} aria-hidden="true">{said.mine ? 'Perdeu!' : 'Afundou!'}<small>{SHIPS[said.shot.sunk!]}</small></p>}
    </Frame>
  );
}

/** How many ships are left, and the ships themselves for a moment after each hit or when asked for. */
function Peek({ sea, blow, children }: { sea: SeaView; blow: Blow | null; children: ReactNode }) {
  const [open, setOpen] = useState(false), at = blow && `${blow.cell} ${blow.sunk}`, first = useRef(at);
  useEffect(() => {
    if (at === first.current) return;
    first.current = null;
    if (at) setOpen(true);
  }, [at]);
  useEffect(() => { if (!open) return; const timer = setTimeout(() => setOpen(false), 2_800); return () => clearTimeout(timer); }, [open, at]);
  const left = sea.sunk.filter((berth) => !berth).length;
  return (
    <div className={open ? 'peek open' : 'peek'}>
      <button className="count" aria-label={`${left} navios no mar`} aria-expanded={open} onClick={() => setOpen(!open)}><svg viewBox="0 -10 40 20" aria-hidden="true"><path d="M2 -7Q2 -9 5 -9H23Q34 -8 38 0Q34 8 23 9H5Q2 9 2 7Z" /></svg>{left}</button>
      {children}
    </div>
  );
}

function useLabel({ card, cells, berth }: Playing): string {
  const at = cells[0] === undefined ? '' : nameOf(cells[0]);
  switch (card) {
    case 'salvo': return 'Usar';
    case 'mirror': return at ? `Esconder em ${at}` : 'Escolha a casa';
    case 'mines': return cells.length === 2 ? `Em ${at} e ${nameOf(cells[1]!)}` : cells.length ? 'Falta uma' : 'Escolha duas';
    case 'sonar': return at ? `Ver de ${at}` : 'Escolha o lugar';
    case 'manoeuvre': return berth ? 'Mover' : 'Escolha o lugar';
  }
}

function tell({ what, shot, mine }: Said, other: string): string {
  const cell = nameOf(shot.cell), who = mine ? other : 'Você';
  return what === 'miss' ? `${who} atirou em ${cell}: água` : what === 'hit' ? `${who} acertou em ${cell}` : `${who} afundou o ${SHIPS[shot.sunk!]}`;
}
