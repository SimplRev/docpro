## ADDED Requirements
### Requirement: Resolve explicit document aliases
The reader SHALL resolve both hash route formats through at most one explicit published alias for an absent document and preserve the decoded anchor.

#### Scenario: A confirmed move
- **WHEN** a bookmark names an absent document mapped to a published page
- **THEN** the page opens at the unchanged heading

#### Scenario: No safe destination
- **WHEN** the path has no direct published document or points only to an asset or another alias
- **THEN** the reader retains its home fallback

#### Scenario: Existing page
- **WHEN** the original document still exists
- **THEN** it takes precedence over aliases
