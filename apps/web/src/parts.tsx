// The small pieces the screens share.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { FLEET, type SeaView } from '@batalha-naval/rules';
import { isMuted, setMuted } from './scene/sounds.ts';
import { cellsOfShip, SHIPS } from './sea.ts';

export const Icon = ({ children }: { children: ReactNode }) => <svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>;

export const Title = () => <h1 className="title">Batalha <span>Naval</span></h1>;

export function Sound() {
  const [off, setOff] = useState(isMuted);
  return (
    <button className="square" aria-label="Som" aria-pressed={!off} onClick={() => { setMuted(!off); setOff(!off); }}>
      <Icon><path d="M4 10v6h4l6 5V5L8 10Z" fill="currentColor" />{off ? <path d="M18 10l6 6M24 10l-6 6" /> : <path d="M18 9q3 4 0 8M21 6q5 7 0 14" />}</Icon>
    </button>
  );
}

/** Asks first when there is something to lose. */
export function Exit({ warning, onExit }: { warning: string | null; onExit(): void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className="square" aria-label="Sair" onClick={() => (warning ? dialog.current!.showModal() : onExit())}><Icon><path d="M7 7l12 12M19 7L7 19" /></Icon></button>
      <dialog ref={dialog} aria-label="Sair da partida?">
        <h2>Sair da partida?</h2>
        <p>{warning}</p>
        <div className="row"><button className="blue" onClick={() => dialog.current!.close()}>Ficar</button><button className="red" onClick={onExit}>Sair</button></div>
      </dialog>
    </>
  );
}

export function Clock({ until }: { until: number }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  return <span className={left <= 10 ? 'clock late' : 'clock'} role="timer" aria-label={`${left} segundos`}>{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</span>;
}

/** The hulls of scene/models.ts from above, 20 to a cell, with the bow to the right. What stands on deck keeps clear of the holes. */
const HULLS = [
  'M2 -7H88L98 -3V4L86 7H2Z',
  'M2 -5Q2 -7 5 -7H63Q74 -6 78 0Q74 6 63 7H5Q2 7 2 5Z',
  'M2 -5Q2 -7 5 -7H43Q54 -6 58 0Q54 6 43 7H5Q2 7 2 5Z',
  'M8 -6H50Q58 -5 58 0Q58 5 50 6H8Q2 3 2 0Q2 -3 8 -6Z',
  'M2 -5Q2 -7 5 -7H23Q34 -6 38 0Q34 6 23 7H5Q2 7 2 5Z',
];
const DECKS = [
  <rect x="54" y="-6.5" width="12" height="4.5" rx="1" />,
  <><rect x="36" y="-5" width="8" height="10" rx="1.5" /><path d="M17 -3h6v2h5v2h-5v2h-6ZM57 -3h6v2h5v2h-5v2h-6Z" /></>,
  <><rect x="16" y="-5" width="8" height="10" rx="1.5" /><path d="M37 -3h6v2h4v2h-4v2h-6Z" /></>,
  <rect x="16" y="-3" width="8" height="6" rx="2" />,
  <rect x="16" y="-5" width="8" height="10" rx="1.5" />,
];

/** What a shot just did to a fleet. `ship`: null when nobody may know which one was hit. */
export interface Blow { sunk: boolean; ship: number | null; cell: number }

/** As long as the sinking in style.css, ms. */
const SINKS = 1_300;

/** The ships still at sea, as they look on the board. Pegs show only where the one looking may know of them. */
export function FleetStrip({ title, sea, blow }: { title: string; sea: SeaView; blow: Blow | null }) {
  // Coming back to this fleet must not play an old blow again.
  const [old] = useState(blow?.cell), fresh = blow && blow.cell !== old ? blow : null, jolted = !!fresh && fresh.ship === null;
  // A ship that goes down leaves the tray after it was seen sinking.
  const sinking = fresh?.sunk ? fresh.ship : null, [gone, setGone] = useState<number | null>(null);
  useEffect(() => { if (sinking === null) return; const timer = setTimeout(() => setGone(sinking), SINKS); return () => clearTimeout(timer); }, [sinking]);
  const here = FLEET.flatMap((_, ship) => (!sea.sunk[ship] || (ship === sinking && ship !== gone) ? [ship] : []));
  const long = (ships: number[]) => ships.reduce((sum, ship) => sum + FLEET[ship]!.length, 0);
  // All of them fill two rows: 5 and 4 cells, then 3, 3 and 2.
  const rows = long(here) > 9 ? [here.filter((ship) => ship < 2), here.filter((ship) => ship >= 2)] : [here];
  if (!here.length) return null;
  return (
    <section key={jolted ? fresh.cell : 'still'} className={jolted ? 'fleet jolted' : 'fleet'} aria-label={`${title}: ${here.length} no mar`} style={{ '--cells': Math.max(...rows.map(long)) } as CSSProperties}>
      {rows.map((ships, row) => <ul key={row}>{ships.map((ship) => {
        const { length } = FLEET[ship]!, berth = sea.fleet?.[ship] ?? sea.sunk[ship], cells = berth ? cellsOfShip(ship, berth) : [], struck = fresh?.ship === ship ? fresh : null, hits = cells.filter((cell) => sea.hits.includes(cell)).length;
        return (
          <li key={struck ? `${ship}-${struck.cell}-${struck.sunk}` : ship} className={struck ? (struck.sunk ? 'sinks' : 'struck') : ''} style={{ '--length': length } as CSSProperties}>
            <svg viewBox={`0 -10 ${length * 20} 20`} role="img" aria-label={`${SHIPS[ship]}${hits ? `, ${hits} de ${length} atingidas` : ''}`}>
              {/* A little wider than on the board, or they would be threads on a phone. */}
              <g transform="scale(1 1.3)"><path className="hull" d={HULLS[ship]} /><g className="deck">{DECKS[ship]}</g></g>
              {Array.from({ length }, (_, i) => {
                const hit = cells[i] !== undefined && sea.hits.includes(cells[i]!);
                return <circle key={i} className={hit ? (struck?.cell === cells[i] ? 'peg new' : 'peg') : 'pit'} cx={i * 20 + 10} r={hit ? 6 : 3} />;
              })}
            </svg>
          </li>
        );
      })}</ul>)}
    </section>
  );
}

export function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange(on: boolean): void }) {
  return <label className="switch"><span>{label}</span><input type="checkbox" role="switch" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /></label>;
}

export function Choice<T>({ label, value, options, disabled, onChange }: { label: string; value: T; options: [T, string][]; disabled?: boolean; onChange(value: T): void }) {
  return (
    <div className="choice" role="group" aria-label={label}>
      <span>{label}</span>
      <div>{options.map(([option, text]) => <button key={text} type="button" aria-pressed={option === value} disabled={disabled} onClick={() => onChange(option)}>{text}</button>)}</div>
    </div>
  );
}
