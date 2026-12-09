import type { FriendlySender } from './util/identity.js';
import type { RetryOptions } from './util/retry.js';

// --- Config ---

/** Configuration for the PostGuard client */
export interface PostGuardConfig {
  pkgUrl: string;
  cryptifyUrl?: string;
  headers?: HeadersInit;
  /**
   * Name Cryptify's per-channel upload metrics attribute this client's uploads
   * to (e.g. `"outlook"`, `"thunderbird"`, `"website"`). Sent as
   * `X-Cryptify-Source` on Cryptify requests only; never sent to the PKG.
   */
  cryptifyChannel?: string;
  /** Size (in bytes) of each chunk sent during upload. Defaults to 5 000 000 (5 MB). */
  uploadChunkSize?: number;
  /**
   * Retry behaviour for Cryptify chunk uploads and downloads. Failed chunk
   * PUTs and download GETs are retried with exponential backoff + full
   * jitter. 4xx responses (including the structured `upload_session_not_found`
   * 404) and caller-driven aborts are not retried.
   */
  retry?: RetryOptions;
  /**
   * Attribute types carrying the email identity (default: the production
   * pbdf types). Test environments override these with test-scheme types
   * (e.g. `irma-demo.sidn-pbdf.email.email`); overrides must match the PKG's
   * `PKG_EMAIL_ATTRIBUTE` and cryptify's `email_attribute` settings.
   */
  emailAttributes?: { email?: string; domain?: string };
}

// --- Recipients ---

import { RecipientBuilder } from './recipients/builder.js';

export type Recipient = RecipientBuilder;

// --- Signing ---

/** Signing via API key (PostGuard for Business) */
export interface ApiKeySign {
  type: 'apiKey';
  apiKey: string;
}

/** A single attribute in a disclosure request. */
export type AttrReq = { t: string; v?: string; optional?: boolean };

/** A disjunction-of-conjunctions: each inner array is one alternative
 *  conjunction the user can satisfy. An empty inner array marks the
 *  whole discon as optional, per Yivi convention. */
export type AttrDiscon = AttrReq[][];

/** One entry in the top-level Yivi disclosure request:
 *  either a single attribute or a disjunction-of-conjunctions.
 *  Narrow with `Array.isArray(item)`: true → `AttrDiscon`, false → `AttrReq`. */
export type AttrConItem = AttrReq | AttrDiscon;

/** Signing via Yivi session (peer-to-peer) */
export interface YiviSign {
  type: 'yivi';
  element: string;
  senderEmail?: string;
  /** Additional attributes to request in the Yivi session (e.g. name).
   *  Email is always included automatically.
   *
   *  Each entry is either a single attribute (legacy flat shape — mark
   *  `optional: true` to let the user skip it) or a Yivi
   *  disjunction-of-conjunctions: a `AttrReq[][]` where each inner array
   *  is one alternative conjunction. Inside a discon, use an empty inner
   *  array to mark the whole discon optional. */
  attributes?: AttrConItem[];
  includeSender?: boolean;
}

/** Signing via a custom session callback (email addons, etc.) */
export interface SessionSign {
  type: 'session';
  callback: SessionCallback;
  senderEmail: string;
}

export type SignMethod = ApiKeySign | YiviSign | SessionSign;

/** Callback for custom Yivi session handling */
export type SessionCallback = (request: SessionRequest) => Promise<string>;

/** Request passed to the session callback */
export interface SessionRequest {
  con: { t: string; v?: string }[];
  sort: 'Signing' | 'Decryption';
  hints?: { t: string; v?: string }[];
  senderId?: string;
}

// --- New API: Encrypt input ---

/** Input for pg.encrypt() — provide either files (zipped) or data (raw) */
export interface EncryptInput {
  /** Files to encrypt (will be zipped). Mutually exclusive with `data`. */
  files?: File[] | FileList;
  /** Raw data to encrypt (no zipping). Mutually exclusive with `files`. */
  data?: Uint8Array | ReadableStream<Uint8Array>;
  /** Recipients who can decrypt */
  recipients: Recipient[];
  /** Signing method */
  sign: SignMethod;
  /** Pre-resolved signing keys — e.g. from `pg.prepareSign()`, which runs the
   *  Yivi disclosure ahead of time so a mobile user can open the app on a
   *  single genuine tap. When provided, encrypt() uses these directly and does
   *  NOT start a new Yivi session (the `sign.element` widget is never touched).
   *  `sign` is still required: it supplies envelope metadata and, when
   *  `includeSender` is set, the friendly-sender line (from `senderEmail`). */
  signingKeys?: SigningKeys;
  /** Progress callback (0-100) for upload operations */
  onProgress?: (percentage: number) => void;
  /** Abort signal for cancellation */
  signal?: AbortSignal;
}

