/** A chip's labels run from its full one to its shortest; a lower priority is kept longer. */
export type Chip = { key: string; priority: number; labels: readonly [string, ...string[]] }
