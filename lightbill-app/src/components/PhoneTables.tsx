'use client';
import { useEffect } from 'react';

/**
 * On a phone every table of the page becomes one card a row (globals.css,
 * `table[data-cards]`), each value under its column's name. Lists laid out by
 * hand (`.stack-table`) and grids that only make sense as a grid
 * (`.keep-table`) and printable documents (`.print-area`) are left alone.
 */
export default function PhoneTables() {
  useEffect(() => {
    const label = () => {
      for (const table of document.querySelectorAll<HTMLTableElement>('.page-content table:not(.stack-table):not(.keep-table)')) {
        // A receipt or a payslip is a document: it keeps its layout on screen and on paper.
        if (table.closest('.print-area')) continue;
        const heads = [...(table.tHead?.rows[0]?.cells ?? [])].map((th) => th.textContent?.trim() ?? '');
        if (heads.length === 0) continue;
        table.dataset.cards = '';
        for (const row of [...table.tBodies].flatMap((body) => [...body.rows])) {
          [...row.cells].forEach((cell, i) => {
            const name = cell.colSpan > 1 ? '' : heads[i] ?? '';
            if (cell.dataset.label !== name) cell.dataset.label = name;
          });
        }
      }
    };
    label();
    // Rows arrive after loading, paging, filtering and a change of language.
    const observer = new MutationObserver(label);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => observer.disconnect();
  }, []);
  return null;
}
