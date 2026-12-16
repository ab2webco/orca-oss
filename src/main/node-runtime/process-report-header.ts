// Upstream's readProcessReportHeader (orcad/native-runtime/native-host-abi), without the orcad runtime it ships in.

// Network handles make getReport() reverse-resolve every open socket on this thread, which can block for minutes.
export function readProcessReportHeader(): unknown {
  const reporter = process.report
  const previousExcludeNetwork = 'excludeNetwork' in reporter ? reporter.excludeNetwork : undefined
  Object.assign(reporter, { excludeNetwork: true })
  try {
    const report = reporter.getReport()
    return 'header' in report ? report.header : undefined
  } finally {
    Object.assign(reporter, { excludeNetwork: previousExcludeNetwork })
  }
}
