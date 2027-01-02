// The special cards: how they look, what they say, and how they come in.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { CARDS, HAND_SIZE, MISSES_PER_CARD, type Action, type Card, type GameView, type Offer } from '@batalha-naval/rules';
import { sounds } from './scene/sounds.ts';
import { CARD_SHOWS, DEAL_SHOWS, nameOf } from './sea.ts';

export const CARD_TEXT: Record<Card, { name: string; does: string }> = {
  mirror: { name: 'Espelho', does: 'Esconda na sua água. Se o rival atirar nele, você vê as 9 casas em volta do mesmo ponto no mar dele.' },
  mines: { name: 'Minas', does: 'Esconda duas na sua água. Quem atirar em uma perde a próxima vez.' },
  manoeuvre: { name: 'Manobra', does: 'Mude de lugar um navio atingido uma vez só. Ele volta inteiro. Gasta o seu tiro.' },
  sonar: { name: 'Sonar', does: 'Vigie 4 casas do mar do rival até o fim. Gasta o seu tiro.' },
  salvo: { name: 'Salva', does: 'Dê um tiro a mais nesta vez.' },
};

const ART: Record<Card, ReactNode> = {
  mirror: <><circle cx="24" cy="19" r="14" fill="#ffcb1f" /><circle cx="24" cy="19" r="10.5" fill="#bfeeff" /><path d="M18 21l8-8M22 25l8-8" stroke="#fff" strokeWidth="2.6" /><rect x="21" y="32" width="6" height="13" rx="3" fill="#b87f00" /></>,
  mines: <><path d="M24 5v38M5 24h38M11 11l26 26M37 11L11 37" stroke="#ee2218" strokeWidth="5" strokeLinecap="round" /><circle cx="24" cy="24" r="13" fill="#1b2233" /><circle cx="19.5" cy="19" r="3.2" fill="#8b95a5" /></>,
  manoeuvre: <><path d="M5 29h38l-6 11H12Z" fill="#8b95a5" /><path d="M16 20h13v9H16Z" fill="#a9b2bf" /><path d="M8 13q16-11 30-1" stroke="#ffcb1f" strokeWidth="4.5" fill="none" strokeLinecap="round" /><path d="M41 4v12H29Z" fill="#ffcb1f" /></>,
  sonar: <><circle cx="24" cy="24" r="19" fill="#2f74e0" /><circle cx="24" cy="24" r="12" fill="none" stroke="#fff" strokeWidth="2.6" opacity=".7" /><path d="M24 24L39 12A19 19 0 0 1 43 24Z" fill="#ffcb1f" /><circle cx="24" cy="24" r="3.4" fill="#fff" /><circle cx="17" cy="30" r="2.8" fill="#ee2218" /></>,
  salvo: <><rect x="12.5" y="18" width="5" height="25" rx="2.5" fill="#8e1510" /><rect x="30.5" y="22" width="5" height="21" rx="2.5" fill="#8e1510" /><circle cx="15" cy="15" r="10" fill="#ee2218" /><circle cx="33" cy="20" r="10" fill="#ee2218" stroke="#fff" strokeWidth="1.5" /><circle cx="12" cy="11.5" r="2.6" fill="#fff" opacity=".8" /><circle cx="30" cy="16.5" r="2.6" fill="#fff" opacity=".8" /></>,
};
export const CardArt = ({ card }: { card: Card }) => <svg className="art" viewBox="0 0 48 48" aria-hidden="true">{ART[card]}</svg>;

/** A card face, as a button when there is something to do with it. */
function Face({ card, onPick }: { card: Card; onPick(): void }) {
  return <button className="face" onClick={onPick}><CardArt card={card} /><strong>{CARD_TEXT[card].name}</strong><span>{CARD_TEXT[card].does}</span></button>;
}

