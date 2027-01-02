// The small pieces the screens share.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CELLS, FLEET, SIZE, type SeaView } from '@batalha-naval/rules';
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

/** Your own sea, seen from above, for when the camera is on the other's. */
export function SmallSea({ sea }: { sea: SeaView }) {
  const ships = new Set((sea.fleet ?? sea.sunk).flatMap((berth, ship) => (berth ? cellsOfShip(ship, berth) : [])));
  return (
    <svg className="small-sea" viewBox="0 0 100 100" role="img" aria-label={`Seu mar: ${sea.hits.length} acertos do adversário`}>
      {Array.from({ length: CELLS }, (_, cell) => <rect key={cell} x={(cell % SIZE) * 10 + 0.6} y={Math.floor(cell / SIZE) * 10 + 0.6} width="8.8" height="8.8" rx="2" fill={ships.has(cell) ? '#a9b2bf' : '#2f74e0'} />)}
      {[...sea.misses, ...sea.hits].map((cell) => <circle key={cell} cx={(cell % SIZE) * 10 + 5} cy={Math.floor(cell / SIZE) * 10 + 5} r="3.1" fill={sea.hits.includes(cell) ? '#ee2218' : '#fff'} />)}
      {sea.traps.filter((trap) => !trap.sprung).map(({ cell, kind }) => <circle key={`t${cell}`} cx={(cell % SIZE) * 10 + 5} cy={Math.floor(cell / SIZE) * 10 + 5} r="2.6" fill={kind === 'mine' ? '#1b2233' : '#bfeeff'} stroke="#ffcb1f" strokeWidth="1.4" />)}
    </svg>
  );
}

export function FleetList({ title, sea }: { title: string; sea: SeaView }) {
  return (
    <section className="fleet">
      <h2>{title}</h2>
      <ul>{FLEET.map(({ length }, ship) => (
        <li key={ship} className={sea.sunk[ship] ? 'sunk' : ''}>
          <span>{SHIPS[ship]}</span>{sea.sunk[ship] && <span className="hidden">, afundado</span>}
          <i aria-hidden="true">{Array.from({ length }, (_, i) => <b key={i} />)}</i>
        </li>
      ))}</ul>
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
