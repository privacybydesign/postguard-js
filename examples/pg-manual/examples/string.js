import { KeySorts, fetchKey, PKG_URL } from './utils';

// This example uses demo credentials.
// Anyone can retrieve an instance with custom data at the following URL:
// https://privacybydesign.foundation/attribute-index/en/irma-demo.gemeente.personalData.html

const modPromise = import('@e4a/pg-wasm');
let ct;

async function encrypt() {
  clearStatus();
  try {
    const input = document.getElementById('plain').value;
    console.log('input: ', input);

    const { seal } = await modPromise;
    console.log('loaded WASM module: ', seal);

    const mpk = await fetch(`${PKG_URL}/v2/parameters`)
      .then((r) => r.json())
      .then((j) => j.publicKey);

    console.log('retrieved public key: ', mpk);

    const policy = {
      Bob: {
        ts: Math.round(Date.now() / 1000),
        con: [{ t: 'irma-demo.sidn-pbdf.email.email', v: 'bob@example.com' }],
      },
    };

    // This policy is visible to everyone.
    const pubSignId = [{ t: 'irma-demo.gemeente.personalData.fullname', v: 'Alice' }];

    // This policy is only visible to recipients.
    const privSignId = [{ t: 'irma-demo.gemeente.personalData.bsn', v: '1234' }];

    // We retrieve keys for these policies.
    let { pubSignKey, privSignKey } = await fetchKey(
      KeySorts.Signing,
      { con: [...pubSignId, ...privSignId] },
      undefined,
      { pubSignId, privSignId }
    );
    console.log('got public signing key for Alice: ', pubSignKey);
    console.log('got private signing key for Alice: ', privSignKey);

    const sealOptions = {
      policy,
      pubSignKey,
      privSignKey,
    };

    const encoded = new TextEncoder().encode(input);
    const t0 = performance.now();

    ct = await seal(mpk, sealOptions, encoded);
    const tEncrypt = performance.now() - t0;

    console.log(`tEncrypt ${tEncrypt} ms`);
    console.log('ct: ', ct);

    const outputEl = document.getElementById('ciphertext');
    outputEl.value = ct;
  } catch (e) {
    showError('error during encryption: ', e);
  }
}

async function decrypt() {
  clearStatus();
  try {
    const { Unsealer } = await modPromise;

    const vk = await fetch(`${PKG_URL}/v2/sign/parameters`)
      .then((r) => r.json())
      .then((j) => j.publicKey);

    console.log('retrieved verification key: ', vk);

    const unsealer = await Unsealer.new(ct, vk);
    const header = unsealer.inspect_header();
    console.log('header contains the following recipients: ', header);
    const claimedSender = unsealer.claimed_sender();
    console.log('the header claims to be signed by: ', claimedSender);

    const keyRequest = {
      con: [{ t: 'irma-demo.sidn-pbdf.email.email', v: 'bob@example.com' }],
    };

    const timestamp = header.get('Bob').ts;
    const usk = await fetchKey(KeySorts.Encryption, keyRequest, timestamp);

    console.log('retrieved usk: ', usk);

    const t0 = performance.now();
    const [plain, policy] = await unsealer.unseal('Bob', usk);

    const tDecrypt = performance.now() - t0;

    console.log(`tDecrypt ${tDecrypt} ms`);

    const original = new TextDecoder().decode(plain);
    document.getElementById('original').textContent = original;
    document.getElementById('sender').textContent = JSON.stringify(policy);
  } catch (e) {
    showError('error during decryption: ', e);
  }
}

function clearStatus() {
  const el = document.getElementById('status');
  if (el) el.textContent = '';
}

function showError(label, e) {
  console.log(label, e);
  const el = document.getElementById('status');
  if (el) el.textContent = `${label}${e && e.message ? e.message : e}`;
}

window.onload = async () => {
  const encBtn = document.getElementById('encrypt-btn');
  encBtn.addEventListener('click', encrypt);

  const decBtn = document.getElementById('decrypt-btn');
  decBtn.addEventListener('click', decrypt);
};
