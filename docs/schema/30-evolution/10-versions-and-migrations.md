---
title: Versions and migrations
description: How the SLD format is versioned, what counts as a format change, and how older files are upgraded on load.
---

Every file carries its format `version`. Diagrams and composites are both at **version 2**, on separate timelines. The format version is independent of the npm package's version.

## What changes the version

- **Adding an optional field is not a format change.** Older readers keep working, and the JSON Schema files allow unknown properties so older files and newer ones still validate.
- **Anything else is**: a new required field, a renamed or removed one, a changed meaning. It bumps the version and ships a migration, new JSON Schema files and conformance fixtures.

## Migrations

Readers upgrade older files step by step until they reach the current version, then validate them. Version 1 diagrams upgrade to version 2 unchanged: everything version 2 added (`tap`, `side`) is optional.

A file newer than the reader understands is rejected with rule `D003` (`C003` for composites), never guessed at.

## Rule codes

Rule codes are part of the contract too. A code never changes meaning once published; a retired rule keeps its code reserved.
