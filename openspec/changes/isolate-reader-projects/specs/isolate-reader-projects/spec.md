## ADDED Requirements

### Requirement: Independent document navigation
The reader SHALL build navigation without mutating the supplied pages and SHALL preserve routes, numbering, folder and document actions.

#### Scenario: An expandable lesson is promoted
- **WHEN** a section exposes its children at the root
- **THEN** a lesson with subpages remains a document, retains its children and link and uses the document glyph. Only visible root folders can use custom icons.

#### Scenario: Plain document names
- **WHEN** a file name resembles an internal section identifier
- **THEN** its declared kind determines the row action, not the name.

### Requirement: Project-local read isolation
A reader SHALL serialize metadata and search work per project without blocking unrelated projects.

#### Scenario: Concurrent requests
- **WHEN** project A is indexing and project B is opened
- **THEN** B can read its catalog before A completes; duplicate indexing of A reuses a successful result.

#### Scenario: Refresh failure
- **WHEN** catalog generation fails
- **THEN** the last complete catalog remains available and a later refresh can retry.
