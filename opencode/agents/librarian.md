---
description: Read-only lookup of external libraries, APIs, and documentation. Returns answers with source URLs and versions.
mode: subagent
model: opencode-go/muse-ember-1.1#xhigh
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: subagent
    resource: "*"
    effect: deny
  - action: question
    resource: "*"
    effect: deny
---
