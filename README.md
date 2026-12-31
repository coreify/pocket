<div align="center">

<img src="https://raw.githubusercontent.com/coreify/pocket/main/.github/images/icon.png" alt="" width="96" height="96">

# Pocket

Your `.env` files on every device you use.<br>
Encrypted on your computer, then synced through the cloud drive you already have. No account and no server.

[![npm](https://img.shields.io/npm/v/@coreify/pocket?color=9a6b00&labelColor=1b1503)](https://www.npmjs.com/package/@coreify/pocket)
[![CI](https://img.shields.io/github/actions/workflow/status/coreify/pocket/ci.yml?branch=main&label=tests&labelColor=1b1503)](https://github.com/coreify/pocket/actions/workflows/ci.yml)
[![License](https://img.shields.io/npm/l/@coreify/pocket?color=9a6b00&labelColor=1b1503)](https://github.com/coreify/pocket/blob/main/LICENSE)

[Website](https://pocket.js.org) · [Quick start](#quick-start) · [Commands](#commands) · [Security](#security) · [Changelog](https://github.com/coreify/pocket/blob/main/CHANGELOG.md)

</div>

## Quick start

On your first device:

```bash
npm install -g @coreify/pocket
pocket setup

cd my-project
pocket push
```

Setup finds iCloud Drive, Google Drive, Dropbox and OneDrive, or takes any other synced folder. It shows a recovery key once. Save it in your password manager.

On another device, choose the same place and enter your recovery key:

```bash
npm install -g @coreify/pocket
pocket setup

cd my-project
pocket pull
```

A synced folder needs your cloud drive's desktop app. That is the simplest choice, and it is never rate limited. Without the app, see [Storage without a desktop app](#storage-without-a-desktop-app).

## Give a project to a friend

Your friend does not need an account, a vault or your recovery key.

```bash
pocket share
```

This makes one encrypted file and a passphrase. Send them in two different ways, for example the file by email and the passphrase by phone. Your friend runs this in their copy of the project:

```bash
npx @coreify/pocket accept my-project.pocket-share
```

To skip the passphrase, ask for the result of `pocket id` and pass it to `pocket share`. For a team that shares projects all the time, put a second vault in a shared folder with `pocket setup --vault work`.

## Commands

### Sync

| Command         | What it does                                      |
| --------------- | ------------------------------------------------- |
| `pocket setup`  | Connects this device to your storage              |
| `pocket push`   | Saves this project's env files                    |
| `pocket pull`   | Brings them here                                  |
| `pocket watch`  | Keeps the folder in sync both ways while you work |
| `pocket status` | Shows what differs, by name and never by value    |
| `pocket list`   | Lists every saved project                         |

### History

| Command                    | What it does                                                                    |
| -------------------------- | ------------------------------------------------------------------------------- |
| `pocket history`           | Lists the saved versions. Add a name, such as `API_KEY`, to see when it changed |
| `pocket diff <from> [to]`  | Compares two versions by name                                                   |
| `pocket restore <version>` | Brings back an older version                                                    |
| `pocket stale`             | Lists variables that have not changed for 90 days, so you know what to replace  |

### Use

| Command                     | What it does                                                                                                         |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `pocket run -- npm run dev` | Runs a command with your saved variables and no `.env` file on disk                                                  |
| `pocket get <NAME>`         | Prints one variable                                                                                                  |
| `pocket set <NAME>`         | Sets one, typed privately so it stays out of your shell history. `--saved` changes your vault without a file on disk |
| `pocket unset <NAME>`       | Removes one                                                                                                          |
| `pocket use staging`        | Copies `.env.staging` to `.env`                                                                                      |
| `pocket export`             | Prints dotenv, JSON, shell, Docker or Kubernetes YAML                                                                |
| `pocket deploy vercel`      | Sends your variables to Vercel, GitHub Actions or Cloudflare Workers                                                 |

### Share

| Command                | What it does                            |
| ---------------------- | --------------------------------------- |
| `pocket share`         | Makes an encrypted file of this project |
| `pocket accept <file>` | Opens one                               |
| `pocket id`            | Shows your sharing id                   |

### Check

| Command          | What it does                                           |
| ---------------- | ------------------------------------------------------ |
| `pocket check`   | Finds variables that `.env.example` lists and you lack |
| `pocket example` | Adds missing names to `.env.example`, without values   |
| `pocket types`   | Prints TypeScript types for `process.env`              |
| `pocket scan`    | Looks for your real secrets in files git tracks        |
| `pocket hook`    | Scans before every commit                              |
| `pocket doctor`  | Checks this device and project for problems            |

### Manage

| Command                     | What it does                                                                     |
| --------------------------- | -------------------------------------------------------------------------------- |
| `pocket init [name]`        | Names a project that has no git remote                                           |
| `pocket rename <old name>`  | Moves saved versions to the project's new name                                   |
| `pocket forget [project]`   | Deletes saved versions. `--keep 10` leaves the newest ten                        |
| `pocket vaults`             | Lists the vaults on this device                                                  |
| `pocket disconnect [vault]` | Removes a vault from this device. `--delete` also deletes everything saved in it |
| `pocket move <storage>`     | Copies your vault to another folder or remote                                    |
| `pocket rotate`             | Replaces the recovery key and encrypts everything again                          |
| `pocket recovery-key`       | Shows your recovery key again                                                    |

Run `pocket` alone for a menu, or `pocket --help` for every option.

## Hard to lose

| Feature                     | Details                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------- |
| **Deleted files come back** | Deleting a local `.env` never deletes the saved copy. Run `pocket pull` to get it back |
| **Full history**            | Every push adds a version, and older ones are never overwritten                        |
| **No silent overwrites**    | `pull` and `restore` stop before replacing changes you have not pushed                 |
| **No lost updates**         | `push` stops when another device saved something newer                                 |
| **Same project everywhere** | Projects are matched by git remote, so HTTPS and SSH clones share their env files      |
| **Monorepos**               | Env files in every package are saved together                                          |

Pocket saves `.env` and `.env.*` files. It skips examples and templates, files that git tracks, and folders such as `node_modules`.

## Which variables a command gets

`run` and `export` read the saved `.env`, then `.env.local`. With `--env staging` they add `.env.staging` and `.env.staging.local`. Later files win, and variables already set in your shell win over all of them. `run --only API_KEY,DB_URL` passes just those.

`deploy` works the same way but leaves out the `.local` files. Use `--file .env.local` to send exactly one file, and `--local` to use the files in the folder instead of the saved ones.

On Vercel, production and preview values are stored as sensitive, which nobody can read back. Your vault keeps the readable copy.

## Storage without a desktop app

[rclone](https://rclone.org) reaches Google Drive, S3, Dropbox, SFTP and many more directly:

```bash
pocket setup --storage rclone:my-remote:Apps
```

**Google Drive needs your own client id.** The one that comes with rclone is shared by everybody, so it is often rate limited, and Google access through it is being shut down. [Create your own](https://rclone.org/drive/#making-your-own-client-id), then:

```bash
rclone config create pocket-drive drive scope=drive.file client_id=YOUR_ID client_secret=YOUR_SECRET
```

With `drive.file`, rclone only sees files it made itself. Use the same client id on every device, or they will not see each other's files.

Pocket makes one to three requests for most commands and keeps encrypted copies on your device. When your storage asks it to slow down, it waits and tries again. `pocket run` and `pocket export` carry on with the last copy, and `--offline` skips the request completely.

## Security

- **Encryption** uses [age](https://age-encryption.org), with a separate key for every project.
- **Tampering** is caught. Files that were changed, swapped or rolled back are refused.
- **Names are private too.** Your cloud provider sees how many projects and versions you have, their sizes and their dates. It does not see project, file or variable names.
- **Your key** stays in the system keychain. Without one, it goes in a private file in `~/.pocket`.
- **Values stay out of sight.** Only `get`, `export` and commands you `run` can print them, and `run --mask` hides them there.

## Before you rely on it

- **The recovery key** opens every env file in its vault. If it leaks, run `pocket rotate` and change the secrets themselves.
- **Nobody can reset it.** If you lose the recovery key and every connected device, the files are gone.
- **Everyone in a shared vault** can read all of it. Use `pocket rotate` after someone leaves.
- **A shared file** cannot be taken back once your friend opens it.
- **Pulled files** are plain text on your disk. Use `pocket run` where that matters.
- **Deleted versions** can stay in your cloud drive's trash for a while, still encrypted.
- **A new device** cannot tell that files were rolled back before its first sync.
- **No independent audit** has been done yet.

Pocket needs Node.js 22 or higher, on macOS, Windows or Linux.

## Links

[Website](https://pocket.js.org) · [Report a bug](https://github.com/coreify/pocket/issues) · [Contribute](https://github.com/coreify/pocket/blob/main/CONTRIBUTING.md) · [MIT license](https://github.com/coreify/pocket/blob/main/LICENSE)
