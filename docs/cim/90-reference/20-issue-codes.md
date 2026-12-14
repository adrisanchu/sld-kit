---
title: Issue codes
description: 'Every issue the CIM export, reader and import report instead of guessing: its stable code, what it means, and what happens.'
---

[`toCim`](@cim#toCim) and [`compositeToCim`](@cim#compositeToCim) return issues next to the graph, and so do [`fromCgmesXml`](@cim#fromCgmesXml) (`CIM03x`, `documentId` = the file's model id) and [`fromCim`](@cim#fromCim) (`CIM04x`), each `{ code, documentId, elementId?, params? }`. Codes never change meaning once published; [`CIM_ISSUES`](@cim#CIM_ISSUES) holds the English titles below, for apps that don't word them themselves. An issue never stops the export or the import: everything else is still translated.

> RULES: cim
