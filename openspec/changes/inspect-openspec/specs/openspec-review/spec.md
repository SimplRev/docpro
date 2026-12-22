## ADDED Requirements
### Requirement: Separate evidence
Maintenance SHALL distinguish scoped current requirements, proposed deltas, progress and validation from reader candidates.
#### Scenario: Completed proposal
- **WHEN** all tasks and strict validation pass
- **THEN** keep the old main requirement current and report proposal locations separately
#### Scenario: Recheck
- **WHEN** a separately archived change disappears and the main spec changes
- **THEN** expose new requirement locations and a changed fingerprint including authorized related pages without links
#### Scenario: Mixed capabilities
- **WHEN** two selected capabilities disagree
- **THEN** preserve both positions for manual review
### Requirement: Isolated query
Maintenance SHALL use only explicitly authorized local files and bounded read commands with an external official installation.
#### Scenario: Scope reduction
- **WHEN** a related page is omitted
- **THEN** exclude its contents and mark the changed scope for review
#### Scenario: Missing or failed input
- **WHEN** the CLI is absent, fails or returns unexpected output
- **THEN** distinguish errors from missing spec or change and never report success
