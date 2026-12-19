import assert from 'node:assert/strict'
import { generateKeyPairSync, verify } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { clockServiceRef, definePlugin, videoProviderRef } from 'haraka'
import { createServer } from 'haraka-suite'
import jitsi from '../index.js'
import { hasSeam } from './seam.mjs'

if (!(await hasSeam())) {
  console.log(
    'skip: the server tests need haraka 4.0.0-alpha.18 (the video call provider interface)',
  )
  process.exit(0)
}

const ALICE = { username: 'alice@cal.test', password: 'alice-cal-password' }
const BOB = { username: 'bob@cal.test', password: 'bob-cal-password' }
// Monday 2 March 2026, 06:00 UTC
const NOW = Date.UTC(2026, 2, 2, 6, 0)
const BOOKING = [
  'urn:ietf:params:jmap:core',
  'https://harakamail.com/jmap/booking',
]
const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
})
const KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()

/**
 * A JMAP JSON response, walked freely by the test.
 * @typedef {Record<string, any>} Json
 */
// biome-ignore lint/suspicious/noExplicitAny: tests walk JMAP JSON responses freely

/**
 * @typedef {object} Suite
 * @property {import('haraka').Server} server
 * @property {string} url
 * @property {{ now(): number }} clock
 * @property {() => Promise<void>} close
 */

/** The real server with the store, auth, JMAP, DAV, the webmail, and this plugin loaded from config/plugins. */
/** @param {(keyFile: string) => string} jitsiIni @param {ReturnType<typeof definePlugin>[]} [plugins] */
async function start(jitsiIni, plugins = [jitsi]) {
  const root = await mkdtemp(path.join(tmpdir(), 'jitsi-plugin-'))
  const dir = path.join(root, 'config')
  const assets = path.join(root, 'webmail')
  await mkdir(dir)
  await mkdir(assets)
  await writeFile(
    path.join(assets, 'index.html'),
    '<!doctype html><title>webmail</title>',
  )
  await writeFile(
    path.join(assets, 'book.html'),
    '<!doctype html><title>book</title>',
  )
  const keyFile = path.join(root, 'jitsi.key')
  await writeFile(keyFile, KEY)
  /** @type {Record<string, string>} */
  const files = {
    services: 'store\nauth\njmap\ndav\nwebmail\nonboard\n',
    'dav.ini': '[main]\nallow_insecure=true\n',
    'store.ini':
      '[main]\ndriver=memory\nblob=memory\nsearch=none\n[sharing]\ndirectory_book=false\n',
    'http.ini': '[main]\nhost=127.0.0.1\nport=0\n',
    'jmap.ini':
      '[main]\nallow_insecure=true\n[booking]\nper_ip=0\nper_page=0\n',
    'webmail.ini': `[main]\nassets=${assets}\n`,
    'queue.ini': `[main]\ndir=${path.join(root, 'queue')}\nfsync=false\n`,
    'log.ini': '[main]\nlevel=warn\n',
    'onboard.ini': '[monitor]\nenabled=false\n[dnsbl]\nenabled=false\n',
    me: 'mail.cal.test\n',
    'accounts.json': JSON.stringify({
      domains: ['cal.test'],
      accounts: [
        { login: ALICE.username, password: ALICE.password },
        { login: BOB.username, password: BOB.password },
      ],
    }),
    'auth.ini': `[main]\nplaintext_without_tls=true\nscrypt_cost=10\n[directory]\npath=${root}/directory.sqlite\n[bootstrap]\naccounts=config/accounts.json\n`,
    plugins: `${plugins.map((p) => p.name).join('\n')}\n`,
    'jitsi.ini': jitsiIni(keyFile),
  }
  for (const [name, body] of Object.entries(files))
    await writeFile(path.join(dir, name), body)
  const clock = { now: () => NOW, monotonic: () => performance.now() }
  const server = await createServer({
    config: { dir },
    log: { sinks: [{ format: 'json', write: () => {} }], level: 'warn' },
    services: [{ ref: clockServiceRef, impl: clock }],
    plugins,
  }).catch(async (/** @type {unknown} */ err) => {
    await rm(root, { recursive: true, force: true })
    throw err
  })
  await server.listen()
  return {
    server,
    url: `http://127.0.0.1:${server.http?.port}`,
    clock,
    close: async () => {
      await server.close()
      await rm(root, { recursive: true, force: true })
    },
  }
}

/** @param {{ username: string, password: string }} who */
const basic = (who) =>
  `Basic ${Buffer.from(`${who.username}:${who.password}`).toString('base64')}`

