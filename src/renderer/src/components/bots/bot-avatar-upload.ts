// ORCA-1718 stand-in: our build uploads no bot pictures, so a picture goes to a paired host as it is.
export async function pairedHostAvatarPng(png: string): Promise<string> {
  return png
}
