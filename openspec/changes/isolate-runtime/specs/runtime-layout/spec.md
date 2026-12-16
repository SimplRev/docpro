## ADDED Requirements
### Requirement: Private runtime
The CLI SHALL isolate the managed runtime under ~/.docpro/.docpro/runtime and preserve the registry.
#### Scenario: Restart with a stale catalog
- **WHEN** a live route is absent from the saved page list
- **THEN** restart preserves the saved route
#### Scenario: Conflicting roots
- **WHEN** both layouts contain runtime state
- **THEN** startup rejects the conflict without merging data
