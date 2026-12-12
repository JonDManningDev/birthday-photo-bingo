import positionsByLine from '../../../board-lines.json' with {type: 'json'}

export const boardLines = Object.entries(positionsByLine).map(([key, positions]) => ({key, positions}))
export const boardPositions = [...new Set(boardLines.flatMap(line => line.positions))].sort((a, b) => a - b)
