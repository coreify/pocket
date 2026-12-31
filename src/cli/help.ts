export const HELP = `pocket - your .env files on every device, encrypted, in your own GitHub or cloud drive

Sync
  pocket setup                Connect this device to your storage
  pocket push                 Save this project's env files
  pocket pull                 Bring this project's env files here
  pocket watch                Keep this folder in sync while you work
  pocket status               Show what differs, by name and never by value
  pocket list                 List every saved project

History
  pocket history [NAME]       List saved versions, or when one variable changed
  pocket diff <from> [to]     Compare two saved versions by name
  pocket restore <version>    Bring back an older version
  pocket stale                List variables that have not changed for a long time

Use
  pocket run -- <command>     Run a command with your variables, without a .env file
  pocket get <NAME>           Print one variable
  pocket set <NAME>           Set one variable, typed privately
  pocket unset <NAME>         Remove one variable
  pocket use <name>           Copy .env.<name> to .env
  pocket export               Print variables as dotenv, json, shell, docker or yaml
  pocket deploy <target>      Send variables to vercel, github or cloudflare

Share
  pocket share [id]           Make an encrypted file of this project for a friend
  pocket accept <file>        Open a file someone shared with you
  pocket id                   Show your sharing id

Check
  pocket check                Find variables that .env.example lists and you lack
  pocket example              Add missing names to .env.example, without values
  pocket types                Print TypeScript types for process.env
  pocket scan                 Look for your secrets in files git tracks
  pocket hook                 Scan before every commit
  pocket doctor               Check this device and project for problems

Manage
  pocket init [name]          Name a project that has no git remote
  pocket rename <old name>    Move saved versions to this project's new name
  pocket forget [project]     Delete a project's saved versions
  pocket vaults               List the vaults on this device
  pocket disconnect [vault]   Remove a vault from this device
  pocket move <storage>       Copy your vault to another folder or repository
  pocket rotate               Replace the recovery key and encrypt everything again
  pocket recovery-key         Show your recovery key again

Options
  -m, --note <text>           Add a note to a push or a shared file
  -f, --force                 Push over a newer version, or overwrite unsaved changes
  -y, --yes                   Skip the confirmation
  -e, --env <name>            Also use .env.<name>, and choose the deploy environment
      --file <path>           Use exactly this env file
      --local                 Use the files in this folder instead of the saved ones
      --vault <name>          Choose a vault, for example one you share with a team
      --storage <place>       Folder, github, or git:<address>, for setup
      --new                   Create a new vault during setup
      --prune                 On push, drop saved files that no longer exist here
      --keep <number>         On forget, keep this many of the newest versions
      --days <number>         Age for stale, 90 by default
      --format <name>         Format for export
      --out <path>            Where share writes its file
      --only <names>          On run and deploy, use just these variables, split by commas
      --offline               On run and export, use the last copy on this device
      --saved                 On get, set and unset, change the saved version directly
      --delete                On disconnect, also delete everything saved in the vault
      --mask                  On run, hide your values in the output
      --staged                On scan, only check what you are about to commit
      --interval <seconds>    How often watch looks for changes here, 3 by default
      --json                  Print status, history, list or stale as JSON
  -h, --help                  Show this help
  -v, --version               Show the version`;
