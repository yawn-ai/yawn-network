# Yawn Network browser link v1

This is an experimental, single-session protocol for two people on a trusted local network. Its design and implementation have not had an independent security review. Use test data. A successful pairing says nothing about a person's account, role, permissions or permanent identity.

## Pairing a device

1. On the hosted site use **Start** and **Join**. Enter the 26-character temporary key only in the second browser. Offline, exchange the generated invitation file and reply privately instead.
2. Both browsers use their own original tabs. Hosted pairing automatically exchanges an encrypted offer and reply.
3. Both screens show four groups of four hexadecimal characters. Compare **all 16 characters** in person or over a separate trusted channel, such as a call with someone whose voice you recognize. Never accept a code supplied in the invitation or reply. If the codes differ, close both links and start again.
4. Each person must explicitly approve the comparison on their own screen. The application can exchange objects only after these approvals. Close either tab or disconnect to stop. Reconnecting takes a fresh pair of messages and a new check.

The link layer has a ten-minute upper limit. Hosted setup uses a shorter five-minute limit. A clock difference can cause early rejection. The deadline stops applying once both people approve. The four-group comparison value is separate from the private pairing key.

## Encrypted introductions on the hosted site

The inviter generates 128 random bits with browser cryptography and displays them as 26 Crockford Base32 symbols. The symbols are typed locally. The code never appears in the URL. For each direction (offer, answer), the browsers use HKDF-SHA256 with distinct labels to derive an opaque 256-bit lookup ID and a 256-bit AES-GCM key. Each message uses a fresh 96-bit nonce. Additional authenticated data binds version, direction and ID. The body carries the nonce, encrypted JSON and tag. See [the exact encoding](../src/rendezvous.js).

The same-origin POST endpoint accepts only opaque bounded records. It rejects expired records, limits traffic per warm instance and requests a five-minute regional cache lifetime. A lookup can miss. Concurrent writes are best effort, not an atomic single-use guarantee. Clients attempt to remove their own records on a confirmed handoff or cancellation. Neither application messages nor the separate link comparison travel through this endpoint.

## Reachability and privacy

The browser creates a single reliable, ordered WebRTC data channel with label `yawn.network/v1`, negotiated ID 0. Both ends configure an empty ICE server list and a zero-sized candidate pool. There is no configured STUN or TURN server. WebRTC itself still uses ICE connectivity checks, DTLS and SCTP. ICE checks can start before human approval. Only pair with a trusted sender.

Only host candidates with private or link-local IPv4, unique-local or link-local IPv6, or a single-label mDNS name ending in `.local` are exchanged. These are address checks. VPNs, routing and name resolution can reach beyond a physical LAN. The browser and network determine actual reachability. Client isolation, restrictive firewalls, multiple interfaces or blocked mDNS can prevent pairing. Do not disable network protection to make pairing work.

The invitation and reply include connection metadata, temporary ICE credentials, DTLS fingerprints and public cryptographic values. They can expose local addresses and device information. Keep them out of public posts, URLs and logs. Delete temporary files and clipboard copies when done. Closing the link clears the module's references to session keys. The code overwrites secret byte arrays where practical. JavaScript and the browser cannot guarantee memory erasure. The link never saves keys or application messages. Apps using it decide what to retain.

## Wire format

Each pairing message is at most 32,768 UTF-8 bytes including any outer whitespace. After trimming outer whitespace the text must exactly match compact JavaScript `JSON.stringify` output, with the following members in order. Binary fields use canonical padded standard Base64.

| Field | Meaning |
| --- | --- |
| `v` | Integer 1 |
| `type` | `offer` or `answer` |
| `id` | Fresh random 16-byte session ID, repeated in the answer |
| `expires` | Inviter's Unix deadline in milliseconds, repeated exactly in the answer |
| `key` | 1,216-byte X-Wing public key in the offer or 1,120-byte ciphertext in the answer |
| `commitment` | SHA-256 of this peer's independent 32-byte random reveal |
| `sdp` | Complete CRLF-terminated data-only SDP with gathered host candidates |

