## ADDED Requirements
### Requirement: Authorized evidence
The command SHALL read only the index and explicitly selected local Markdown, returning candidates with locations and reasons without editing files or declaring conflicts.
#### Scenario: Unlinked example
- **WHEN** an allowed example contains the old phrase outside code while another page links to the primary and a third is related
- **THEN** report the phrase line, direct link line and topic relationship separately without following links
#### Scenario: Unsafe evidence
- **WHEN** a selected source is a symlink or outside the topic sources
- **THEN** fail without producing a successful review
### Requirement: Recheck and handoff
The workflow SHALL bind review to source and scope versions and require human decisions per passage.
#### Scenario: Source changes
- **WHEN** a previous fingerprint is supplied after the source changes
- **THEN** require fresh review even if candidates are unchanged
#### Scenario: Partial resolution
- **WHEN** only one of two misleading instructions is resolved
- **THEN** the maintainer removes only its warning and records the remaining question with evidence
