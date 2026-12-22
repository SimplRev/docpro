## ADDED Requirements
### Requirement: Review gaps
The review SHALL partition explicitly allowed pages into candidates and unmatched paths without expanding access.
#### Scenario: Unlinked paraphrase
- **WHEN** an allowed page has neither a role nor a hit
- **THEN** unmatched includes its path once without its text
### Requirement: Restore explicit sections
The reader SHALL honor an explicit section on startup ahead of a saved offset.
#### Scenario: Insertions above the target
- **WHEN** a reader reloads a section after upstream paragraphs change
- **THEN** the reader scrolls to the section
#### Scenario: No section
- **WHEN** the same document reloads without a section
- **THEN** its saved offset remains available
