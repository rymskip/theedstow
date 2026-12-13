# theedstow

Commit straight to `main`. This repo uses no feature branches, and `main` is not protected.

## Before a recipe is pushed

A push to `main` publishes to a public channel, so check these first.

- Pin everything the build downloads by hash, indirect dependencies included.
  An npm package installs with `npm ci` from a committed lockfile, named in
  `extra.npm_package`. The `sha256` of the source covers only that one archive.
- Read the license of every bundled dependency, not only the project's. Ship a
  proprietary one only when its terms allow it, with its license file.
- Declare the libraries the binaries link in `requirements`, and set
  `overlinking_behavior: error`. A library that another dependency happens to
  bring in is undeclared.
- Set the glibc version in `variants.yaml` to what prebuilt Linux binaries need.
- Remove files for other platforms, and binaries the program never runs.
- Test what the program does, not only `--version`.
- Build on every platform you can reach, Linux through Docker. For Windows, list
  the DLLs its binaries import and compare them with the allowlist.
- Raise `build_number` when a published version changes. The upload skips a
  build that already exists.
- Follow the publish run to the end. One failed platform does not stop the
  others from being published.
