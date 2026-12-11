export const boardPositions = Array.from({length: 16}, (_, index) => index + 1)
export const boardLines = [
  {key: 'row_1', positions: [1, 2, 3, 4]},
  {key: 'row_2', positions: [5, 6, 7, 8]},
  {key: 'row_3', positions: [9, 10, 11, 12]},
  {key: 'row_4', positions: [13, 14, 15, 16]},
  {key: 'column_1', positions: [1, 5, 9, 13]},
  {key: 'column_2', positions: [2, 6, 10, 14]},
  {key: 'column_3', positions: [3, 7, 11, 15]},
  {key: 'column_4', positions: [4, 8, 12, 16]},
  {key: 'diagonal_down', positions: [1, 6, 11, 16]},
  {key: 'diagonal_up', positions: [4, 7, 10, 13]},
]
