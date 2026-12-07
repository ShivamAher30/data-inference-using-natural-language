export function tableFile(filename, columns, rows) {
  const csv = [columns, ...rows].map(row => row.join(',')).join('\n');
  return new File([csv], filename, { type: 'text/csv' });
}

export const months = [
  ['2025-01-01', 'Jan', 28400, 19200], ['2025-02-01', 'Feb', 26900, 18700],
  ['2025-03-01', 'Mar', 31000, 23100], ['2025-04-01', 'Apr', 33100, 22000],
  ['2025-05-01', 'May', 32000, 25700], ['2025-06-01', 'Jun', 39000, 27200],
];
export const retailSalesFile = () => tableFile('sample-retail-sales.csv', ['month', 'channel', 'revenue_usd'],
      months.flatMap(([date, , online, store]) => [[date, 'Online', online], [date, 'In store', store]]));
