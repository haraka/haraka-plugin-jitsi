// Runs once haraka exports the video call provider interface (4.0.0-alpha.18).
// `test:types` checks that this plugin's definitions and the interface it implements agree.
import type { VideoProvider, VideoRole } from 'haraka/core'
import jitsi from '../../index.js'

// the plugin is a definition others can load, and the provider it registers fits Haraka's interface
const definition: typeof jitsi = jitsi
const provider: VideoProvider = {
  id: 'x',
  meeting: async () => ({ hostPath: '/h', guestPath: '/j' }),
  join: async (_b, role: VideoRole) => (role === 'host' ? 'https://h' : 'https://g'),
}
void definition
void provider
