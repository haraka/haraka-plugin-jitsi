import { createHmac } from 'node:crypto'
import { subjectFragment } from './subject.js'

/**
 * A self-hosted Jitsi Meet token (AUTH_TYPE=jwt): HMAC-SHA256 with the shared JWT_APP_SECRET, as the Jitsi handbook's
 * deployment guide describes it. `aud` and `iss` are both the JWT_APP_ID.
 */

/**
 * @typedef {object} SelfHostedOptions
 * @property {string} baseUrl The meeting server's public base URL, without a trailing slash.
 * @property {string} appId Jitsi's JWT_APP_ID.
 * @property {string} appSecret Jitsi's JWT_APP_SECRET.
 */

/**
 * @typedef {object} Participant
 * @property {string} id
 * @property {string} name
 * @property {boolean} moderator
 */

const b64url = (/** @type {string | Buffer} */ s) =>
  Buffer.from(s)
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')

/**
 * The token for one participant of one room; the same claims as JaaS, signed with the shared secret.
 *
 * @param {SelfHostedOptions} o
 * @param {string} room
 * @param {Participant} who
 * @param {number} now epoch ms
 * @param {number} ttlMs
 * @returns {string}
 */
export function jitsiToken(o, room, who, now, ttlMs) {
  const iat = Math.floor(now / 1000)
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      aud: o.appId,
      iss: o.appId,
      sub: o.appId,
      room,
      iat,
      nbf: iat,
      exp: iat + Math.floor(ttlMs / 1000),
      context: {
        user: { id: who.id, name: who.name, moderator: who.moderator },
        features: {},
      },
    }),
  )
  const sig = createHmac('sha256', o.appSecret)
    .update(`${header}.${claims}`)
    .digest()
  return `${header}.${claims}.${b64url(sig)}`
}

/**
 * @param {string} baseUrl
 * @param {string} room
 * @param {string} token
 * @param {string} [title] shown above the call, in place of the room name
 * @returns {string}
 */
export const jitsiUrl = (baseUrl, room, token, title = '') =>
  `${baseUrl}/${encodeURIComponent(room)}?jwt=${token}${subjectFragment(title)}`