/** Options for pg.prepareSign() — start a Yivi signing session ahead of the
 *  actual encrypt() call. Mirrors the Yivi fields of a `sign` method; the
 *  disclosure it performs is identity-bound (sender email + optional
 *  attributes) and independent of the files/recipients, so the resolved keys
 *  can be reused for whatever is ultimately encrypted. */
export interface PrepareSignOptions {
  /** DOM selector for the Yivi widget host. On mobile you can keep this
   *  offscreen/hidden and drive the app open from `mobileUrl` instead. */
  element: string;
  senderEmail?: string;
  attributes?: AttrConItem[];
  includeSender?: boolean;
  /** Abort the in-flight session from outside (in addition to `cancel()`). */
  signal?: AbortSignal;
}

/** Handle returned by pg.prepareSign(). */
export interface PreparedSign {
  /** Resolves with the Yivi app deep-link URL once the session pointer is
   *  known — put it on an `<a href>` so a single user tap opens the app on
   *  iOS (a Universal Link only hands off to the app inside a genuine
   *  gesture). Only settles on mobile, where Yivi shows the app button; on
   *  desktop (QR flow) it stays pending, so race it with a timeout there.
   *  Rejects if the session fails before the button is shown. */
  mobileUrl: Promise<string>;
  /** Resolves with signing keys when the user completes disclosure. Pass into
   *  encrypt() via `signingKeys`. Rejects with YiviSessionError on
   *  cancel/timeout/close. */
  keys: Promise<SigningKeys>;
  /** Abort the in-flight session and clean up the widget host. */
  cancel(): void;
}

/** Options for sealed.upload() */
export interface UploadOptions {
  /** Cryptify notification settings. Both recipient and sender mails
   *  are opt-in: omit `notify` (or omit the `recipients` / `sender`
   *  fields) and the upload is silent. Use this when the encrypted
   *  payload is being delivered through another channel (e.g. an email
   *  client) — pass an explicit toggle when Cryptify itself should
   *  email anyone. */
  notify?: {
    /** Send a notification email to each recipient with a download
     *  link. Default false. */
    recipients?: boolean;
    /** Send a confirmation email back to the sender. Default false.
     *  Independent of `recipients`. */
    sender?: boolean;
    /** Optional unencrypted message body included in any notification
     *  email(s) sent — both the per-recipient mail and the sender
     *  confirmation, when those are enabled. */
    message?: string;
    /** Notification email template language. Default 'EN'. */
    language?: 'EN' | 'NL';
  };
  /** Called once, after `upload_init` succeeds, before any chunk PUT.
   *  Persist `{uuid, recoveryToken}` here to enable cross-restart resume
   *  via `resumeUpload`. The callback fires from inside the upload
   *  stream's `start` handler — keep it short and synchronous; a throw
   *  will error the upload stream. */
  onUploadInit?: (info: { uuid: string; recoveryToken: string }) => void;
}

// --- New API: Open/decrypt input ---

/** Input for pg.open() — provide either a UUID or raw encrypted data */
export type OpenInput =
  { uuid: string; signal?: AbortSignal } | { data: Uint8Array | ReadableStream<Uint8Array> };

/** Options for opened.decrypt() */
export interface DecryptInput {
  /** DOM selector for Yivi QR code (web browser) */
  element?: string;
  /** Custom session callback (email addons) */
  session?: SessionCallback;
  /** Hint: which recipient to decrypt for (required if multiple recipients) */
  recipient?: string;
  /** Enable JWT caching to avoid re-scanning QR for repeated decryptions */
  enableCache?: boolean;
  /** Progress callback for the download+decrypt streaming pipeline.
   *  Receives `0–100` when the server advertised `Content-Length`, or
   *  `undefined` when it didn't (consumer should render an
   *  indeterminate progress indicator). Fires on every chunk so callers
   *  can detect that bytes have started flowing regardless of mode. */
  onDownloadProgress?: (percentage: number | undefined) => void;
}

// --- Results ---

/** Result of opened.inspect() */
export interface InspectResult {
  /** Email addresses of all recipients who can decrypt */
  recipients: string[];
  /** Sender identity *claimed* by the header, before anything is decrypted.
   *  Its header signature verifies, but nothing binds it to the ciphertext
   *  yet (encryption4all/postguard#338), so it must not be shown as a
   *  verified sender. decrypt() returns `sender`, the identity the unsealer
   *  verified; `Opened.inspect()` documents what that holds. Named `sender`
   *  up to 2.x. */
  claimedSender: FriendlySender | null;
  /** Raw policy map for power users */
  policies: Map<string, any>;
}

/** Result of decrypting files (from UUID). Files are auto-extracted
 *  from the inner ZIP; `download()` triggers one browser download per
 *  entry. `blob` is the raw ZIP archive — kept as an escape hatch for
 *  callers that want to re-upload, hand-process, or offer a single
 *  "Download as ZIP" button instead of the per-file fan-out (some
 *  browsers prompt for multi-file downloads). */
