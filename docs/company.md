# Carry a file between two verified browsers

Verify the Yawn Network connection on both devices. Select one file, review the preview and send it only to the intended peer. The recipient reviews the transfer and chooses whether to download it. The adapter does no pairing, uploading, storage or automatic import.

## Pair two local Yawn Company sessions

The website works independently. If you also need to pair the installed Company clients, the **Scene & Company** tab accepts a copied local invitation or reply. Select **Connect local Company without a file**, paste the invitation, review and send it. On the receiving network tab choose **Copy for Company** and paste into the local Company panel. Repeat with the reply. Confirm the separate Company codes on both screens. Clipboard syncing can expose the invitations. Use only a private clipboard, and clear it when finished.

Alternatively, use private files as follows.

1. In Company on both computers, check the selected workspace and open **Yawn Network** under **Media**. Keep both pages open on the same trusted network.
2. On the first computer choose **Create invitation** and **Save invitation**. Send that text file through the separate verified Network connection.
3. On the second computer download it. In Company choose **Join a device**, **Open invitation file**, **Create reply** and **Save reply**. Send the reply back.
4. On the first computer open the reply in Company and choose **Connect devices**. Compare the separate Company codes in person or over a trusted channel. Confirm **Codes match** on both only if every character agrees. Disconnect on mismatch.

The temporary Company v1 files carry network addresses and connection secrets. Keep them private and delete both copies after pairing. Start again if ten minutes elapse. An invitation from the standalone Network app cannot replace a Company invitation.

## Review a Nestheads scene

- Share a public journal objective, a browser level brief or a saved Target draft. The adapter takes only the read-only objective at the start of a game draft. It drops checkpoint state, play history and all later sections. A save alone is refused.
- For a single structured correction, use **Review for Company** and **Download context** in the game. The receiving owner can preview the downloaded JSON under **Signals → Bring in a file or folder**. Company recognizes the JSON as one ledger entry. A scene `.yawn` opens as personal context. Check the audience before choosing **Keep as context**.

These files do not resume a game, change a level, grant access or synchronize accounts. Review wording for private details. A format check cannot identify every secret in ordinary prose.

The adapter accepts a strict subset of Company v1 host-only data channels and Nestheads scene formats. It checks both ends and limits the encoded file payload to 8,000 UTF-8 bytes. Company itself accepts larger pairing files. If a browser's description is unsupported, use the original private Company file exchange between the intended devices.

## Review or combine projects

1. Open [Projects](https://yawn.network/company) on a trusted computer. Enter the same project name on both devices. Reviewing your own files works before you pair.
2. Choose a scoped `.yawn` file, a JSON record, Markdown, plain text or a small ZIP. Expand each source to inspect it and uncheck anything you want to leave out. The review reads text in the current tab. It skips scripts and binary assets. Check for personal data yourself. The format checks cannot recognize every secret.
3. Keep the selection. Conflicting versions stay separate, including their links. The same bytes count once. A source fingerprint identifies the file contents. It cannot establish authorship or the truth of a claim.
4. On a trusted local network, start a connection on one device and join on the other. Compare all four verification groups on both devices. Both people must approve the link. Use harmless test data while evaluating this experimental software.
5. Select **Projects**. Confirm you may share the kept files. **Offer files** sends the project name, file count, bytes and SHA-256 digest. The receiver must approve before the text travels. They can decline, discard or keep a selection. A verified receipt confirms a matching copy arrived for review. It says nothing about acceptance.
6. Use **Save .yawn** on each device for a complete copy. To send changes back, offer the merged selection in the opposite direction and repeat both reviews. Save before disconnecting. The tab clears the selection on disconnect.
7. Use **Save for Yawn Company** for a JSON reading copy. In the matching local company, choose the file in **Bring in a file or folder**. Inspect the sources and choose what to keep as context. Account settings, approvals, rights and job status never transfer through this feature.

The combined review accepts up to 48 files, 1 MiB of UTF-8 source text, 256 KiB per file, 320 nodes and 768 links. ZIP archives must be ordinary single-disk store or deflate archives, up to 2 MiB and 72 entries. Use the existing **Scene & Company** activity for pairing invitations. Never use a full company database, company export, private account file or credential as project input.

Run `npm test` and `npm run build`. With Chrome and Playwright available to the authoring environment, start the local site with `npm start` and run `node scripts/project-check.cjs` from a separate terminal. The proof uses two fresh profiles and synthetic changes. A separate hosted check can exercise the public pairing service with `node scripts/project-check.cjs https://yawn.network`.
