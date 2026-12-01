/** The text editor, preview, and old-board importer share this table dialect. */
export function tableCells(line: string): string[] {
  const cells = [''];
  const source = line.trim().replace(/^\|/, '');
  for (let i = 0; i < source.length; i++) {
    const char = source[i]!;
    if (char === '\\' && (source[i + 1] === '|' || source[i + 1] === '\\')) {
      cells[cells.length - 1] = cells[cells.length - 1]! + source[++i]!;
    } else if (char === '|' && i < source.length - 1) {
      cells.push('');
    } else if (char !== '|') {
      cells[cells.length - 1] = cells[cells.length - 1]! + char;
    }
  }
  return cells.map((cell) => cell.trim());
}

export function escapeCell(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ↵ ');
}

export function markdownTable(columns: string[], rows: string[][]): string {
  const width = Math.max(columns.length, ...rows.map((row) => row.length));
  if (!width) return '';
  const line = (row: string[]) => '| ' +
    Array.from({ length: width }, (_, i) => escapeCell(row[i] ?? '')).join(' | ') + ' |';
  return [
    ...(columns.length ? [line(columns), line(Array<string>(width).fill('---'))] : []),
    ...rows.map(line),
  ].join('\n');
}
