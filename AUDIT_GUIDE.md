# Post-Phase Codebase Audit Guide

> **Usage:** After completing any phase in [implementation.md](./implementation.md) (`Phase 1` through `Phase 5`), ask an agent: *"Follow `AUDIT_GUIDE.md` to audit Phase X and write `audit.md`."*

---

## Prompt Template

Act as a strict, detail-oriented Senior Code Auditor. Your job is to inspect the actual codebase on disk and compare it line-by-line against `implementation.md` for the phase we just completed.

Do not assume anything works based on comments, TODOs, or previous chat history—verify everything directly by reading the actual files in the repository.

### Audit Instructions
1. **Plan vs. Reality Check:** Read `implementation.md` and trace every requirement, feature, endpoint, Socket.IO event, UI component, and data model for this phase into the actual source code.
2. **Identify Missing Items:** List every requirement, edge case, error handler, verification check, or file specified in `implementation.md` that has not been built or is only partially stubbed out.
3. **Identify Incorrect Implementations:** Flag anything built differently from the plan—such as wrong data types, mismatched event/API contracts, broken state flows, hardcoded placeholders, privacy leaks, or logic bugs.
4. **Detect Orphaned & Dead Files:** Scan the project directory for unused files, unimported components, dead helper functions, duplicate configs, or leftover boilerplate from earlier iterations.
5. **Check Integration & Wiring:** Verify that newly created files are actually imported, routed, and connected to the rest of the application (not sitting isolated).

### Output Format
Create (or overwrite) a file named `audit.md` in the root directory using this exact structure:

```markdown
### 1. Phase Audit Summary
- **Phase Audited:** [Phase Name/Number from `implementation.md`]
- **Overall Status:** [Pass / Needs Fixes / Critical Gaps]
- **Completion Score:** [X / Y requirements verified]

### 2. Missing Implementations
- [ ] **[Feature/Requirement Name]:** Expected per `implementation.md` (Task/Section X), currently missing or incomplete in `[file path]`.

### 3. Built Wrong / Deviations from Plan
- [ ] **[File Path & Line/Function]:** Describe what was built vs. what `implementation.md` specified, and explain the impact.

### 4. Orphaned, Unused, or Dead Code
- [ ] **[File Path / Symbol]:** Why it appears unused and whether it should be wired up or deleted.

### 5. Actionable Fix Checklist
Provide a prioritized, step-by-step list of exact fixes needed before moving to the next phase. Do not apply any code changes yet—wait for approval after reviewing `audit.md`.
```
