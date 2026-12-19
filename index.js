import { definePlugin } from 'haraka'
import { joinPaths, videoProviderRef } from 'haraka/core'
import { jaasRoom, jaasToken, jaasUrl } from './lib/jaas.js'
import { jitsiToken, jitsiUrl } from './lib/self-hosted.js'

/**
 * Jitsi video calls for booking pages: the `video.provider` service the booking engine asks for a meeting.
 * A Jitsi room exists when someone joins it with a token, so there is nothing to create: the two join paths are
 * core's, and `join` signs a short-lived token for the room and answers the meeting URL.
 *
 * Nobody with only a link can take a room over: core gives the host path to the booking's owner alone (a signed-in
 * Haraka session), the guest path is checked against the booking and its time window, and only the host's token
 * carries moderator rights.
 */

/** The token outlives the page load by a little, so a redirect that is retried still works. */
const TOKEN_TTL_MS = 10 * 60 * 1000

/**
 * @typedef {object} JitsiConfig
 * @property {'jaas'|'self-hosted'} mode
 * @property {string} app_id
 * @property {string} kid
 * @property {string|null} private_key
 * @property {string} base_url
 * @property {string|null} app_secret
 */

export default definePlugin({
  name: 'jitsi',
  config: {
    file: 'jitsi.ini',
    schema: {
      main: {
        mode: 'enum:jaas|self-hosted=jaas',
        /** JaaS: the App ID from the console (`vpaas-magic-cookie-…`). */
        app_id: 'string=',
        /** JaaS: the API key id (`kid`) beside the uploaded public key. */
        kid: 'string=',
        /** JaaS: the RSA private key, PEM. Usually `${file:/path/to/key}`. */
        private_key: 'secret?',
        /** Self-hosted: the meeting server's base URL. */
        base_url: 'string=',
        /** Self-hosted: Jitsi's JWT_APP_SECRET. */
        app_secret: 'secret?',
      },
    },
  },
  setup(env) {
    /** @type {JitsiConfig} */
    const cfg = env.config.main
    const now = () => Date.now()

    /**
     * The config as the chosen mode needs it; throws, naming what is missing, when it cannot be used. Read again on
     * every join, so an operator who fixes jitsi.ini needs no plugin reload for it to take effect.
     * @returns {{ mode: 'jaas', appId: string, kid: string, privateKey: string }
     *   | { mode: 'self-hosted', baseUrl: string, appId: string, appSecret: string }}
     */
    const checked = () => {
      if (cfg.mode === 'jaas') {
        const { app_id: appId, kid, private_key: privateKey } = cfg
        if (!appId || !kid || !privateKey) {
          throw new Error(
            'jitsi.ini [main]: jaas needs app_id, kid and private_key',
          )
        }
        return { mode: 'jaas', appId, kid, privateKey }
      }
      const { base_url: baseUrl, app_id: appId, app_secret: appSecret } = cfg
      if (!baseUrl || !appId || !appSecret) {
        throw new Error(
          'jitsi.ini [main]: self-hosted needs base_url, app_id and app_secret',
        )
      }
      return { mode: 'self-hosted', baseUrl, appId, appSecret }
    }
    checked()

    /** The room of a booking: its page's slug and the booking's id, so one booking never shares a room with another. */
    const roomOf = (/** @type {{ slug: string, id: string }} */ b) =>
      `${b.slug}-${b.id}`

    env.provideService(videoProviderRef, {
      id: 'jitsi',
      meeting: async (b) => joinPaths(b.slug, b.token),
      join: async (b, role) => {
        const c = checked()
        const room = roomOf(b)
        const host = role === 'host'
        const who = {
          id: host ? 'host' : 'guest',
          name: host ? 'Host' : 'Guest',
          moderator: host,
        }
        if (c.mode === 'jaas') {
          const token = jaasToken(
            c,
            jaasRoom(c.appId, room),
            who,
            now(),
            TOKEN_TTL_MS,
          )
          return jaasUrl(c.appId, room, token)
        }
        const token = jitsiToken(c, room, who, now(), TOKEN_TTL_MS)
        return jitsiUrl(c.baseUrl, room, token)
      },
    })
  },
})
