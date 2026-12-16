# Separate environments

The public website runs in the current browser. It cannot create or attest a virtual machine. It cannot see whether your device is isolated. A fresh browser profile is useful for testing and has a different trust boundary from an isolated guest operating system.

For a supported Windows installation with Windows Sandbox already enabled, inspect [the optional profile](../sandbox/Yawn-Network.wsb). It creates a disposable guest with no mapped folders. The profile disables audio and video input, clipboard and printer redirection, and virtual GPU sharing. Protected Client is requested. The file contains no command that runs on launch. In the guest, open the website in the guest browser yourself. Close Sandbox when finished.

Networking remains enabled for pairing. The Windows virtual switch may prevent host discovery or a direct channel. A guest with networking can reach other systems. Only use a trusted network with its own access controls. If the link fails, keep isolation intact. Avoid importing any personal credentials. No virtual machine has been tested or certified with this release.

Windows Home does not support Windows Sandbox. See Microsoft's [edition requirements](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-overview) and [configuration options](https://learn.microsoft.com/en-us/windows/security/application-security/application-isolation/windows-sandbox/windows-sandbox-configure-using-wsb-file).
