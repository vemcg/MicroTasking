// Copyright (c) 2026 Vern McGeorge. All rights reserved.
package com.microtasking.app

/** Values of the Sheet's hidden Owner column (G): which app a task belongs to. */
const val OWNER_MICROTASKING = "MicroTasking"
const val OWNER_ACTIVETASKS = "ActiveTasks"

// Ownership is never inferred from the matrix: "Done for now" asks the user which app the task
// should belong to afterwards (leave it, or hand it to the other app), and a referral/activation
// claims ActiveTasks explicitly.
