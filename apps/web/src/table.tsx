// Joins the screens to the 3D scene, which loads on its own after the first screen.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { SeaView } from '@batalha-naval/rules';
import type { Stage } from './scene/stage.ts';

type Table = Stage | null | 'failed';
const TableContext = createContext<Table>(null);
export const useTable = (): Stage | null => { const table = useContext(TableContext); return table === 'failed' ? null : table; };

export function TableProvider({ children }: { children: ReactNode }) {
  const [table, setTable] = useState<Table>(null), flash = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const canvas = document.getElementById('table') as HTMLCanvasElement;
    // The letters on the boards are drawn with this font.
    Promise.all([import('./scene/stage.ts'), document.fonts.load("62px 'Bowlby One'").catch(() => {})]).then(([{ Stage }]) => {
      const stage = new Stage(canvas);
      stage.onFlash = (force) => flash.current?.animate([{ opacity: force }, { opacity: 0 }], { duration: 220, easing: 'ease-out' });
      setTable(stage);
    }).catch((error) => { console.error(error); setTable('failed'); });
  }, []);
  return (
    <TableContext value={table}>
      {table === 'failed' ? <main className="broken"><h1>Batalha naval</h1><p>Este aparelho não conseguiu abrir o jogo em 3D. Tente atualizar o navegador ou recarregar a página.</p><button className="yellow" onClick={() => location.reload()}>Recarregar</button></main> : children}
      <div ref={flash} className="flash" />
    </TableContext>
  );
}

/** A screen over the table: something on top and a panel below, or beside the board on a wide window (`aside`). The board fits in what is left. */
export function Frame({ top, panel, aside = false, children }: { top: ReactNode; panel: ReactNode; aside?: boolean; children?: ReactNode }) {
  const table = useTable(), header = useRef<HTMLElement>(null), footer = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!table) return;
    const measure = () => {
      const head = header.current!.getBoundingClientRect(), foot = footer.current!.getBoundingClientRect();
      if (aside && innerWidth > innerHeight * 1.1) return table.setInsets({ top: 12, right: 12, bottom: 12, left: foot.right });
      const top = head.bottom;
      // A tall panel covers the board instead of squeezing it to nothing.
      table.setInsets({ top, right: 0, left: 0, bottom: Math.max(0, Math.min(innerHeight - foot.top, innerHeight - top - 200)) });
    };
    const watch = new ResizeObserver(measure);
    watch.observe(header.current!);
    watch.observe(footer.current!);
    addEventListener('resize', measure);
    measure();
    return () => { watch.disconnect(); removeEventListener('resize', measure); };
  }, [table, aside]);
  return <>{children}<main className={aside ? 'frame aside' : 'frame'}><header ref={header}>{top}</header><footer ref={footer}>{panel}</footer></main></>;
}

const HOME: SeaView = {
  fleet: [{ cell: 22, down: false }, { cell: 8, down: true }, { cell: 64, down: false }, { cell: 41, down: true }, { cell: 87, down: false }],
  hits: [23, 24, 25, 18, 28, 65], misses: [3, 16, 35, 47, 59, 72, 79, 90, 94], sunk: [null, null, null, null, null], seen: [], traps: [], cards: 0, skip: false, present: true, ready: true,
};
/** The board turning slowly behind the menus. */
export function useHomeBoard(): void {
  const table = useTable();
  useEffect(() => table?.showHome(HOME), [table]);
}
