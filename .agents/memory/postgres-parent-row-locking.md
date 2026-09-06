---
name: PostgreSQL parent-row locking
description: Lock ordering for concurrent inserts into tables with foreign keys.
---

When concurrent transactions insert child rows referencing the same parent and then need to update that parent, acquire the parent row's `FOR UPDATE` lock before inserting the child rows.

**Why:** PostgreSQL foreign-key checks can hold key-share locks on the referenced parent. If competing transactions insert first and then try to upgrade those locks, they can deadlock instead of serializing into a clean conflict.

**How to apply:** For assignment or reservation workflows, lock the shared parent resource first, validate its current state, then insert and activate the child record within the same transaction.