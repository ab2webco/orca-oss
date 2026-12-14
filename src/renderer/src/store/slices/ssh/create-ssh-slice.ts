// ORCA-1718 stand-in: our mounted SSH slice; upstream's own was never mounted, so its connection generations stayed 0.
export {
  createSshSlice,
  getLocalSshTargetConnectionGeneration,
  type SshCredentialRequest,
  type SshSlice
} from '../ssh'
