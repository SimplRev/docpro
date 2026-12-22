## ADDED Requirements
### Requirement: Preserve strict warnings
The inspector SHALL report a warning-only strict failure without weakening consistency checks.

#### Scenario: Short purpose
- **WHEN** strict validation fails solely with WARNING
- **THEN** the result includes valid=false and the issue count

#### Scenario: Contradictory output
- **WHEN** a strict item reports success despite a warning
- **THEN** the inspector rejects it
