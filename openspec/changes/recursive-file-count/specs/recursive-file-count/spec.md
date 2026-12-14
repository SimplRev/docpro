## ADDED Requirements

### Requirement: Recursive file count
The reader SHALL count all descendant documents but not folders or the node itself, regardless of expansion.

#### Scenario: Nested folders
- **WHEN** a folder contains one file, a subfolder with two files and an empty folder
- **THEN** the respective counts are 3, 2 and 0.