/** Opens when `open` turns true. `onClose` also runs when the person dismisses it. */
function Sheet({ open, title, onClose, children }: { open: boolean; title: string; onClose(): void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) dialog.current!.showModal(); else dialog.current!.close(); }, [open]);
  return <dialog ref={dialog} aria-label={title} onClose={onClose}><h2>{title}</h2>{open && children}</dialog>;
}

export function HowCards() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="link" onClick={() => setOpen(true)}>Como são as cartas?</button>
      <Sheet open={open} title="Cartas especiais" onClose={() => setOpen(false)}>
        <p>A cada {MISSES_PER_CARD} tiros na água, você recebe uma carta sorteada. Dá para guardar {HAND_SIZE}: com a mão cheia, você escolhe se troca. Jogue uma por vez, antes de atirar.</p>
        <ul className="all-cards">{CARDS.map((card) => <li key={card}><CardArt card={card} /><p><strong>{CARD_TEXT[card].name}.</strong> {CARD_TEXT[card].does}</p></li>)}</ul>
        <button className="yellow" onClick={() => setOpen(false)}>Entendi</button>
      </Sheet>
    </>
  );
}

/** Your cards, and how far the next one is. `fresh`: the last one just came in. */
export function Hand({ cards: { hand, misses }, fresh, onOpen }: { cards: NonNullable<GameView['cards']>; fresh: boolean; onOpen(card: Card): void }) {
  return (
    <div className="hand" role="group" aria-label="Suas cartas">
      {hand.map((card, i) => <button key={`${card}-${i}`} className={fresh && i === hand.length - 1 ? 'chip fresh' : 'chip'} aria-label={CARD_TEXT[card].name} onClick={() => onOpen(card)}><CardArt card={card} /></button>)}
      {hand.length < HAND_SIZE && <span className="next" role="img" aria-label={`${misses} de ${MISSES_PER_CARD} tiros na água para a próxima carta`}><i>{Array.from({ length: MISSES_PER_CARD }, (_, i) => <b key={i} className={i < misses ? 'on' : ''} />)}</i></span>}
    </div>
  );
}

/** With a full hand: the new card, and which one goes for it. The game waits, so there is no way around it. `children`: the clock. */
export function Swap({ offer, hand, act, children }: { offer: Offer; hand: Card[]; act(action: Action): void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null), { name, does } = CARD_TEXT[offer.card];
  // No button gets the focus: whoever was shooting with Enter must not swap by accident.
  const open = () => { dialog.current?.showModal(); dialog.current?.focus(); dialog.current?.scrollTo(0, 0); };
  useEffect(open, []);
  const swap = (drop: Card | null) => { sounds.card(); act({ type: 'swap', offer: offer.id, drop }); };
  return (
    <dialog ref={dialog} className="swap" tabIndex={-1} aria-label="Trocar uma carta" onCancel={(e) => e.preventDefault()} onClose={open}>
      <div className="about"><CardArt card={offer.card} /><div><h2>Carta nova: {name}</h2><p>{does}</p></div>{children}</div>
      <p><strong>Sua mão está cheia.</strong> Toque na carta que você quer trocar por {name}:</p>
      <div className="faces">{hand.map((card, i) => <Face key={`${card}-${i}`} card={card} onPick={() => swap(card)} />)}</div>
      <button className="blue" onClick={() => swap(null)}>Ficar com as minhas</button>
    </dialog>
  );
}

