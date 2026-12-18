# Yawn Network

A project from Yawn AI and Yawn Company. Pair two browsers on a trusted local network. Share a note, pass a reviewed Nestheads scene between devices, or light five flowers together in Lantern Trail.

**Experimental. Use test data.** This version has no independent security audit. It does not verify identities, provision accounts, run a virtual machine, expose a directory or sync your private records.

## Pair two screens

1. Open [Start](https://yawn.network/start) on the first device and [Join](https://yawn.network/join) on the second.
2. Enter the first screen's temporary key on the second. Keep both tabs open. Spaces and hyphens are optional.
3. Compare **all four groups** of the new code on both screens. If any character differs, cancel both. Approve on each device only if they agree.
4. Wait for **Two-way link verified**. Try a harmless note, or pick **Play together** and choose **Join the trail** on both devices. Disconnect to clear the session.

The [Dave entrance](https://yawn.network/dave) is an invitation page for meeting Dave in person. Anyone can visit the address. Ask Dave for a fresh key and compare codes with him. The name provides no proof of identity.

## What goes over the network?

The website serves the app. A small service exchanges encrypted introductions with a five-minute lifetime. The typed key stays on the devices. The hosting provider can observe network metadata. The browser link uses WebRTC data channels without a STUN or TURN server. Application records are encrypted separately in each direction. A mutual round trip confirms the connection before the interface reports its test result.

The animated digits illustrate the two paths. They contain no session data. The interface stores the latest 32 notes in memory and one selected file preview. A recipient can retain a copy. Each person decides whether to join the game. Game packets hold position and progress. No health profiles, contacts or chat history are required.

The Company connection has a separate approval step. See [Company and Nestheads](docs/company.md), [protocol](docs/protocol.md), [isolation](docs/isolation.md) and [security limits](SECURITY.md).

## Run locally

Use Node.js 24 and npm. Review the source and lockfile before running it.

```sh
npm ci --ignore-scripts
npm test
npm run build
npm start
```

Open [the loopback page](http://127.0.0.1:3219/) on each computer, or use the Windows launcher after building. Local mode uses a private invitation file and a reply. No cloud setup is needed. The listener binds to loopback. The web pairing routes use the optional server function and require a deployment. Keep both ends on the same build.

## Reproduce the integrated check

With Chrome and Playwright installed separately, run `node scripts/browser-check.cjs https://yawn.network`. Set `CHECK_DAVE=1` to test the Dave entrance. A public scene brief can be supplied through the optional `SAMPLE` file path. The check uses two clean contexts on the same computer. It does not establish that two separate computers can connect across a given network.

## Public link cards

The start, join and Dave addresses explain the role of each device. The card is a static picture. Its address never includes a key, a message, a file or a device identifier.

Regenerate the public HTML pages and their 1200 × 630 JPEGs with `node scripts/render-links.cjs` from the repository root. The authoring tool uses Chrome and Playwright locally. Production serves the checked-in files. Rebuild after changing the source page, descriptions or artwork. Keep the link tests passing and review a narrow crop and a wide preview before release.

## Hosting and scope

The Vercel configuration serves the built site and a same-origin, single-region introduction endpoint. Review request limits, logging, cache availability, abuse controls and costs before wider deployment. A restart or cache eviction can require a new invitation.

Lantern Trail is an original two-player test of shared state. The browser game, the Company product, their assets and account data remain separate. The source here is MIT licensed. The built browser package includes third-party license notices.
