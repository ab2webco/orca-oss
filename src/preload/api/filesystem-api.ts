import type { RemoteFilePreviewAddress } from '../../shared/file-preview/remote-file-preview-address'
import type {
  AgentSessionAttachmentPathUploadResult,
  AgentSessionAttachmentUploadProgressEvent,
  AgentSessionAttachmentUploadTarget
} from '../../shared/agent-session/agent-session-attachments'
import type {
  RuntimeUploadFileStreamRequest,
  StagedRuntimeUploadFileIdentity
} from '../../shared/file-import/runtime-upload-staging-contract'
import type { SearchOptions, SearchResult } from '../../shared/code-search-types'
import type {
  DirEntry,
  FsChangedPayload,
  MarkdownDocument
} from '../../shared/filesystem-entry-types'
import type {
  LocalLogTailChangedPayload,
  LocalLogTailReadArgs,
  LocalLogTailReadResult,
  LocalLogTailWatchArgs
} from '../../shared/local-log-tail-types'
import type {
  PrepareDroppedPathsRequest,
  PreparedDroppedPaths
} from '../../shared/file-import/native-file-drop-preparation'
import type { ConvertedImageDestination } from '../../shared/native-chat/input/composer/agent-inline-image-types'
import type { LocalFileAccess } from '../../shared/file-access/local-file-access'
import type { RuntimeFileReadChunkResult } from '../../shared/file-content/runtime-file-read'
import type { SshMutationExpectation } from '../../shared/ssh-types'

export type ExportApi = {
  htmlToPdf: (args: {
    html: string
    title: string
  }) => Promise<
    { success: true; filePath: string } | { success: false; cancelled?: boolean; error?: string }
  >
}

