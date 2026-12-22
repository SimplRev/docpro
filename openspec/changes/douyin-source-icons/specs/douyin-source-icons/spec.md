## ADDED Requirements

### Requirement: Project-bound source icons
The reader SHALL display video icons for Douyin video sources and image icons for other notes only in a plain project opting in with its own project ID.

#### Scenario: New note
- **WHEN** a video note with screenshots is added and the project is refreshed
- **THEN** its navigation and search rows show the video icon without modifying its title

#### Scenario: Other projects
- **WHEN** the binding is absent or refers to a different project
- **THEN** document icons and metadata remain unchanged

### Requirement: Source note presentation
The reader SHALL show the full original heading and visually suppress a matching title prefix in the opening vinote caption of an opted-in source note, preserving the text for copying.

#### Scenario: No internal links
- **WHEN** the only link is the original external Douyin post and the caption starts with the title
- **THEN** the full heading appears once and only the rest of the caption is visible

#### Scenario: Several links or a different caption
- **WHEN** a source note has multiple internal links or the caption starts with different text
- **THEN** heading and caption processing runs once per document and a different caption stays intact
