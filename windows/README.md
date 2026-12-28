# AURA Biomedical for Windows (Microsoft Store)

Packaged, offline MSIX: a small WinForms + WebView2 shell (`AuraHost/`, .NET Framework 4.8,
which ships with Windows 10/11) that serves the Vite build from a virtual HTTPS origin
(`https://app.aura.redplanetapps.example`, local files only). The Store build is
desktop-only, x64.

- `build-windows.ps1` builds the web app with `VITE_TARGET=windows`, vendors the CDN scripts
  (jQuery, 3Dmol.js) so the app opens offline, publishes the host, writes `resources.pri`
  and packs `packages/AURABiomedical_<version>_x64.msix`.
- Needs: Node 20+, .NET SDK 8 (builds the net48 host), Windows SDK 10.0.26100 (makeappx,
  makepri, signtool). WebView2 Runtime (Evergreen) is part of Windows 11 and current Windows 10.
- Identity values (`-IdentityName`, `-Publisher`, `-PublisherDisplayName`) come from
  Partner Center > the app > Product identity (defaults in `build-windows.ps1` are the reserved
  Store identity: `RedPlanetApps.AURABiomedical3DProteins`, publisher `CN=A6370C4E-5BF5-4BA7-8A3B-843F8852CBDC`). Leave the Store upload unsigned.
- Relative `/api/*` calls are sent to `https://www.aurabiomedical.com/api/*` by the shell.
- Google Identity Services does not run inside the Windows app (Google does not support
  sign-in inside embedded web views). The Windows build hides the Google button and keeps
  Continue as Guest and email sign-in. Real Google sign-in on Windows needs a system-browser
  flow with a Desktop OAuth client.
- Large screens: WebView2 applies Windows display scaling; the shell adds extra zoom (up to 2x)
  when the window is wider than 1920 DIPs, so classroom displays get larger text and buttons.
- The package registers the command `aura-biomedical.exe` (app execution alias) so the app can be
  started from a terminal.
- Local test install: the package must be signed with a certificate whose subject equals
  `-Publisher` and that is trusted in Local Machine > Trusted People (needs an administrator).
  Smart App Control may block unsigned test builds of `AuraBiomedical.exe`; Store-signed builds
  are trusted.
- Never commit signing certificates, `.pfx` files or keys.
