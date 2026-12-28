# Content and releases

Two people publish to the boxes: the owner and the Sheikh, each through their own Claude. These tools
keep them from overwriting each other or releasing something nobody approved.

- `../content/library.json`: the master of the religious texts. `core/src/library-data.ts` is made from it; never edit that by hand.
- `../content/approvals.json`: which exact wording (fingerprint) the Sheikh approved, and when. Roles only, no names: this repository is public.
- `../content/changes/`: the decision files that were applied.
- `apply_changes.py`: checks a decision file and applies it.
- `release.mjs`: status, sync, pictures, prepare, publish, check, restore.

## A release

1. `node thekr/release/release.mjs status`. Start from the newest `claude/project-thread-otq72y`, or run `sync`.
2. Apply the decisions: `python3 thekr/release/apply_changes.py FILE`, read the result, then again with `--write`.
   Compare new wording with its source and record it with `--compared`. Commit.
3. `prepare X.Y.Z` with the next free version. It runs the tests, builds, signs and commits. Nothing is live yet.
4. `picture DIR ID...`, show the pictures, and ask for an explicit yes to that version.
5. `publish X.Y.Z`, then `check X.Y.Z`.

If the other publisher releases first, `publish` stops. Run `sync`, then `prepare` again with the next free version.

App changes (code, design, sounds) are the owner's decision; `prepare` stops when it finds any that
are not released yet. `--with-app-changes` is for after the owner agrees. Changes in `android/java`,
`res` or the manifest need a new app installed by hand, see `../android/README.md`.

## Going back

`restore OLD X.Y.Z` puts the screens and texts of an older release under a new, higher version, because
boxes ignore lower ones. Then pictures, the yes, `publish`. The approval record is kept.

## The key

`thekr.p12` and `password.txt` stay outside the repository, in `THEKR_KEY_DIR`
(default `/mnt/project-files/thekr-key`). `release.mjs key` says whether they are the right ones without
showing them. If they leak, someone else could send updates to the boxes; if they are lost, nobody can.
