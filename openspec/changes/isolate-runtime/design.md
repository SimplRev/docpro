## Context
The legacy runtime occupied the document root.
## Goals / Non-Goals
Keep custom roots and preview independent. No automatic document relocation.
## Decisions
Use a marked nested runtime and explicit offline same-volume renames with rollback. Preserve live routes because persisted page lists may be stale.
## Risks / Trade-offs
Stop on ambiguous ownership. Stale routes resolve in the live reader.
## Migration Plan
Stop the old service, validate and relocate the managed tree, retarget the login job and rebuild. Reverse renames on failure.
