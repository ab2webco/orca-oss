// Why async: readFileSync(0) throws EAGAIN on a pipe whose writer has not written yet, so a hook on a
// loaded machine would act on no input at all (and its late writer would hit EPIPE).
/** All of stdin as text, once its writer closes it. */
export async function readStdinText(stream = process.stdin) {
  const chunks = []
  for await (const chunk of stream) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}
