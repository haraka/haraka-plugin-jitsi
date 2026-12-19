import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { describe, it } from 'node:test'

import { jaasRoom, jaasToken, jaasUrl } from '../lib/jaas.js'
import { jitsiToken, jitsiUrl } from '../lib/self-hosted.js'

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
})
const key = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const opts = {
  appId: 'vpaas-magic-cookie-test',
  kid: 'vpaas-magic-cookie-test/1',
  privateKey: key,
}

const decode = (token) => {
  const [h, b, s] = token.split('.')
  const json = (x) =>
    JSON.parse(
      Buffer.from(x.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(),
    )
  return {
    header: json(h),
    claims: json(b),
    sig: Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
    data: `${h}.${b}`,
  }
}

describe('jaasToken', () => {
  it('is an RS256 token whose header names the key id', () => {
    const t = decode(
      jaasToken(
        opts,
        jaasRoom(opts.appId, 'r1'),
        { id: 'u1', name: 'Ann', moderator: false },
        1_700_000_000_000,
        60_000,
      ),
    )
    assert.equal(t.header.alg, 'RS256')
    assert.equal(t.header.kid, opts.kid)
    assert.equal(t.header.typ, 'JWT')
    assert.ok(verify('rsa-sha256', Buffer.from(t.data), publicKey, t.sig))
  })

  it('carries the claims 8x8 documents, and only what the meeting needs', () => {
    const t = decode(
      jaasToken(
        opts,
        jaasRoom(opts.appId, 'r1'),
        { id: 'u1', name: 'Ann', moderator: false },
        1_700_000_000_000,
        60_000,
      ),
    )
    assert.equal(t.claims.aud, 'jitsi')
    assert.equal(t.claims.iss, 'chat')
    assert.equal(t.claims.room, `${opts.appId}/r1`)
    assert.equal(t.claims.exp - t.claims.iat, 60)
    assert.deepEqual(t.claims.context, {
      user: { id: 'u1', name: 'Ann', moderator: false },
      features: {},
    })
    assert.equal('email' in t.claims.context.user, false)
  })

  it('gives the moderator right to the host only', () => {
    const host = decode(
      jaasToken(opts, 'x', { id: 'h', name: 'Host', moderator: true }, 0, 1000),
    )
    const guest = decode(
      jaasToken(
        opts,
        'x',
        { id: 'g', name: 'Guest', moderator: false },
        0,
        1000,
      ),
    )
    assert.equal(host.claims.context.user.moderator, true)
    assert.equal(guest.claims.context.user.moderator, false)
  })

  it('expires at now + ttl', () => {
    const now = 1_700_000_000_000
    const t = decode(
      jaasToken(
        opts,
        'x',
        { id: 'u', name: 'n', moderator: false },
        now,
        10 * 60 * 1000,
      ),
    )
    assert.equal(t.claims.iat, now / 1000)
    assert.equal(t.claims.nbf, now / 1000)
    assert.equal(t.claims.exp, now / 1000 + 600)
  })
})

describe('jaasUrl', () => {
  it('is the 8x8.vc page of the room under the App ID, with the token in the fragment', () => {
    const url = new URL(jaasUrl('vpaas-magic-cookie-test', 'slug-abc', 'T.O.K'))
    assert.equal(url.origin, 'https://8x8.vc')
    assert.equal(url.pathname, '/vpaas-magic-cookie-test/slug-abc')
    assert.equal(url.hash, '#jwt=T.O.K')
  })

  it('percent-encodes a room name that is not URL-safe', () => {
    assert.equal(new URL(jaasUrl('app', 'a b', 't')).pathname, '/app/a%20b')
  })
})

describe('jitsiToken (self-hosted)', () => {
  const self = {
    baseUrl: 'https://meet.example',
    appId: 'haraka',
    appSecret: 's3cret',
  }

  it('is an HS256 token with the app id as aud and iss, verifiable with the shared secret', async () => {
    const t = decode(
      jitsiToken(
        self,
        'room1',
        { id: 'u', name: 'Ann', moderator: false },
        1_700_000_000_000,
        60_000,
      ),
    )
    assert.equal(t.header.alg, 'HS256')
    assert.equal(t.claims.aud, 'haraka')
    assert.equal(t.claims.iss, 'haraka')
    assert.equal(t.claims.room, 'room1')
    const expected = (await import('node:crypto'))
      .createHmac('sha256', 's3cret')
      .update(t.data)
      .digest()
    assert.ok(expected.equals(t.sig))
  })

  it('builds the meeting URL on the configured base URL', () => {
    const url = new URL(jitsiUrl('https://meet.example', 'room1', 'T'))
    assert.equal(url.origin, 'https://meet.example')
    assert.equal(url.pathname, '/room1')
    assert.equal(url.hash, '#jwt=T')
  })
})
