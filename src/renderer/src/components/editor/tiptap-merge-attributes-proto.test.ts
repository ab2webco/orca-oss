// @vitest-environment happy-dom
import { mergeAttributes } from '@tiptap/core'
import { DOMSerializer, Schema } from '@tiptap/pm/model'
import { describe, expect, it } from 'vitest'

// GHSA-cp6q-959q-f8rh, fixed by config/patches/@tiptap__core@3.22.5.patch until ORCA-1035 bumps tiptap.
describe('tiptap mergeAttributes', () => {
  it('keeps an own __proto__ key from becoming inherited DOM attributes', () => {
    const attributes = mergeAttributes(
      JSON.parse(
        '{"__proto__":{"data-inherited-canary":"present","src":"x-invalid://canary","onerror":"globalThis.__tiptapXss += 1"}}'
      )
    )
    const schema = new Schema({
      nodes: {
        doc: { content: 'image' },
        image: { toDOM: () => ['img', attributes] },
        text: {}
      }
    })
    const fragment = DOMSerializer.fromSchema(schema).serializeFragment(
      schema.node('doc', null, [schema.node('image')]).content,
      { document: window.document.implementation.createHTMLDocument() }
    )
    const image = fragment.firstChild as HTMLImageElement

    expect(Object.getPrototypeOf(attributes)).toBe(Object.prototype)
    expect(Object.hasOwn(attributes, '__proto__')).toBe(true)
    expect(attributes.onerror).toBeUndefined()
    expect(image.getAttribute('data-inherited-canary')).toBeNull()
    expect(image.getAttribute('src')).toBeNull()
    expect(image.getAttribute('onerror')).toBeNull()
    expect(({} as Record<string, unknown>).onerror).toBeUndefined()
  })
})
