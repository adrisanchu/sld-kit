---
title: Issue codes
description: 'Every issue the CIM translator reports instead of guessing: its stable code, what it means, and what the export does about it.'
---

[`toCim`](@cim#toCim) and [`compositeToCim`](@cim#compositeToCim) return issues next to the graph, each `{ code, documentId, elementId?, params? }`. Codes never change meaning once published; [`CIM_ISSUES`](@cim#CIM_ISSUES) holds the English titles below, for apps that don't word them themselves. An issue never stops the export: the rest of the diagrams is still translated.

> RULES: cim
