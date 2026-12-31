<div align="center">

<img src="https://raw.githubusercontent.com/coreify/pocket/main/.github/images/icon.png" alt="" width="96" height="96">

# Pocket

Your `.env` files, on every device.<br>
Encrypted on your computer, kept in your own GitHub or cloud drive. No new account, no server.

[![npm](https://img.shields.io/npm/v/@coreify/pocket?color=9a6b00&labelColor=1b1503)](https://www.npmjs.com/package/@coreify/pocket)
[![CI](https://img.shields.io/github/actions/workflow/status/coreify/pocket/ci.yml?branch=main&label=tests&labelColor=1b1503)](https://github.com/coreify/pocket/actions/workflows/ci.yml)
[![License](https://img.shields.io/npm/l/@coreify/pocket?color=9a6b00&labelColor=1b1503)](https://github.com/coreify/pocket/blob/main/LICENSE)

[Website](https://pocket.js.org) · [Docs](https://pocket.js.org/docs) · [Changelog](https://github.com/coreify/pocket/blob/main/CHANGELOG.md)

</div>

## Start

```bash
npm install -g @coreify/pocket
pocket setup
```

Choose where to keep your files: a private GitHub repository, iCloud Drive, Google Drive, Dropbox or OneDrive. Then Pocket gives you a recovery key. Save the key in your password manager.

Then, in any project:

```bash
pocket push
```

On another computer, run `pocket setup` with the same place and key, and bring the files back:

```bash
pocket pull
```

## What you can do

| You want to                             | Run                         |
| --------------------------------------- | --------------------------- |
| Save your env files                     | `pocket push`               |
| Get them back, even after deleting them | `pocket pull`               |
| Go back to an older version             | `pocket restore 3`          |
| Start your app without a `.env` file    | `pocket run -- npm run dev` |
| Give a project to a friend              | `pocket share`              |
| Send variables to Vercel                | `pocket deploy vercel`      |
| Find secrets in your code               | `pocket scan`               |

Run `pocket` for a menu, or `pocket --help` for every command.

## Is it safe?

- Files are encrypted with [age](https://age-encryption.org) before they leave your computer. GitHub or your cloud drive cannot read them, not even their names.
- The key stays on your devices. **If you lose the key and all your devices, nobody can open your files.**
- Pocket has not had an independent security audit yet.

[Read how it works](https://pocket.js.org/docs/safety/security)

## Good to know

Pocket needs Node.js 22.13 or higher, on macOS, Windows or Linux. Found a bug? [Tell us](https://github.com/coreify/pocket/issues). Want to help? [Read this first](https://github.com/coreify/pocket/blob/main/CONTRIBUTING.md).
