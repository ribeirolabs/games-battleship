// Pausing: the button, and the screen while the game stands still.
import { useEffect, useRef, useState } from 'react';
import { otherOf, type Action, type GameView } from '@batalha-naval/rules';
import { musicOn, setMusic } from './music/music.ts';
import { Clock, Icon, Switch } from './parts.tsx';
import { isMuted, setMuted } from './scene/sounds.ts';

export const PauseButton = ({ onPause }: { onPause(): void }) => <button className="square" aria-label="Pausar" onClick={onPause}><Icon><path d="M9 6v14M17 6v14" strokeWidth="4.4" /></Icon></button>;

interface Props {
  paused: NonNullable<GameView['paused']>;
  view: GameView;
  names: string[];
  offset: number;
  act(action: Action): void;
  problem: string | null;
  warning: string;
  onExit(): void;
}

export function PauseScreen({ paused, view, names, offset, act, problem, warning, onExit }: Props) {
  const dialog = useRef<HTMLDialogElement>(null), [off, setOff] = useState(isMuted), [music, setOn] = useState(musicOn);
  const mine = paused.by === view.you, resume = () => act({ type: 'pause', on: false }), open = () => dialog.current?.showModal();
  useEffect(open, []);
  return (
    // Escape goes on with the game. It must not just hide this screen.
    <dialog ref={dialog} className={paused.until === null ? 'pause' : 'pause covers'} aria-label="Jogo pausado" onCancel={(e) => { e.preventDefault(); if (mine) resume(); }} onClose={open}>
      <h2>{mine ? 'Jogo pausado' : `${names[otherOf(view.you)]} pausou o jogo`}</h2>
      {paused.until !== null && <>
        <p>O jogo volta sozinho em</p>
        <Clock until={paused.until - offset} />
        {mine && <p>{view.pauses ? `Você ainda pode pausar mais ${view.pauses} vez.` : 'Esta foi sua última pausa.'}</p>}
      </>}
      {problem && <p role="alert">{problem}</p>}
      <Switch label="Som" on={!off} onChange={(on) => { setMuted(!on); setOff(!on); }} />
      <Switch label="Música" on={music && !off} disabled={off} onChange={(on) => { setMusic(on); setOn(on); }} />
      {mine && <button className="yellow big" autoFocus onClick={resume}>Continuar</button>}
      <button className="blue" onClick={onExit}>Sair da partida</button>
      <p>{warning}</p>
    </dialog>
  );
}
