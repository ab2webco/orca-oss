// ORCA-1718 stand-in: shares our terminal's stale-visibility latch so both see one proof.
export {
  isDocumentVisibilityProvenStale,
  registerStaleDocumentVisibilityRecovery
} from '../../stale-document-visibility'
