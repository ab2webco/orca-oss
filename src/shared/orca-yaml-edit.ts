import { isMap, parseDocument, type Document } from 'yaml'
import { isOrcaYamlTextWithinLimit } from './orca-yaml-file-limit'

export type OrcaYamlEdit =
  | { ok: true; text: string }
  | { ok: false; reason: 'invalid' | 'too-large' }

/** orca.yaml's text after `apply`; every line and comment it does not touch stays, so hook trust,
 *  which hashes script text, is untouched. Refused when the file or a key on `path` is not a mapping. */
export function editOrcaYaml(
  text: string,
  path: readonly string[],
  apply: (document: Document) => void
): OrcaYamlEdit {
  const document = parseDocument(text, { uniqueKeys: true })
  const isMapping = (node: unknown): boolean => node === null || node === undefined || isMap(node)
  const steps = path.map((_, at) => path.slice(0, at + 1))
  if (
    document.errors.length > 0 ||
    !isMapping(document.contents) ||
    !steps.every((step) => isMapping(document.getIn(step)))
  ) {
    return { ok: false, reason: 'invalid' }
  }
  for (const step of steps) {
    // Why: a bare `orchestratorGame:` holds a null scalar, which setIn cannot descend into.
    if (document.getIn(step) === null) {
      document.setIn(step, document.createNode({}))
    }
  }
  apply(document)
  const next = document.toString()
  return isOrcaYamlTextWithinLimit(next)
    ? { ok: true, text: next }
    : { ok: false, reason: 'too-large' }
}
