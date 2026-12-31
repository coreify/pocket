export const HELP = `envly - your .env files on every device, encrypted, through your own cloud drive

Sync
  envly setup                 Connect this device to your storage
  envly push                  Save this project's env files
  envly pull                  Bring this project's env files here
  envly watch                 Keep this folder in sync while you work
  envly status                Show what differs, by name and never by value
  envly list                  List every saved project

History
  envly history [NAME]        List saved versions, or when one variable changed
  envly diff <from> [to]      Compare two saved versions by name
  envly restore <version>     Bring back an older version
  envly stale                 List variables that have not changed for a long time

Use
  envly run -- <command>      Run a command with your variables, without a .env file
  envly get <NAME>            Print one variable
  envly set <NAME>            Set one variable, typed privately
  envly unset <NAME>          Remove one variable
  envly use <name>            Copy .env.<name> to .env
  envly export                Print variables as dotenv, json, shell, docker or yaml
  envly deploy <target>       Send variables to vercel, github or cloudflare

Share
  envly share [id]            Make an encrypted file of this project for a friend
  envly accept <file>         Open a file someone shared with you
  envly id                    Show your sharing id

Check
  envly check                 Find variables that .env.example lists and you lack
  envly example               Add missing names to .env.example, without values
  envly types                 Print TypeScript types for process.env
  envly scan                  Look for your secrets in files git tracks
  envly hook                  Scan before every commit
  envly doctor                Check this device and project for problems

Manage
  envly init [name]           Name a project that has no git remote
  envly rename <old name>     Move saved versions to this project's new name
  envly forget [project]      Delete a project's saved versions
  envly vaults                List the vaults on this device
  envly disconnect [vault]    Remove a vault from this device
  envly move <storage>        Copy your vault to another folder or remote
  envly rotate                Replace the recovery key and encrypt everything again
  envly recovery-key          Show your recovery key again

Options
  -m, --note <text>           Add a note to a push or a shared file
  -f, --force                 Push over a newer version, or overwrite unsaved changes
  -y, --yes                   Skip the confirmation
  -e, --env <name>            Also use .env.<name>, and choose the deploy environment
      --file <path>           Use exactly this env file
      --local                 Use the files in this folder instead of the saved ones
      --vault <name>          Choose a vault, for example one you share with a team
      --storage <place>       Folder, or rclone:<remote>:<folder>, for setup
      --new                   Create a new vault during setup
      --prune                 On push, drop saved files that no longer exist here
      --keep <number>         On forget, keep this many of the newest versions
      --days <number>         Age for stale, 90 by default
      --format <name>         Format for export
      --out <path>            Where share writes its file
      --only <names>          On run, pass just these variables, split by commas
      --offline               On run and export, use the last copy on this device
      --saved                 On get, set and unset, change the saved version directly
      --delete                On disconnect, also delete everything saved in the vault
      --mask                  On run, hide your values in the output
      --staged                On scan, only check what you are about to commit
      --interval <seconds>    How often watch looks for changes here, 3 by default
      --json                  Print status, history, list or stale as JSON
  -h, --help                  Show this help
  -v, --version               Show the version`;
