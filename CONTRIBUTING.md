# Contribute to Pocket

Found a bug? Open an [issue](https://github.com/coreify/pocket/issues) with the command you ran, what you got and what you expected. Never include your recovery key or the contents of an env file.

## Set up

You need Node.js 22.18 or higher to work on the package.

```bash
npm ci --ignore-scripts
npm run ci
```

`npm run ci` checks the code style and types, builds the package and runs the tests.

## Where things are

| Path                                                                      | Contents                                                   |
| ------------------------------------------------------------------------- | ---------------------------------------------------------- |
| `src/cli/commands`                                                        | One file for each group of commands                        |
| `src/cli/setup.ts`                                                        | The setup prompts                                          |
| `src/core/crypto.ts`, `src/core/recovery-key.ts`                          | Keys and encryption                                        |
| `src/core/vault.ts`, `src/core/git-store.ts`                              | How versions are stored, in a folder or a repository       |
| `src/core/sync.ts`                                                        | Push, pull, status, history and restore                    |
| `src/core/maintenance.ts`                                                 | Rotate, rename, move and forget                            |
| `src/core/dotenv.ts`                                                      | Reads and edits env files                                  |
| `src/core/project.ts`                                                     | Finds projects and env files, and writes them safely       |
| `tests/devices.test.ts`, `tests/features.test.ts`, `tests/github.test.ts` | Run the built command as separate devices sharing a folder |

## Before you open a pull request

- Add a test for what you changed.
- Add a line to `CHANGELOG.md` when users will notice the change.
- Files saved by an older version must stay readable.
- Set `POCKET_HOME` to a temporary folder and `POCKET_KEY_STORE=file` when you try commands by hand, so your own vault stays untouched.
