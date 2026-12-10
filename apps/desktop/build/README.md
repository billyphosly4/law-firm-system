# Desktop build resources

Place branded packaging assets here before shipping:

- `icon.icns` — macOS app icon (1024×1024 source)
- `icon.ico` — Windows app icon (256×256 multi-size)
- `icon.png` — fallback / Linux icon (512×512)

electron-builder picks these up automatically. Without them, builds use the
default Electron icon (fine for local testing, not for release).

`entitlements.mac.plist` contains the hardened-runtime entitlements required by
Electron. Code signing and notarization credentials are supplied via CI
environment variables — never commit certificates or passwords.
