// Why: copied upstream markdown plugins set mdast `data.hName`/`hProperties`, typed by this
// package's augmentation; the renderer program loads it through remark-rehype, main does not.
export type {} from 'mdast-util-to-hast'