/** You get a card: the deck is shuffled, one turns over, and it goes to its place in the hand, or stays when that is full. */
export function Dealt({ card, full }: { card: Card; full: boolean }) {
  const flies = useRef<HTMLDivElement>(null), { name, does } = CARD_TEXT[card];
  useLayoutEffect(() => {
    const one = flies.current!, slot = document.querySelector('.hand .next')?.getBoundingClientRect();
    if (!slot) return;
    one.style.setProperty('--x', `${slot.x + slot.width / 2 - one.offsetLeft - one.offsetWidth / 2}px`);
    one.style.setProperty('--y', `${slot.y + slot.height / 2 - one.offsetTop - one.offsetHeight / 2}px`);
  }, []);
  return (
    <div className={full ? 'played dealt full' : 'played dealt'} style={{ '--shows': `${DEAL_SHOWS}s` } as CSSProperties}>
      <i className="dim" /><i className="rays" />
      <p className="who">Carta nova!</p>
      <div className="flies" ref={flies}>
        {[-2, -1, 1, 2].map((i) => <div key={i} className="side back spare" style={{ '--i': i } as CSSProperties}><b>?</b></div>)}
        <div className="turns"><div className="side back"><b>?</b></div><div className="side front"><CardArt card={card} /><strong>{name}</strong></div></div>
      </div>
      <p className="what" role="status">{does}</p>
    </div>
  );
}

/** `played`: a card was just played. Its `card` is null when they keep it a secret. */
export interface CardNews { title: string; text: string; played?: { card: Card | null; mine: boolean } }

/** The card over the board while it is being played. The other's comes in face down, turns, and falls into the sea. */
export function Played({ news: { title, text, played }, other }: { news: CardNews; other: string }) {
  const { card, mine } = played!;
  return (
    <div className={`played ${mine ? 'mine' : 'theirs'}${card ? '' : ' secret'}`} style={{ '--shows': `${mine ? CARD_SHOWS.mine : CARD_SHOWS.theirs}s` } as CSSProperties} aria-hidden="true">
      <i className="rays" />
      <p className="who">{mine ? 'Você jogou' : `${other} jogou`}</p>
      <div className="flies"><div className="turns">
        <div className="side back"><b>?</b></div>
        {card && <div className="side front"><CardArt card={card} /><strong>{title}</strong></div>}
      </div></div>
      <p className="what">{text}</p>
    </div>
  );
}

/** What the cards just did, for the one looking. Null when there is nothing to tell. */
export function cardNews({ moves, you }: GameView, other: string): CardNews | null {
  const find = <T extends GameView['moves'][number]['type']>(...types: T[]) => moves.find((m): m is Extract<GameView['moves'][number], { type: T }> => types.includes(m.type as T));
  const trap = find('mine', 'mirror'), moved = find('moved'), card = find('card'), skipped = find('skipped'), dealt = find('dealt');
  if (trap?.type === 'mine') return trap.player === you ? { title: 'Mina!', text: `${other} perde a próxima vez` } : { title: 'Mina!', text: 'Você perde a próxima vez' };
  if (trap) return trap.player === you ? { title: 'Espelho!', text: `Veja o mar em volta de ${nameOf(trap.cell)}` } : { title: 'Espelho!', text: `${other} viu o seu mar em volta de ${nameOf(trap.cell)}` };
  if (card) {
    const mine = card.player === you, played = { card: card.card, mine };
    if (!card.card) return { title: 'Carta secreta', text: `${other} escondeu algo no mar`, played };
    const text = mine
      ? { mirror: 'Escondido no seu mar', mines: 'Escondidas no seu mar', manoeuvre: 'Seu navio está inteiro de novo', sonar: 'Amarelo é navio, contorno é água', salvo: 'Você tem dois tiros' }
      : { mirror: '', mines: '', manoeuvre: `O navio atingido em ${moved ? nameOf(moved.cell) : ''} fugiu, consertado`, sonar: `${other} espiou 4 casas do seu mar`, salvo: `${other} tem dois tiros` };
    return { title: CARD_TEXT[card.card].name, text: text[card.card], played };
  }
  if (skipped) return { title: 'Perdeu a vez', text: skipped.player === you ? 'Você atirou numa mina' : `${other} atirou numa mina` };
  // Your own has a whole show: see Dealt.
  if (dealt && dealt.player !== you) return { title: 'Carta nova', text: `${other} recebeu uma carta` };
  return null;
}
