## ADDED Requirements

### Requirement: Project-bound source icons
The reader SHALL display video icons for Douyin video sources and image icons for other notes only in a plain project opting in with its own project ID.

#### Scenario: New note
- **WHEN** a video note with screenshots is added and the project is refreshed
- **THEN** its navigation and search rows show the video icon without modifying its title

#### Scenario: Other projects
- **WHEN** the binding is absent or refers to a different project
- **THEN** document icons and metadata remain unchanged