Both ends validate the deadline, packet shape, lengths and SDP before applying any remote description. Each session uses one application media section, a SHA-256 certificate fingerprint, ICE credentials and a limited set of attributes. Local candidates that fail the address profile are omitted. A received packet with any unsupported candidate is rejected as a whole. There is no trickle exchange, renegotiation, downgrade or resumption.

## Key agreement and verification

The inviter generates a fresh [X-Wing key pair](https://www.npmjs.com/package/@noble/post-quantum) with `ml_kem768_x25519` from `@noble/post-quantum/hybrid.js`. This combines ML-KEM-768 and X25519. The recipient encapsulates to that public key. The inviter decapsulates the ciphertext once. No alternative suite is negotiated.

The namespace is the literal UTF-8 string `yawn.network/link/v1/`. The transcript hash is SHA-256 over UTF-8 `JSON.stringify([namespace, offer, answer])` with both complete, validated packet objects. This binds both SDPs and fingerprints, the deadline and session ID, both commitments and both X-Wing values.

Web Crypto uses the shared secret as input key material to [HKDF-SHA-256](https://www.rfc-editor.org/rfc/rfc5869) and the transcript hash as salt. The info field is the namespace followed by the applicable purpose string. The two purposes `offer-to-answer` and `answer-to-offer` derive separate non-extractable 256-bit AES-GCM keys. Each key has just one permitted operation on a given device.

Each side's first encrypted record contains its reveal. Successful authenticated decryption and a match with the peer's earlier commitment establish key confirmation. The UI displays the 64 bits derived with purpose `compare/` followed by Base64 of the inviter reveal, a slash, and Base64 of the recipient reveal. Render each byte as two uppercase hexadecimal digits and group every four characters. Both reveals were committed before either was sent. This step depends on an honest comparison over a trusted path. The protocol has no long-term signing keys and cannot authenticate a person who skips that comparison.

## Encrypted records

Every data-channel message is a binary AES-256-GCM ciphertext with its 16-byte tag. The associated data is the transcript hash. In each direction a counter starts at zero and advances once per record, including the two control records. The [96-bit nonce](https://www.rfc-editor.org/rfc/rfc5116) consists of eight zero bytes and the unsigned four-byte big-endian counter. The reliable ordered channel lets both ends reconstruct it. A key is limited to 2²⁴ records. Neither direction retries encryption or decryption with a used nonce.

| Plaintext byte 0 | Remaining plaintext | Acceptance rule |
| --- | --- | --- |
| 1 | 32-byte reveal | Exactly once, first |
| 2 | Empty | Exactly once after confirmation, representing local human approval |
| 3 | UTF-8 JSON object, up to 8,192 bytes | Only after local approval was sent and peer approval was received |

The largest wire record is 8,209 bytes. The link rejects text frames, duplicate control records, invalid tags, unexpected order, malformed data, unsupported channels and queue overflow. At most 64 incoming records can await processing. The sender stops if the browser already has 256 KiB or more queued. Replay or reordering fails authentication under the next expected counter. A protocol or transport failure ends the link. The application receives only a fixed, non-sensitive explanation.

`await link.send(object)` confirms that the local browser accepted the encrypted record for transmission. It supplies no delivery receipt. A caller must validate application schemas, define consent for each operation and add acknowledgments or deduplication where required. Treat all received objects as untrusted, even after pairing. Never grant execution rights based on network membership.

## Limits of the evidence

The automated tests exercise real hybrid cryptography and Web Crypto over a simulated ordered transport. Browser tests on one machine check integration. Two different computers on a target LAN still need a separate connectivity test. Compromised browsers, malicious scripts, an untrusted app build, traffic analysis and a dishonest comparison channel are outside the protection provided by this module.
