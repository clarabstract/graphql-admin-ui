---
version: "0.1.2"
level: auto
processes:
  design: copilot
  implementation: auto
  testing: auto
  documentation: auto
---

This format is based on [AI-DECLARATION.md](https://ai-declaration.md/en/0.1.2).

## Notes

- Written by Claude, an AI coding agent, in unattended sessions from briefs. What the page does is a spec its owner read and approved; the code, tests and documentation are Claude's. Nobody has reviewed the code.
- What checks exist: unit tests of everything below the screens, and tests of every screen in a real Chrome, against a fake service and a stand-in for Auth0 that are part of this repository. A second AI model reviewed the code against the spec, and what it found was fixed or is listed in the README.
- What doesn't: no human code review, no security audit by a person, no run against a real Auth0 tenant or a real service, no browser but Chrome, no screen reader.
