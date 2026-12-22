## ADDED Requirements

### Requirement: Verified standalone reader
The CLI SHALL offer a documented offline export using the bundled reader and existing dependencies, without registration, installation or executing project build code.

#### Scenario: Separate content project
- **WHEN** a maintainer supplies a valid project and a new external destination
- **THEN** the verified folder includes index.html, published pages, search, assets and notices only, and the command reports the entry and counts

### Requirement: Preserve inputs and competing edits
Export MUST isolate intermediate files, leave sources and existing destinations untouched and publish only a verified result.

#### Scenario: Invalid or conflicting destination
- **WHEN** a destination overlaps inputs through a path or link, exists or appears during export
- **THEN** export fails without overwriting it

#### Scenario: Missing prerequisites or invalid content
- **WHEN** dependencies are unavailable or validation or compilation fails
- **THEN** the command explains the failure without publishing a partial site

### Requirement: Restore the selected chapter and identify downloaded files
Standalone navigation SHALL distinguish explicit chapter selection from a later manual reading position. Offline exports MUST retain verified content addressing when providing portable download names.

#### Scenario: Back to a selected chapter
- **WHEN** a reader follows a link from a selected heading and returns before manually scrolling
- **THEN** the original heading remains current even if scrolling is clamped, and subsequent scrolling can change the current section

#### Scenario: File browser uses the URL basename
- **WHEN** a browser ignores the download attribute for a local text or table attachment with a portable name
- **THEN** its content-addressed path retains the original basename, distinct contents remain separate, and the guide distinguishes preview from saving