/** @param {string} keyFile */
const JaaS_INI = (keyFile) =>
  `[main]\nmode=jaas\napp_id=vpaas-magic-cookie-test\nkid=vpaas-magic-cookie-test/1\nprivate_key=\${file:${keyFile}}\n`

/** Reads a JaaS token and checks its signature against the test's public key. */
/** @param {string} token */
function verified(token) {
  const [h, b, s] = token.split('.')
  const json = (/** @type {string} */ x) =>
    JSON.parse(
      Buffer.from(x.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(),
    )
  const ok = verify(
    'rsa-sha256',
    Buffer.from(`${h}.${b}`),
    publicKey,
    Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
  )
  return { ok, claims: json(b) }
}
/** @param {string | null} url */
const jwtOf = (url) => {
  assert.ok(url)
  return new URL(url).searchParams.get('jwt')
}
const GUEST_LINK =
  /^https:\/\/8x8\.vc\/vpaas-magic-cookie-test\/alice-video-[A-Za-z0-9_-]{22}\?jwt=[A-Za-z0-9_.-]+(#config\.subject=[A-Za-z0-9%._~-]+)?$/

describe('the jitsi plugin with a JaaS account', () => {
  /** @type {Suite} */
  let s
  /** @type {string} */
  let accountId
  /** @type {string} */
  let token
  /** @type {string} */
  let guestUrl
  /** @type {string} */
  let jaasGuestPath
  const jmap = async (/** @type {unknown[][]} */ calls) => {
    const res = await fetch(`${s.url}/jmap/api`, {
      method: 'POST',
      headers: {
        authorization: basic(ALICE),
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        using: BOOKING,
        methodCalls: calls.map(([n, a], i) => [
          n,
          { accountId, .../** @type {Json} */ (a) },
          `c${i}`,
        ]),
      }),
    })
    assert.equal(res.status, 200)
    return /** @type {Json} */ (await res.json()).methodResponses.map(
      (/** @type {Json[]} */ r) => r[1],
    )
  }
  const one = async (/** @type {string} */ name, /** @type {Json} */ args) =>
    /** @type {Json} */ ((await jmap([[name, args]]))[0])
  const signIn = async (
    /** @type {{ username: string, password: string }} */ user,
  ) => {
    const res = await fetch(`${s.url}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(user),
    })
    assert.equal(res.status, 200)
    return /** @type {string} */ (
      (res.headers.get('set-cookie') ?? '').split(';')[0]
    )
  }

  before(async () => {
    s = await start(JaaS_INI)
    const session = /** @type {Json} */ (
      await (
        await fetch(`${s.url}/jmap/session`, {
          headers: { authorization: basic(ALICE) },
        })
      ).json()
    )
    accountId = session.primaryAccounts['https://harakamail.com/jmap/booking']
    assert.equal(
      session.capabilities['https://harakamail.com/jmap/booking'].videoProvider,
      'jitsi',
    )
    const made = await one('BookingPage/set', {
      create: {
        v: {
          slug: 'alice-video',
          title: 'Intro call',
          hours: { mo: [{ start: '09:00', end: '11:00' }] },
          timeZone: 'Etc/UTC',
          minNotice: 0,
          video: true,
        },
      },
    })
    assert.ok(made.created.v)
    s.clock.now = () => Date.UTC(2026, 2, 2, 8, 0)
    const res = await fetch(`${s.url}/book/alice-video/book`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        start: '2026-03-02T09:00:00Z',
        name: 'Vera Visitor',
        email: 'vera@example.test',
      }),
    })
    assert.equal(res.status, 201)
    const b = /** @type {Json} */ (await res.json())
    // the stored link is core's route: no Jitsi URL, no token, in the event or the invitation
    assert.match(
      b.videoUrl,
      new RegExp(`^${s.url}/book/alice-video/j/[A-Za-z0-9_-]{44}$`),
    )
    guestUrl = b.videoUrl
    token = b.url.slice(b.url.lastIndexOf('/') + 1)
  })
  after(async () => {
    await s?.close()
  })

  it('puts no token in the invitation: the guest link core stores is the core path, signed only when followed', () => {
    // The booking's videoUrl is the core route; the JaaS URL is minted at join time, so nothing long-lived is emailed.
    assert.match(guestUrl, new RegExp(`^${s.url}/book/alice-video/j/${token}$`))
  })

  it('lets the guest in inside the window, with a fresh guest token', async () => {
    s.clock.now = () => Date.UTC(2026, 2, 2, 8, 50)
    const r = await fetch(guestUrl, { redirect: 'manual' })
    assert.equal(r.status, 302)
    const loc = r.headers.get('location')
    assert.match(loc, GUEST_LINK)
    // the meeting shows the booking's title, not the room name
    const subject = JSON.parse(
      new URLSearchParams(new URL(loc).hash.slice(1)).get('config.subject'),
    )
    assert.ok(
      subject.length > 0 &&
        !subject.includes(new URL(loc).pathname.split('/').pop()),
    )
    jaasGuestPath = loc
    const { ok, claims } = verified(jwtOf(loc))
    assert.ok(
      ok,
      'signed with the private key whose public half is on the JaaS console',
    )
    assert.equal(claims.aud, 'jitsi')
    assert.equal(claims.iss, 'chat')
    assert.equal(claims.room, new URL(loc).pathname.split('/')[2])
    assert.equal(claims.context.user.moderator, false)
    assert.equal(claims.exp - claims.iat, 600)
    assert.equal('email' in claims.context.user, false)
  })

  it('refuses the guest outside the window', async () => {
    s.clock.now = () => Date.UTC(2026, 2, 2, 20, 0)
    const r = await fetch(guestUrl, { redirect: 'manual' })
    assert.equal(r.status, 403)
    assert.equal(r.headers.get('location'), null)
    s.clock.now = () => Date.UTC(2026, 2, 2, 9, 0)
  })

  it('gives the host link only to the signed-in owner, as a moderator token', async () => {
    const host = `${s.url}/book/alice-video/h/${token}`
    const out = await fetch(host, { redirect: 'manual' })
    assert.equal(out.status, 302)
    assert.match(out.headers.get('location'), /return=/)

    const asBob = await fetch(host, {
      redirect: 'manual',
      headers: { cookie: await signIn(BOB) },
    })
    assert.equal(asBob.status, 403)
    assert.equal(asBob.headers.get('location'), null)

    const asAlice = await fetch(host, {
      redirect: 'manual',
      headers: { cookie: await signIn(ALICE) },
    })
    assert.equal(asAlice.status, 302)
    const { ok, claims } = verified(jwtOf(asAlice.headers.get('location')))
    assert.ok(ok)
    assert.equal(claims.context.user.moderator, true)
    // the same room as the guest link, so the owner and the visitor meet
    assert.equal(
      new URL(asAlice.headers.get('location')).pathname,
      new URL(jaasGuestPath).pathname,
    )
  })
})

describe('the jitsi plugin, self-hosted', () => {
  it('signs with the shared secret and links to the configured server', async () => {
    const s = await start(
      () =>
        '[main]\nmode=self-hosted\nbase_url=https://meet.example\napp_id=haraka\napp_secret=s3cret\n',
    )
    try {
      const provider = s.server.services.get(videoProviderRef)
      assert.equal(provider.id, 'jitsi')
      const url = await provider.join(
        {
          id: 'abc',
          slug: 'pg',
          token: 't',
          title: 'T',
          start: 0,
          end: 1,
          timeZone: 'UTC',
        },
        'guest',
      )
      assert.match(
        url,
        /^https:\/\/meet\.example\/pg-abc\?jwt=[A-Za-z0-9_.-]+#config\.subject=%22T%22$/,
      )
      const b = url.split('?jwt=')[1].split('.')[1]
      const claims = JSON.parse(
        Buffer.from(
          b.replace(/-/g, '+').replace(/_/g, '/'),
          'base64',
        ).toString(),
      )
      assert.equal(claims.aud, 'haraka')
      assert.equal(claims.room, 'pg-abc')
    } finally {
      await s.close()
    }
  })
})

describe('the jitsi plugin refuses a config it cannot use', () => {
  it('jaas without a key', async () => {
    await assert.rejects(
      start(
        () =>
          '[main]\nmode=jaas\napp_id=vpaas-magic-cookie-test\nkid=k\nprivate_key=\n',
      ),
      /app_id, kid and private_key/,
    )
  })
  it('self-hosted without a secret', async () => {
    await assert.rejects(
      start(
        () =>
          '[main]\nmode=self-hosted\nbase_url=https://meet.example\napp_id=a\napp_secret=\n',
      ),
      /base_url, app_id and app_secret/,
    )
  })
})

describe('a second video provider', () => {
  it('fails the start, naming both', async () => {
    const other = definePlugin({
      name: 'zoom',
      setup(env) {
        env.provideService(videoProviderRef, {
          id: 'zoom',
          meeting: async () => ({ hostPath: '', guestPath: '' }),
          join: async () => '',
        })
      },
    })
    await assert.rejects(
      start(JaaS_INI, [jitsi, other]),
      /video.provider is provided by jitsi and zoom/,
    )
  })
})
