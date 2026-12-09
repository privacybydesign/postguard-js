import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { PostGuard } from '../src/index.js';

// Opens a real container through the real `@e4a/pg-wasm`. Every other test of
// the read path fakes the unsealer, so none of them notices when the wasm
// module and this SDK disagree about what the unsealer looks like. Two such
// disagreements are pinned here:
//
// - The accessor for the sender the header claims was `public_identity()` up
//   to `@e4a/pg-wasm` 0.7 and is `claimed_sender()` from 0.8. Calling the one
//   the bundled module does not have used to be swallowed, and `inspect()`
//   reported no sender.
// - That accessor returns the public signing policy on its own, while
//   `unseal` returns `{ public, private }`. Up to 2.x the bare policy was
//   parsed as if it were the pair, so `inspect()` reported a sender with no
//   email and no attributes for every container.
//
// The container is in format 3 (postguard#340), which no `@e4a/pg-wasm`
// before 0.7.1 reads in streaming mode. The vectors are postguard's golden
// ones; `fixtures/format-3/README.md` says where they come from.

const PKG_URL = 'https://pkg.test';
const EMAIL = 'pbdf.sidn-pbdf.email.email';

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/format-3/${name}`, import.meta.url));

/** A PKG that serves the two keys the vectors were sealed against. */
function stubPkg() {
  const requests: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = input instanceof Request ? input.url : String(input);
      requests.push(url);
      if (url === `${PKG_URL}/v2/sign/parameters`) return new Response(fixture('vk.json'));
      if (url.startsWith(`${PKG_URL}/v2/irma/key/`)) return new Response(fixture('usk-alice.json'));
      throw new Error(`the test PKG has no answer for ${url}`);
    })
  );
  return requests;
}

function openVector() {
  const pg = new PostGuard({ pkgUrl: PKG_URL });
  return pg.open({ data: new Uint8Array(fixture('stream-privsig.bin')) });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('reading a format-3 container with the bundled @e4a/pg-wasm', () => {
  it('inspect() reports the sender the header claims, with its email', async () => {
    stubPkg();

    const info = await openVector().inspect();

    expect(info.recipients).toEqual(['alice', 'bob']);
    expect(info.claimedSender).not.toBeNull();
    expect(info.claimedSender!.email).toBe('sender@sample.test');
    expect(info.claimedSender!.attributes).toEqual([{ type: EMAIL, value: 'sender@sample.test' }]);
    // The header carries the public policy only. The private one is inside
    // the ciphertext, so nothing of it can be here before decryption.
    expect(info.claimedSender!.raw.public.con).toEqual([{ t: EMAIL, v: 'sender@sample.test' }]);
    expect(info.claimedSender!.raw.private).toBeUndefined();
  });

  it('inspect() has no `sender`: that name is for what decrypt() verified', async () => {
    stubPkg();

    const info = await openVector().inspect();

    expect(Object.keys(info).sort()).toEqual(['claimedSender', 'policies', 'recipients']);
  });

  it('decrypt() returns the plaintext and the sender the unsealer verified', async () => {
    const requests = stubPkg();
    const opened = openVector();

    const result = await opened.decrypt({ recipient: 'alice', session: async () => 'a.jwt' });

    if (!('plaintext' in result)) throw new Error('expected a data result');
    expect(Buffer.from(result.plaintext).equals(fixture('stream-privsig.plain'))).toBe(true);
    expect(result.sender?.email).toBe('sender@sample.test');
    expect(result.sender?.attributes).toEqual([
      { type: EMAIL, value: 'sender@sample.test' },
      { type: 'pbdf.gemeente.personalData.fullname', value: 'Sample Sender' },
      { type: 'pbdf.sidn-pbdf.mobilenumber.mobilenumber', value: '+31612345678' },
    ]);
    // The key was asked for at the timestamp in Alice's policy.
    expect(requests).toContain(`${PKG_URL}/v2/irma/key/1704067200`);
  });
});
