## ADDED Requirements

### Requirement: Document tree guides
The document navigation SHALL connect siblings and their visible descendants with decorative tree guides, without changing navigation targets, labels, or folder controls.

#### Scenario: Expanded branch with a following sibling
- **WHEN** a branch is expanded and has another sibling below it
- **THEN** its guide continues past its descendants to the next sibling, and each child has its own branch.

#### Scenario: Last child or collapsed folder
- **WHEN** a node is the final sibling
- **THEN** its incoming guide ends at the row centre; folding it removes its descendant guides without affecting sibling connections.

#### Scenario: Flat results
- **WHEN** search results or the article outline are displayed
- **THEN** document tree lines are not drawn in those lists.

### Requirement: Direct entry count inside folder icons
Folder icons in document navigation SHALL display the number of immediate child folders and documents. The number SHALL use the folder label's font family and current colour at semibold weight, centred horizontally and vertically in the folder body.

#### Scenario: Zero to three digits
- **WHEN** the folder contains 0 through 999 direct entries
- **THEN** the icon retains its 19px rendered height and shows the exact count centred in the folder body. Two digits use the midpoint between the one- and three-digit font sizes (12, 11 and 10 SVG units respectively), regardless of expansion. Descendants are excluded and other icons do not change.

### Requirement: Bidirectional document tree control
The document tree SHALL offer **收起全部** when any nonempty branch is visibly open, including a partially expanded tree, and **展开全部** when all visible branches are closed.

#### Scenario: From partial to closed to fully open
- **WHEN** the user activates the control on a partially expanded tree, then activates it again
- **THEN** the first activation closes every level, and the second opens every nonempty branch without changing the current document.

#### Scenario: Flat lists
- **WHEN** the tree contains no branches, or the sidebar shows flat search results
- **THEN** the bulk control is disabled and leaves the document and search query unchanged.
