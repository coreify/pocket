# Changelog

All notable changes to this package are documented in this file.

## 0.1.0

### Added

- `setup`, `push`, `pull`, `status` and `list` sync env files between devices, encrypted, through iCloud Drive, Google Drive, Dropbox, OneDrive or any other synced folder.
- Storage through rclone, for S3, SFTP, WebDAV and cloud drives without their desktop app. It makes few requests, waits when they are limited, and works offline for `run` and `export`.
- `watch` keeps a folder in sync both ways.
- `history`, `diff` and `restore` for older versions. `history NAME` and `stale` show when single variables changed.
- `run` starts a command with your variables and no env file on disk. `--mask` hides the values in its output, and `--only` passes just the variables you name.
- `get`, `set`, `unset`, `use` and `export`.
- `deploy` sends variables to Vercel, GitHub Actions and Cloudflare Workers.
- `share` and `accept` give one project to a friend in an encrypted file.
- Several vaults on one device, for example one in a folder you share with a team.
- `rotate` replaces the recovery key and encrypts everything again.
- `check`, `example`, `types`, `scan`, `hook` and `doctor`.
- `init`, `rename`, `forget`, `move`, `vaults`, `disconnect` and `recovery-key`.
