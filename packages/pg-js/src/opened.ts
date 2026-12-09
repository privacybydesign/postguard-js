import type {
  PostGuardConfig,
  OpenInput,
  DecryptInput,
  DecryptFileResult,
  DecryptDataResult,
  SenderIdentity,
  InspectResult,
} from './types.js';
import { DecryptionError } from './errors.js';
import {
  inspectSealed,
  resolveRecipientKey,
  resolveUSK,
  unsealAndCollect,
} from './crypto/decrypt.js';
import { extractAllZipEntries } from './util/zip.js';
import { resolveEmailAttributes } from './util/attributes.js';
import { triggerBrowserDownloads } from './util/download.js';
import { parseSender } from './util/identity.js';
import { ProgressPipe } from './util/progress.js';
import { pkgHeaders, cryptifyHeaders } from './util/headers.js';

/** Lazy decryption builder. Supports inspect-before-decrypt pattern. */
export class Opened {
  private unsealer: any = null;
  private cachedPolicies: Map<string, any> | null = null;
  private cachedClaimedSender: SenderIdentity | null = null;
  private progressPipe: ProgressPipe | null = null;
  private readonly pkgHeaders: HeadersInit | undefined;
  private readonly cryptifyHeaders: HeadersInit | undefined;

  /** @internal */
  constructor(
    private readonly config: PostGuardConfig,
    private readonly options: OpenInput
  ) {
    this.pkgHeaders = pkgHeaders(config);
    this.cryptifyHeaders = cryptifyHeaders(config);
  }

  /** Inspect the sealed header without decrypting.
   *  Returns recipient list, claimed sender identity, and raw policies.
   *  The unsealer is cached so a subsequent decrypt() reuses it.
   *
   *  The returned `claimedSender` is the identity the header *claims*. Its
   *  signature over the header bytes verifies, but nothing binds it to the
   *  ciphertext yet, so any party the PKG will issue a signing key to can
   *  re-sign another sender's header with their own key and be reported here
   *  (encryption4all/postguard#338). Do not show it as a verified sender.
   *
   *  decrypt() returns `sender`, which is what the unsealer verified while
   *  decrypting, and never this value. The bundled `@e4a/pg-wasm` compares
   *  the header's sender against the copy the sealer wrote inside the
   *  ciphertext and refuses the container when they differ. That catches a
   *  header re-signed on the wire. It has two limits: a recipient holds the
   *  content key and can rewrite the inner copy to match, and a container
   *  whose sealer wrote no inner copy has nothing to compare against. */
  async inspect(): Promise<InspectResult> {
    if (this.cachedPolicies) {
      return {
        recipients: [...this.cachedPolicies.keys()],
        claimedSender: parseSender(this.cachedClaimedSender),
        policies: this.cachedPolicies,
      };
    }

    const isUuid = 'uuid' in this.options;

    const { unsealer, policies, claimedSender, pipe } = await inspectSealed({
      pkgUrl: this.config.pkgUrl,
      cryptifyUrl: isUuid ? this.config.cryptifyUrl : undefined,
      uuid: isUuid ? this.options.uuid : undefined,
      data: !isUuid ? this.options.data : undefined,
      signal: isUuid ? this.options.signal : undefined,
      pkgHeaders: this.pkgHeaders,
      cryptifyHeaders: this.cryptifyHeaders,
      retry: this.config.retry,
    });

    this.unsealer = unsealer;
    this.cachedPolicies = policies;
    this.cachedClaimedSender = claimedSender;
    this.progressPipe = pipe;

    return {
      recipients: [...policies.keys()],
      claimedSender: parseSender(claimedSender),
      policies,
    };
  }

  /** Decrypt the sealed data. Calls inspect() first if not already done.
   *  Provide `element` for Yivi QR code, or `session` for custom callback. */
  async decrypt(opts: DecryptInput): Promise<DecryptFileResult | DecryptDataResult> {
    // Ensure we've inspected first
    if (!this.unsealer) {
      await this.inspect();
    }

    const policies = this.cachedPolicies!;
    const key = resolveRecipientKey(policies, opts.recipient);
    const policy = policies.get(key);

    const usk = await resolveUSK(
      this.config.pkgUrl,
      key,
      policy,
      opts.element,
      opts.session,
      this.pkgHeaders,
      opts.enableCache,
      resolveEmailAttributes(this.config.emailAttributes)
    );

    // Attach progress callback just before we drain the stream: bytes
    // flow during unsealAndCollect, which is the next call. Set here
    // (not at construction time) so callers can supply onDownloadProgress
    // via DecryptInput rather than the PostGuard config.
    if (opts.onDownloadProgress) {
      this.progressPipe?.setCallback(opts.onDownloadProgress);
    }

    const { chunks, sender } = await unsealAndCollect(this.unsealer, key, usk);

    const isUuid = 'uuid' in this.options;

    if (isUuid) {
      const zipBlob = new Blob(chunks as BlobPart[], { type: 'application/zip' });
      const extractedFiles = await extractAllZipEntries(zipBlob);

      // Symmetry with Sealed.upload's data: mode: it wraps raw bytes as a
      // single-entry zip with `data.bin`. Unwrap here so the round-trip
      // matches pg.encrypt({ data }) → pg.open({ uuid }).decrypt().
      if (extractedFiles.length === 1 && extractedFiles[0].name === 'data.bin') {
        const plaintext = new Uint8Array(await extractedFiles[0].blob.arrayBuffer());
        return {
          plaintext,
          sender: parseSender(sender),
        } as DecryptDataResult;
      }

      return {
        files: extractedFiles,
        blob: zipBlob,
        sender: parseSender(sender),
        download: () => triggerBrowserDownloads(extractedFiles),
      };
    }

    // Data-based: return plaintext bytes
    const totalLength = chunks.reduce((sum, c) => sum + c.length, 0);
    const plaintext = new Uint8Array(totalLength);
    let offset = 0;
    for (const chunk of chunks) {
      plaintext.set(chunk, offset);
      offset += chunk.length;
    }

    return {
      plaintext,
      sender: parseSender(sender),
    } as DecryptDataResult;
  }
}
