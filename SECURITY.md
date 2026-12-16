# Security and disclosure

**Experimental.** The app and its protocol have not undergone an independent cryptographic review. Never use this version for secrets, privileged actions, safety-critical decisions, private health records or children's data. It has no compliance certification or guarantee of protection against future quantum attacks.

## Trust boundaries

- Both browsers, operating systems, downloaded code and the channel used to compare the codes must be trustworthy. The site can deliver new code. Review a pinned release and use offline mode when the live host is outside your trust boundary.
- The key on the first screen protects the introduction. Do not share it by chat, public link, screenshots, browser sync or logs. A code entered on another site can be stolen. A short comparison is meaningful only when you independently verify the entire value.
- The setup service sees IP addresses, packet timing, size and opaque identifiers. It can deny service or delay pairing. Cache entries expire and can be evicted early. Deletion is best effort. No guarantee is made about provider access logs. Per-instance limits are only a basic load guard.
- A connected peer may be malicious. It can record what you share. The app never evaluates a note or level as code. Review text before sharing. A file format check cannot recognize every personal detail.
- WebRTC may expose local addresses to the other device. This version excludes relay and public address candidates. mDNS, private routes and virtual networks remain subject to browser and network policy. Use a trusted LAN. Never bypass firewall protections.
- A peer name, a virtual machine and a successful ping provide no permanent identity or account authority. Connection expiry does not revoke a copy already saved by another device.
- Keys and received records exist in process memory. JavaScript cannot guarantee complete erasure. Clipboard and download history can outlive a session. Clear any private copy when done.
- Review the [protocol](docs/protocol.md) before adapting it. NIST standardized [ML-KEM](https://csrc.nist.gov/pubs/fips/203/final). [X-Wing](https://datatracker.ietf.org/doc/draft-connolly-cfrg-xwing-kem/) is a hybrid construction. That distinction matters. Neither reference validates this app.

## Report a concern

Use GitHub private vulnerability reporting if available for this project. Otherwise request a private contact from the maintainer without disclosing sensitive details. Include only the affected build and sanitized steps using synthetic inputs. Keep pairing keys, codes, account data and working private exports out of issues.
