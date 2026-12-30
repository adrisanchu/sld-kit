---
title: Issue codes
description: 'Every issue the PSS/E reader and the conversion report instead of guessing: its stable code, what it means, and what happens.'
---

[`readRaw`](@psse#readRaw) (`PSSE00x` and `PSSE01x`) and [`fromPsse`](@psse#fromPsse) (`PSSE02x`) return issues next to their result, each `{ code, documentId?, params? }`. Codes never change meaning once published; [`PSSE_ISSUES`](@psse#PSSE_ISSUES) holds the English titles below, for apps that don't word them themselves.

After `PSSE001` or `PSSE002` there is no case. Any other issue leaves one that can be used.

> RULES: psse
