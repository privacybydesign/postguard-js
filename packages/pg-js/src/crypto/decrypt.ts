import type { SenderIdentity, SessionCallback } from '../types.js';
import { DecryptionError, IdentityMismatchError } from '../errors.js';
import { fetchVerificationKey } from '../api/pkg.js';
import { getUSK } from '../api/pkg.js';
import { downloadFile, downloadFileWithRetry } from '../api/cryptify.js';
import { resolveRetryOptions, type RetryOptions } from '../util/retry.js';
import { buildKeyRequest } from '../util/policy.js';
import { DEFAULT_EMAIL_ATTRIBUTES, type EmailAttributes } from '../util/attributes.js';
import { retrieveUSKViaYivi } from '../yivi/decrypt-session.js';
import { loadWasm } from '../util/wasm.js';
import { ProgressPipe } from '../util/progress.js';

// --- Inspect (shared by Sealed/Opened) ---

export interface InspectSealedOptions {
  pkgUrl: string;
  cryptifyUrl?: string;
  uuid?: string;
  data?: Uint8Array | ReadableStream<Uint8Array>;
  signal?: AbortSignal;
  /** Headers for PKG requests (fetchVerificationKey). */
  pkgHeaders?: HeadersInit;
  /** Headers for Cryptify requests (the download stream). */
  cryptifyHeaders?: HeadersInit;
  retry?: RetryOptions;
}

export interface InspectSealedResult {
  unsealer: any;
  policies: Map<string, any>;
  /** The sender identity *claimed* by the header, as the unsealer's
   *  `claimed_sender()` returns it. Its signature over the header bytes
   *  verifies, but nothing binds it to the ciphertext before `unseal` has
   *  run, so any party the PKG will issue a signing key to can re-sign another
   *  sender's header with their own key and appear here
   *  (encryption4all/postguard#338). Never present this as a verified sender.
   *  The `sender` that `unsealAndCollect` returns is the verified one; see
   *  `Opened.inspect()` for what that does and does not hold. */
  claimedSender: SenderIdentity | null;
  /** Progress tracker for the underlying download stream. Null when
   *  decrypting from raw data (no network involved). Callers attach
   *  their progress callback via `pipe.setCallback()` before consuming
   *  the stream. */
  pipe: ProgressPipe | null;
}

/** Inspect a sealed file/data without decrypting. Returns unsealer + metadata.
 *
 *  The `claimedSender` in the result is only *claimed*: it is read off the
 *  header, and while its header signature verifies, nothing binds it to the
 *  ciphertext yet (encryption4all/postguard#338). Treat it as unverified.
 *  `unsealAndCollect` returns `sender`, which is what the unsealer verified
 *  while decrypting; see `Opened.inspect()`. */
export async function inspectSealed(options: InspectSealedOptions): Promise<InspectSealedResult> {
  const { pkgUrl, cryptifyUrl, uuid, data, signal, pkgHeaders, cryptifyHeaders } = options;

  // Get the readable stream (either from Cryptify or raw data)
  let readable: ReadableStream<Uint8Array>;
  let vkPromise: Promise<unknown>;
  let pipe: ProgressPipe | null = null;

  if (uuid && cryptifyUrl) {
    // Kick off VK fetch and download stream setup in parallel. The
    // ReadableStream returned by downloadFileWithRetry is lazy — the
    // first HTTP GET happens when the stream is read, not here.
    const retry = resolveRetryOptions(options.retry);
    vkPromise = fetchVerificationKey(pkgUrl, pkgHeaders);
    const { stream: fileStream, pipe: streamPipe } = downloadFileWithRetry(
      cryptifyUrl,
      uuid,
      retry,
      signal,
      cryptifyHeaders
    );
    readable = fileStream;
    pipe = streamPipe;
  } else if (data) {
    readable =
      data instanceof ReadableStream
        ? data
        : new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(data);
              controller.close();
            },
          });
    vkPromise = fetchVerificationKey(pkgUrl, pkgHeaders);
  } else {
    throw new DecryptionError('Either uuid or data must be provided.');
  }

  const vk = await vkPromise;
  const { StreamUnsealer } = await loadWasm();
  const unsealer = await StreamUnsealer.new(readable, vk);

  const policies: Map<string, any> = unsealer.inspect_header();

  // Deliberately not wrapped in a try/catch. The header is parsed by the time
  // `StreamUnsealer.new` resolves, so this throws only when the method is not
  // there: the bundled `@e4a/pg-wasm` is not the one this code was written
  // for (`public_identity()` up to 0.7, `claimed_sender()` from 0.8).
  // Swallowing that reports "no sender" for every container, silently.
  //
  // The unsealer returns the header's public signing policy on its own
  // (`{ ts, con }`), not the `{ public, private }` pair `unseal` returns.
  // Wrap it, so both senders have one shape and `parseSender` finds the
  // attributes. Up to 2.x the bare policy was passed on as it came, and
  // `inspect()` reported a sender without an email or any attribute for
  // every container.
  const claimedPolicy = unsealer.claimed_sender();
  const claimedSender: SenderIdentity | null = claimedPolicy ? { public: claimedPolicy } : null;

  return { unsealer, policies, claimedSender, pipe };
}

