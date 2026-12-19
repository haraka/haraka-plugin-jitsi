// Whether the installed haraka exports the video call provider interface (4.0.0-alpha.18).
export async function hasSeam() {
  try {
    return typeof (await import('haraka/core')).videoProviderRef === 'object'
  } catch {
    return false
  }
}
