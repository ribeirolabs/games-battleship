// The last screen of a match: who won, how it went, and what now.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { otherOf, type GameView } from '@batalha-naval/rules';
import { Sound } from './parts.tsx';
import { Frame, useTable } from './table.tsx';

interface Props {
  view: GameView;
  names: string[];
  problem: string | null;
  solo?: boolean;
  present: boolean;
  onExit(): void;
  again: ReactNode;
  /** To look at both seas again. */
  onBoards(): void;
}

/** When the sweep covers the whole window, ms. As in style.css. */
const COVERED = 380;

export function Ending({ view, names, problem, solo, present, onExit, again, onBoards }: Props) {
  const { you, seas, winner } = view, table = useTable(), won = winner === you, other = names[otherOf(you)]!, mine = seas[you], theirs = seas[otherOf(you)];
  // Nothing to touch before the peg is down: the last shot was a tap in the same place.
  const [told, setTold] = useState(false);
  useEffect(() => {
    if (!table) return;
    const timer = setTimeout(() => table.showEnd(mine, won, () => setTold(true)), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : COVERED);
    return () => { clearTimeout(timer); table.leaveEnd(); };
    // Only once: a later view of the same end changes nothing in the scene.
  }, [table]);

  const shots = theirs.hits.length + theirs.misses.length, down = theirs.sunk.filter(Boolean).length, afloat = mine.sunk.filter((one) => !one).length;
  const who = solo ? 'O computador' : other, whose = solo ? 'do computador' : `de ${other}`;
  const how = won ? (down === theirs.sunk.length ? `A frota ${whose} foi para o fundo` : `${who} abandonou a partida`) : `${who} afundou a sua frota`;
  const note = problem ?? (!present && (!won || down === theirs.sunk.length) ? `${other} saiu da sala` : null);
  return (
    <div className={`ending ${won ? 'won' : 'lost'}${told ? ' told' : ''}`}>
      <Frame
        aside
        top={
          <div className="verdict">
            <div role="status">{told && <h1 aria-label={won ? 'Você venceu!' : 'Você perdeu'}><Word text="Você" from={0} /><Word text={won ? 'venceu!' : 'perdeu'} from={4} /></h1>}</div>
            <Sound />
          </div>
        }
        panel={
          <div className="panel result" inert={!told}>
            <p className="how">{how}</p>
            {shots > 0 && (
              <dl>
                <div><dd>{shots}</dd><dt>{shots === 1 ? 'tiro' : 'tiros'}</dt></div>
                <div><dd>{Math.round((theirs.hits.length / shots) * 100)}%</dd><dt>de acerto</dt></div>
                {won ? <div><dd>{afloat}</dd><dt>{afloat === 1 ? 'navio salvo' : 'navios salvos'}</dt></div> : <div><dd>{down}</dd><dt>{down === 1 ? 'navio afundado' : 'navios afundados'}</dt></div>}
              </dl>
            )}
            {note && <p className="how">{note}</p>}
            <div className="row"><button className="blue" onClick={onExit}>Sair</button>{again}</div>
            <button className="link" onClick={onBoards}>Ver os tabuleiros</button>
          </div>
        }
      />
      <i className="sweep" aria-hidden="true" />
    </div>
  );
}

const Word = ({ text, from }: { text: string; from: number }) => <span aria-hidden="true">{[...text].map((letter, i) => <b key={i} style={{ '--i': from + i } as CSSProperties}>{letter}</b>)}</span>;
