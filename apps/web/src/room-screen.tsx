import { useEffect, useState } from 'react';
import { QrCode, useRoom } from '@ribeirolabs/multiplayer/react';
import { HowCards } from './cards.tsx';
import { Match } from './match.tsx';
import { Choice, Exit, Sound, Switch, Title } from './parts.tsx';
import { game, type RoomAction, type RoomView } from './room.ts';
import { Frame, useHomeBoard } from './table.tsx';
import { whyOf } from './words.ts';

export function Room({ code, name, onExit, onFail }: { code: string; name: string; onExit(): void; onFail(why: string): void }) {
  const { link, room, view, problem, clockOffset, send, remove, leave, retry } = useRoom<RoomView, RoomAction>({ server: '/', code, name, gameVersion: game.version });
  const reason = typeof problem === 'string' ? problem : problem?.refused, why = reason ? whyOf(reason) : null;
  const elsewhere = link === 'closed' && reason === 'elsewhere', over = link === 'closed' && !elsewhere;
  useEffect(() => { if (over) why ? onFail(why) : onExit(); }, [over, why]);
  if (elsewhere) return <Notice text={why!}><button className="blue" onClick={onExit}>Início</button><button className="yellow" onClick={retry}>Jogar aqui</button></Notice>;
  if (!room || !view || over) return <Notice text={why ?? 'Entrando na sala…'}><button className="blue" onClick={onExit}>Cancelar</button></Notice>;

  const host = room.creator === room.you, { match, people, settings } = view;
  const lost = link === 'lost' ? 'Sem sinal. Tentando voltar…' : null;
  if (match) {
    const other = people[1 - match.you]!, seat = room.seats.find(({ id }) => id === other.id);
    return (
      <Match
        view={match} names={people.map((p) => p.name)} offset={clockOffset} act={(action) => send({ type: 'play', action })} problem={lost ?? why} present={!!seat?.connected}
        warning="Seu lugar fica guardado e dá para voltar com o código. Enquanto isso, seus tiros saem sorteados." onExit={leave}
        again={host ? <button className="yellow" onClick={() => send({ type: 'again' })}>Jogar de novo</button> : <p className="wait">Esperando {seat ? other.name : 'o anfitrião'}…</p>}
      />
    );
  }

  const guest = room.seats.find(({ id }) => id !== room.you), ready = !!guest?.connected;
  return (
    <Lobby top={<div className="bar"><Title /><span className="tools"><Sound /><Exit warning={null} onExit={leave} /></span></div>}>
      <Invite code={code} small={!!guest} />
      <ul className="seats">
        {room.seats.map(({ id, name: who, connected }) => (
          <li key={id}><span>{who}{id === room.you && ' (você)'}{!connected && <> <small>sem sinal</small></>}</span>{host && id !== room.you && <button onClick={() => remove(id)} aria-label={`Tirar ${who} da sala`}>Tirar</button>}</li>
        ))}
        {!guest && <li className="empty">Esperando alguém entrar…</li>}
      </ul>
      <Choice label="Tempo por tiro" value={settings.turn} options={[[20, '20 s'], [30, '30 s'], [60, '60 s']]} disabled={!host} onChange={(turn) => send({ type: 'settings', settings: { ...settings, turn } })} />
      <Switch label="Acertou, atira de novo" on={settings.again === 1} disabled={!host} onChange={(on) => send({ type: 'settings', settings: { ...settings, again: on ? 1 : 0 } })} />
      <Switch label="Cartas especiais" on={settings.cards === 1} disabled={!host} onChange={(on) => send({ type: 'settings', settings: { ...settings, cards: on ? 1 : 0 } })} />
      <HowCards />
      {(lost ?? why) && <p role="alert">{lost ?? why}</p>}
      {host ? <button className="yellow big" disabled={!ready} onClick={() => send({ type: 'start' })}>Começar</button> : <p className="wait">Esperando o anfitrião começar…</p>}
    </Lobby>
  );
}

function Lobby({ top, children }: { top: React.ReactNode; children: React.ReactNode }) {
  useHomeBoard();
  return <Frame aside top={top} panel={<div className="card">{children}</div>} />;
}
const Notice = ({ text, children }: { text: string; children: React.ReactNode }) => <Lobby top={<div className="bar"><Title /></div>}><p role="status">{text}</p><div className="row">{children}</div></Lobby>;

/** Gets out of the way once there is someone to play with. */
function Invite({ code, small }: { code: string; small: boolean }) {
  const link = `${location.origin}/?room=${code.toUpperCase()}`, [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {});
  return (
    <section className="invite">
      {!small && <QrCode text={link} className="qr" role="img" aria-label="QR code do link da sala" />}
      <div>
        <p>Código da sala</p>
        <strong className="code">{code.toUpperCase()}</strong>
        {!small && <>
          {'share' in navigator && <button className="yellow" onClick={() => navigator.share({ title: 'Batalha naval', text: 'Joga batalha naval comigo?', url: link }).catch(() => {})}>Mandar o link</button>}
          <button className="blue" onClick={copy}>{copied ? 'Copiado!' : 'Copiar o link'}</button>
        </>}
      </div>
    </section>
  );
}
