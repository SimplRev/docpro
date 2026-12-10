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

### Requirement: Direct entry count at the end of a navigation row
Folder and parent-document rows SHALL display their number of immediate children as an unbadged, right-aligned number independent of the icon. Leaf documents SHALL omit the count.

#### Scenario: Zero to three digits
- **WHEN** the folder contains 0 through 999 direct entries
- **THEN** the exact count remains visible at the same right edge regardless of expansion, label length or icon. Descendants are excluded.

### Requirement: Bidirectional document tree control
The document tree SHALL offer **收起全部** when any nonempty branch is visibly open, including a partially expanded tree, and **展开全部** when all visible branches are closed.

#### Scenario: From partial to closed to fully open
- **WHEN** the user activates the control on a partially expanded tree, then activates it again
- **THEN** the first activation closes every level, and the second opens every nonempty branch without changing the current document.

#### Scenario: Flat lists
- **WHEN** the tree contains no branches, or the sidebar shows flat search results
- **THEN** the bulk control is disabled and leaves the document and search query unchanged.

### Requirement: Optional outline icons for project sections
Projects MAY select a bundled Tabler Outline glyph by name in a section's icon field. The reader SHALL display it offline without changing the project mark, row counts or the existing icons of other projects.

#### Scenario: Mixed project configurations
- **WHEN** one project opts into a supported `tabler:` icon and another keeps its existing icon
- **THEN** only the opted-in section uses the new glyph, and switching projects retains each project's configured brand.

#### Scenario: Selecting a new icon offline
- **WHEN** a maintainer searches the pinned Tabler catalog by English name, category or tag
- **THEN** they can configure any Outline or Filled result without editing reader code. On refresh, the live reader and static export carry only the selected icons. An unknown name falls back without preventing navigation.

#### Scenario: A section is only a wrapper
- **WHEN** an engineering project opts to show a section's children at the navigation root
- **THEN** its immediate children retain their labels, order, links and children. Only folders displayed at the root can use a configured icon. The section's files and project homepage remain at their original addresses.

#### Scenario: A document has a legacy custom icon or child pages
- **WHEN** a document is shown at any depth, including a promoted document with children
- **THEN** it uses the fixed document icon. Its custom icon is ignored and not loaded on its behalf in live or static reading. Nested folders keep the default folder icon.