export type FilesystemApi = {
  fs: {
    readDir: (args: { dirPath: string; connectionId?: string }) => Promise<DirEntry[]>
    readFile: (args: {
      filePath: string
      connectionId?: string
      includeLocalLogMetadata?: boolean
      /** `chat-image`: an image a chat shows, which may lie outside every project. */
      access?: LocalFileAccess
      /** Upstream's viewers ask for a media URL; this build answers with the bytes and no mediaUrl. */
      rangePreview?: boolean
      /** The editor's notebook view: a local .ipynb may read up to the notebook limit. */
      notebookLimit?: boolean
    }) => Promise<{
      content: string
      isBinary: boolean
      /** Never set here: no preview-grant protocol serves media by URL. */
      mediaUrl?: string
      isImage?: boolean
      mimeType?: string
      fileIdentity?: string
    }>
    readLocalLogTail: (args: LocalLogTailReadArgs) => Promise<LocalLogTailReadResult>
    startLocalLogTail: (args: LocalLogTailWatchArgs) => Promise<void>
    stopLocalLogTail: (args: { subscriptionId: string }) => Promise<void>
    onLocalLogTailChanged: (callback: (payload: LocalLogTailChangedPayload) => void) => () => void
    downloadFile: (args: {
      filePath: string
      connectionId: string
    }) => Promise<{ canceled: true } | { canceled: false; destinationPath: string }>
    downloadFolder: (args: {
      dirPath: string
      connectionId: string
    }) => Promise<{ canceled: true } | { canceled: false; destinationPath: string }>
    saveDownloadedFile: (args: {
      suggestedName: string
      content: string
      encoding: 'utf8' | 'base64'
    }) => Promise<{ canceled: true } | { canceled: false; destinationPath: string }>
    startDownloadedFile: (args: {
      suggestedName: string
    }) => Promise<
      { canceled: true } | { canceled: false; transferId: string; destinationPath: string }
    >
    appendDownloadedFileChunk: (args: {
      transferId: string
      contentBase64: string
    }) => Promise<{ ok: true }>
    finishDownloadedFile: (args: {
      transferId: string
    }) => Promise<{ canceled: false; destinationPath: string }>
    cancelDownloadedFile: (args: { transferId: string }) => Promise<{ ok: true }>
    listMarkdownDocuments: (args: {
      rootPath: string
      connectionId?: string
    }) => Promise<MarkdownDocument[]>
    writeFile: (
      args: {
        filePath: string
        content: string
        connectionId?: string
      } & SshMutationExpectation
    ) => Promise<void>
    createFile: (
      args: {
        filePath: string
        connectionId?: string
      } & SshMutationExpectation
    ) => Promise<void>
    createDir: (
      args: { dirPath: string; connectionId?: string } & SshMutationExpectation
    ) => Promise<void>
    rename: (
      args: {
        oldPath: string
        newPath: string
        connectionId?: string
      } & SshMutationExpectation
    ) => Promise<void>
    copy: (
      args: {
        sourcePath: string
        destinationPath: string
        connectionId?: string
      } & SshMutationExpectation
    ) => Promise<void>
    deletePath: (
      args: {
        targetPath: string
        connectionId?: string
        recursive?: boolean
      } & SshMutationExpectation
    ) => Promise<void>
    authorizeExternalPath: (args: { targetPath: string }) => Promise<void>
    stat: (args: {
      filePath: string
      connectionId?: string
      /** `user-file` for a path the person named by a gesture, which may lie outside every project. */
      access?: LocalFileAccess
    }) => Promise<{ size: number; isDirectory: boolean; mtime: number }>
    /** Upstream streams a paired host's file to a viewer by URL; this build serves no media URLs, so
     *  it answers null and the viewer reads the file whole. */
    grantRuntimeFilePreview: (args: RemoteFilePreviewAddress) => Promise<{
      content: string
      isBinary: true
      mimeType: string
      mediaUrl: string
      isImage?: true
      size?: number
    } | null>
    /** `chat-image` access answers for an image outside every project; a missing one is refused, not false. */
    pathExists: (args: {
      filePath: string
      connectionId?: string
      access?: LocalFileAccess
    }) => Promise<boolean>
    listFiles: (args: {
      rootPath: string
      connectionId?: string
      excludePaths?: string[]
      requestToken?: string
      maxResults?: number
      /** What the quick-open box holds; a paired host may narrow by it, this one lists all and the caller filters. */
      searchQuery?: string
    }) => Promise<string[]>
    /** The file's path on this machine, or '' for a picture with no file behind it; desktop only. */
    getPathForFile?: (file: File) => string
    cancelListFiles: (args: { requestToken: string }) => Promise<void>
    /** Stops the search started with this `requestToken`; one already settled is left as it is. */
    cancelSearch: (args: { requestToken: string }) => Promise<void>
    search: (
      args: SearchOptions & { connectionId?: string; requestToken?: string }
    ) => Promise<SearchResult>
    importExternalPaths: (
      args: {
        sourcePaths: string[]
        destDir: string
        connectionId?: string
        ensureDir?: boolean
      } & SshMutationExpectation
    ) => Promise<{
      results: (
        | {
            sourcePath: string
            status: 'imported'
            destPath: string
            kind: 'file' | 'directory'
            renamed: boolean
          }
        | {
            sourcePath: string
            status: 'skipped'
            reason: 'missing' | 'symlink' | 'permission-denied' | 'unsupported'
          }
        | {
            sourcePath: string
            status: 'failed'
            reason: string
          }
      )[]
    }>
    stageExternalPathsForRuntimeUpload: (args: {
      sourcePaths: string[]
      /** Name a dropped extensionless image by its bytes, for Orca-owned destinations. */
      nameExtensionlessImages?: boolean
    }) => Promise<{
      sources: (
        | {
            sourcePath: string
            status: 'staged'
            name: string
            kind: 'file' | 'directory'
            entries: (
              | { relativePath: string; kind: 'directory' }
              | ({
                  relativePath: string
                  kind: 'file'
                  contentBase64: string
                } & StagedRuntimeUploadFileIdentity)
            )[]
          }
        | {
            sourcePath: string
            status: 'skipped'
            reason: 'missing' | 'symlink' | 'permission-denied' | 'unsupported'
          }
        | {
            sourcePath: string
            status: 'failed'
            reason: string
          }
      )[]
    }>
    /** Uploads client-local files to the paired server owning the chat. */
    uploadPathsToAgentSessionAttachments: (
      args: AgentSessionAttachmentUploadTarget & { paths: string[]; requestId?: string }
    ) => Promise<AgentSessionAttachmentPathUploadResult>
    abortAgentSessionAttachmentUpload: (args: { requestId: string }) => Promise<void>
    onAgentSessionAttachmentUploadProgress: (
      callback: (payload: AgentSessionAttachmentUploadProgressEvent) => void
    ) => () => void
    /** Streams one staged file to a paired host; refused if the source changed since staging. */
    uploadExternalFileToRuntime: (
      args: RuntimeUploadFileStreamRequest
    ) => Promise<{ byteLength: number }>
    /** One page of a local file; a user-named file may lie outside every project. */
    readFileChunk: (args: {
      filePath: string
      connectionId?: string
      access?: LocalFileAccess
      offset: number
      length: number
    }) => Promise<RuntimeFileReadChunkResult>
    /** Copies dropped files that may vanish (a macOS drag from an app's temp folder) before they are used. */
    prepareDroppedPaths: (args: PrepareDroppedPathsRequest) => Promise<PreparedDroppedPaths>
    /** Saves a JPEG converted from an attached HEIC/HEIF/TIFF where its chat keeps attachments. */
    saveConvertedImage: (args: {
      name: string
      bytes: Uint8Array
      destination: ConvertedImageDestination
    }) => Promise<string>
    /** Removes temp copies once their upload or staging settled. */
    discardConvertedImages: (paths: string[]) => Promise<void>
    resolveDroppedPathsForAgent: (
      args: {
        paths: string[]
        worktreePath: string
        connectionId?: string
      } & SshMutationExpectation
    ) => Promise<{
      resolvedPaths: string[]
      skipped: {
        sourcePath: string
        reason: 'missing' | 'symlink' | 'permission-denied' | 'unsupported'
      }[]
      failed: { sourcePath: string; reason: string }[]
    }>
    watchWorktree: (args: { worktreePath: string; connectionId?: string }) => Promise<void>
    unwatchWorktree: (args: { worktreePath: string; connectionId?: string }) => Promise<void>
    onFsChanged: (callback: (payload: FsChangedPayload) => void) => () => void
  }
  notebook: {
    runPythonCell: (args: {
      filePath: string
      code: string
      preamble?: string
      connectionId?: string | null
    }) => Promise<{
      stdout: string
      stderr: string
      exitCode: number | null
      error?: string
    }>
  }
  export: ExportApi
}