// --- Unseal helpers (shared by Sealed/Opened) ---

export function resolveRecipientKey(policies: Map<string, any>, recipient?: string): string {
  if (recipient && policies.has(recipient)) {
    return recipient;
  }
  if (policies.size === 1) {
    return policies.keys().next().value!;
  }
  const availableKeys = [...policies.keys()].filter((k) => k);
  throw new DecryptionError(
    `Multiple recipients found. Please specify one of: ${availableKeys.join(', ')}`
  );
}

export async function resolveUSK(
  pkgUrl: string,
  recipientKey: string,
  policy: { ts: number; con: { t: string; v?: string }[] },
  element?: string,
  session?: SessionCallback,
  pkgHeaders?: HeadersInit,
  enableCache?: boolean,
  emailAttributes?: EmailAttributes
): Promise<unknown> {
  const attrs = emailAttributes ?? DEFAULT_EMAIL_ATTRIBUTES;
  const keyRequest = buildKeyRequest(recipientKey, policy, attrs);

  if (session) {
    const jwt = await session({
      con: keyRequest.con,
      sort: 'Decryption',
      hints: policy.con.map((c) => {
        if (c.t === attrs.email) return { t: c.t, v: recipientKey };
        return c;
      }),
    });
    return getUSK(pkgUrl, jwt, policy.ts, pkgHeaders);
  }

  if (element) {
    return retrieveUSKViaYivi(pkgUrl, element, keyRequest, policy.ts, enableCache, recipientKey);
  }

  throw new DecryptionError('Either element or session callback must be provided for decryption.');
}

/** Unseal and collect output.
 *
 *  `sender` is what `unseal` verified, and nothing else. The identity the
 *  header claims (`InspectSealedResult.claimedSender`) is never substituted
 *  for it: a caller that got `null` here must not be handed the unverified
 *  value under the verified name. */
export async function unsealAndCollect(
  unsealer: any,
  key: string,
  usk: unknown
): Promise<{ chunks: Uint8Array[]; sender: SenderIdentity | null }> {
  const chunks: Uint8Array[] = [];
  const writable = new WritableStream<Uint8Array>({
    write(chunk) {
      chunks.push(chunk);
    },
  });

  let verified: SenderIdentity | undefined;
  try {
    verified = (await unsealer.unseal(key, usk, writable)) as SenderIdentity | undefined;
  } catch (e) {
    // AbortError signals user/caller-driven cancellation — surface it as-is
    // so callers can distinguish it from a real identity mismatch.
    if (e instanceof Error && e.name === 'AbortError') throw e;
    // Other failures (real identity mismatch, network drop during streaming,
    // WASM panic) all surface here without a stable shape we can discriminate
    // on. Preserve the original via `cause` so callers can inspect it.
    throw new IdentityMismatchError({ cause: e });
  }

  return { chunks, sender: verified ?? null };
}
