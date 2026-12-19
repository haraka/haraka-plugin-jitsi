import { createPrivateKey, sign } from 'node:crypto'
import { subjectFragment } from './subject.js'

/**
 * A JaaS (8x8 Jitsi as a Service) meeting token, from 8x8's published JWT description:
 * https://developer.8x8.com/jaas/docs/api-keys-jwt. RS256 with the account's RSA private key; the header's `kid`
 * names the public key uploaded to the JaaS console.
 */

/**
 * The JaaS token header: `kid` is the API key id from the JaaS console.
 *
 * @typedef {object} JaasHeader
 * @property {'RS256'} alg
 * @property {string} kid
 * @property {'JWT'} typ
 */

/**
 * Only what a meeting needs. No email, no avatar: a display name is all JaaS is told.
 *
 * @typedef {object} JaasClaims
 * @property {'jitsi'} aud
 * @property {'chat'} iss
 * @property {string} sub
 * @property {string} room
 * @property {number} iat
 * @property {number} nbf
 * @property {number} exp
 * @property {{ user: { id: string, name: string, moderator: boolean }, features: Record<string, boolean> }} context
 */

/**
 * @typedef {object} JaasOptions
 * @property {string} appId The App ID from the JaaS console (`vpaas-magic-cookie-…`).
 * @property {string} kid The API key id (`kid`) shown beside the uploaded public key.
 * @property {string} privateKey The account's RSA private key, PEM.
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
 * The token for one participant of one room. `exp` is `now + ttlMs`: a link that leaks stops working on its own.
 * Guests never get moderator rights or features; the host gets moderator only.
 *
 * @param {JaasOptions} o
 * @param {string} room the room name alone: JaaS rejects a `room` claim that carries the App ID
 * @param {Participant} who
 * @param {number} now epoch ms
 * @param {number} ttlMs
 * @returns {string}
 */
export function jaasToken(o, room, who, now, ttlMs) {
  const iat = Math.floor(now / 1000)
  /** @type {JaasHeader} */
  const header = { alg: 'RS256', kid: o.kid, typ: 'JWT' }
  /** @type {JaasClaims} */
  const claims = {
    aud: 'jitsi',
    iss: 'chat',
    sub: o.appId,
    room,
    iat,
    nbf: iat,
    exp: iat + Math.floor(ttlMs / 1000),
    context: {
      user: { id: who.id, name: who.name, moderator: who.moderator },
      features: {},
    },
  }
  const head = b64url(JSON.stringify(header))
  const body = b64url(JSON.stringify(claims))
  const sig = sign(
    'rsa-sha256',
    Buffer.from(`${head}.${body}`),
    createPrivateKey(o.privateKey),
  )
  return `${head}.${body}.${b64url(sig)}`
}

/**
 * The meeting page for a room under the App ID. JaaS reads the token from the query string only; a `#jwt=` fragment is
 * ignored and the visitor joins unauthenticated.
 *
 * @param {string} appId
 * @param {string} room
 * @param {string} token
 * @param {string} [title] shown above the call, in place of the room name
 * @returns {string}
 */
export const jaasUrl = (appId, room, token, title = '') =>
  `https://8x8.vc/${appId}/${encodeURIComponent(room)}?jwt=${token}${subjectFragment(title)}`