export interface DecryptFileResult {
  files: Array<{ name: string; blob: Blob }>;
  blob: Blob;
  /** The sender the unsealer verified while decrypting. Never the identity
   *  the header only claims (`InspectResult.claimedSender`). */
  sender: FriendlySender | null;
  download: () => void;
}

/** Result of decrypting raw data */
export interface DecryptDataResult {
  plaintext: Uint8Array;
  /** The sender the unsealer verified while decrypting. Never the identity
   *  the header only claims (`InspectResult.claimedSender`). */
  sender: FriendlySender | null;
}

/** Unified decrypt result */
export type DecryptResult = DecryptFileResult | DecryptDataResult;

/** Upload result */
export interface UploadResult {
  uuid: string;
}

// --- Internal types (used by SDK internals, not exported from index.ts) ---

/** Sender identity extracted from sealed file (raw format from pg-wasm) */
export interface SenderIdentity {
  public: { con: { t: string; v?: string }[] };
  private?: { con: { t: string; v?: string }[] };
}

/** Encryption policy entry */
export interface PolicyEntry {
  ts: number;
  con: { t: string; v?: string }[];
}

/** Internal signing keys resolved from either API key or Yivi */
export interface SigningKeys {
  pubSignKey: unknown;
  privSignKey?: unknown;
  /** Email address of the sender, extracted from the Yivi session JWT */
  senderEmail?: string;
}

/** PKG session start result */
export interface SessionStartResult {
  sessionPtr: {
    u: string;
    irmaqr: string;
  };
  token: string;
}

/** Attribute constraint list */
export type AttributeCon = { t: string; v?: string }[];

// --- Email helper types ---

/** Options for building an inner MIME message */
export interface BuildMimeOptions {
  from: string;
  to: string[];
  cc?: string[];
  subject: string;
  htmlBody?: string;
  plainTextBody?: string;
  date?: Date;
  inReplyTo?: string;
  references?: string;
  attachments?: Array<{
    name: string;
    type: string;
    data: ArrayBuffer;
  }>;
}

/** Options for creating an encrypted email envelope */
export interface CreateEnvelopeOptions {
  /** Sealed encryption builder — will be encrypted via toBytes() internally */
  sealed: import('./sealed.js').Sealed;
  /** Sender email address */
  from: string;
  /** PostGuard website URL for decrypt links */
  websiteUrl?: string;
  /** Optional unencrypted message to show in the envelope */
  unencryptedMessage?: string;
  /** Verified sender attributes to display (e.g. name, phone number) */
  senderAttributes?: string[];
  /** Set false to keep the encrypted bytes purely as a local attachment and
   *  skip the Cryptify upload + body link. Default true. Only applies to
   *  Tier 2; Tier 3 (over `PG_MAX_ATTACHMENT_SIZE`) always uploads because
   *  there is no attachment fallback. */
  uploadToCryptify?: boolean;
  /** Notification settings for the underlying Cryptify upload. Same
   *  shape as `Sealed.upload`'s `notify`. Silent by default — set
   *  `notify.recipients = true` to opt into per-recipient mails, etc.
   *  Has no effect on Tier 1 (no upload happens) or when
   *  `uploadToCryptify: false` already skipped the upload. */
  notify?: UploadOptions['notify'];
  /** Forwarded to the underlying `Sealed.upload` call. Called once after
   *  `upload_init` succeeds and before any chunk PUT, with the Cryptify
   *  `uuid` and `recoveryToken`. Persist this pair to enable cross-restart
   *  resume via `resumeUpload`. No-op when no upload happens (tier 1, or
   *  `uploadToCryptify: false`). */
  onUploadInit?: UploadOptions['onUploadInit'];
}

/** Which tier the envelope falls into based on encrypted payload size.
 *  - tier1: very small. Whole ciphertext fits in a URL fragment, no upload.
 *  - tier2: small/medium. Local attachment plus optional Cryptify upload.
 *  - tier3: large. Cryptify upload only; no local attachment. */
export type EnvelopeTier = 'tier1' | 'tier2' | 'tier3';

/** Result of creating an encrypted email envelope */
export interface EnvelopeResult {
  subject: string;
  htmlBody: string;
  plainTextBody: string;
  /** Encrypted attachment to include locally on the message. Null in tier3
   *  (the payload is too large to attach; recipients use the Cryptify link
   *  in the body instead). Always non-null in tier1 and tier2. */
  attachment: File | null;
  /** Which size tier was selected. */
  tier: EnvelopeTier;
  /** Cryptify UUID if the payload was uploaded; null otherwise. */
  uploadUuid: string | null;
}

/** Options for extracting ciphertext from a received email */
export interface ExtractCiphertextOptions {
  htmlBody?: string;
  attachments?: Array<{ name: string; data: ArrayBuffer }>;
}
