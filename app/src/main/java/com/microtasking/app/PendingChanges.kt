// Copyright (c) 2026 Vern McGeorge. All rights reserved.
// Updated 2026-12-06, after version v0.2.0-89 feature-convergence 2026-09-27
package com.microtasking.app

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

/**
 * The Sheet-write side of the synchronization design (SPEC.md "Synchronization"): every write to
 * the Sheet goes through a persisted queue, so an action takes effect locally at once and reaches
 * the Sheet when it can - a failed or offline write is no longer "just not applied".
 *
 * MicroTasking only writes one thing today, a referral's `setPriority` ([OP_SET_PRIORITY]); the
 * [operation] field is here so `createRow` (My Tasks "Add task", PUNCH_LIST item 9) can join later
 * without a persisted-format change.
 */
data class PendingChange(
    val id: String,
    val operation: String = OP_SET_PRIORITY,
    val taskId: String?,
    val category: String,
    val description: String,
    val link: String = "",
    val importance: Double,
    val urgency: Double,
    /** When the user took the action (not when it finally reached the Sheet) - also the time stamped on its cross-app message. */
    val queuedAtEpochMs: Long,
    /** [OP_SET_REPEAT] only: when the task may be prompted again (microseconds since the epoch), null = no repeat date. */
    val repeatAtMicros: Long? = null,
    /** [OP_SET_REPEAT] only: which app owns the task afterwards (the user's choice on "Done for now"). */
    val owner: String? = null
) {
    companion object {
        const val OP_SET_PRIORITY = "setPriority"
        /** "Done for now": new priority + repeat date + owner. */
        const val OP_SET_REPEAT = "setRepeat"
        /** "Fully complete": removes the row. */
        const val OP_DELETE_ROW = "deleteRow"
        /** The "+" button: appends a new row (client-generated [taskId]) to the tab named [category]. */
        const val OP_CREATE_TASK = "createTask"
    }
}

/** What happened when one queued change was sent to the Sheet. */
enum class SendOutcome {
    /** The Sheet has the change: dequeue it, then send its cross-app message. */
    SUCCESS,

    /** The row (or its tab) no longer exists: nothing left to do - dequeue, send no message. */
    ROW_NOT_FOUND,

    /** Network or server trouble: keep it queued and try again later. */
    RETRY
}

/** Queued changes are matched to a task/event with the same identity rule as everything else - see [sameRow]. */
fun PendingChange.matches(task: ManagedTask): Boolean =
    sameRow(taskId, category, description, task.taskId, task.category, task.description)

/**
 * Adds [change], replacing an older unsent change for the same row and operation (the newer one
 * wins). A "Done for now" also supersedes an unsent referral for the row, and a "Fully complete"
 * supersedes everything else unsent for it (the row is going away).
 */
fun enqueuePending(existing: List<PendingChange>, change: PendingChange): List<PendingChange> =
    existing.filterNot {
        sameRow(it.taskId, it.category, it.description, change.taskId, change.category, change.description) && (
            it.operation == change.operation ||
                change.operation == PendingChange.OP_DELETE_ROW ||
                (change.operation == PendingChange.OP_SET_REPEAT && it.operation == PendingChange.OP_SET_PRIORITY)
            )
    } + change

/** The pool entry for a task created here, shown (and prompted, unless held) before its row reaches the Sheet. */
fun createdTask(creation: PendingChange): ManagedTask = ManagedTask(
    id = "external-${creation.taskId}",
    description = creation.description,
    category = creation.category,
    durationMinutes = 5,
    builtIn = false,
    referredAt = if (creation.owner == OWNER_ACTIVETASKS) creation.queuedAtEpochMs else null,
    taskId = creation.taskId,
    link = creation.link,
    repeatAtMicros = creation.repeatAtMicros
)

/**
 * Lays unsent changes over a task list that was just rebuilt from the Sheet: a task whose referral
 * is still waiting to reach the Sheet stays referred (so an offline referral isn't "corrected" back
 * into the pool by the very next sync, which would read the Sheet without it).
 */
fun applyPendingOverlay(tasks: List<ManagedTask>, pending: List<PendingChange>): List<ManagedTask> {
    if (pending.isEmpty()) return tasks
    // A task created here whose row hasn't reached the Sheet yet isn't in the imported list at all.
    val knownTaskIds = tasks.mapNotNull { it.taskId }.toSet()
    val unsentCreations = pending
        .filter { it.operation == PendingChange.OP_CREATE_TASK && it.taskId != null && it.taskId !in knownTaskIds }
        .map { creation -> createdTask(creation) }
    return (tasks + unsentCreations).mapNotNull { task ->
        // Oldest first, so the newest unsent change for the row has the last word.
        val waiting = pending.filter { it.matches(task) }.sortedBy { it.queuedAtEpochMs }
        var result: ManagedTask? = task
        for (change in waiting) {
            val current = result ?: break
            result = when (change.operation) {
                PendingChange.OP_DELETE_ROW -> null
                PendingChange.OP_CREATE_TASK -> current
                PendingChange.OP_SET_REPEAT -> current.copy(
                    repeatAtMicros = change.repeatAtMicros,
                    referredAt = if (change.owner == OWNER_ACTIVETASKS) (current.referredAt ?: change.queuedAtEpochMs) else null
                )
                else -> if (current.referredAt != null) current else current.copy(referredAt = change.queuedAtEpochMs)
            }
        }
        result
    }
}

fun readPendingChanges(json: String): List<PendingChange> = runCatching {
    val values = JSONArray(json)
    List(values.length()) { index ->
        val entry = values.getJSONObject(index)
        PendingChange(
            id = entry.getString("id"),
            operation = entry.optString("operation", PendingChange.OP_SET_PRIORITY),
            taskId = if (entry.has("taskId") && !entry.isNull("taskId")) entry.getString("taskId") else null,
            category = entry.getString("category"),
            description = entry.getString("description"),
            link = entry.optString("link", ""),
            importance = entry.getDouble("importance"),
            urgency = entry.getDouble("urgency"),
            queuedAtEpochMs = entry.getLong("queuedAtEpochMs"),
            repeatAtMicros = if (entry.has("repeatAtMicros") && !entry.isNull("repeatAtMicros")) entry.getLong("repeatAtMicros") else null,
            owner = if (entry.has("owner") && !entry.isNull("owner")) entry.getString("owner") else null
        )
    }
}.getOrDefault(emptyList())

fun writePendingChanges(changes: List<PendingChange>): String = JSONArray().apply {
    changes.forEach { change ->
        put(JSONObject().apply {
            put("id", change.id)
            put("operation", change.operation)
            put("taskId", change.taskId ?: JSONObject.NULL)
            put("category", change.category)
            put("description", change.description)
            put("link", change.link)
            put("importance", change.importance)
            put("urgency", change.urgency)
            put("queuedAtEpochMs", change.queuedAtEpochMs)
            put("repeatAtMicros", change.repeatAtMicros ?: JSONObject.NULL)
            put("owner", change.owner ?: JSONObject.NULL)
        })
    }
}.toString()

/**
 * One queued change as its Web App call. The new operations are addressed by task id alone, so one
 * queued for a row that has none can never succeed and is dropped as "row not found".
 */
fun sendToSheet(webAppUrl: String, change: PendingChange): Result<Unit> = when (change.operation) {
    PendingChange.OP_SET_REPEAT ->
        if (change.taskId == null) Result.failure(WebAppException("No row with that task id", rowNotFound = true))
        else WebAppClient.setRepeat(
            webAppUrl, change.taskId, change.importance, change.urgency, change.repeatAtMicros,
            change.owner ?: OWNER_MICROTASKING
        )
    PendingChange.OP_DELETE_ROW ->
        if (change.taskId == null) Result.failure(WebAppException("No row with that task id", rowNotFound = true))
        else WebAppClient.deleteRow(webAppUrl, change.taskId)
    PendingChange.OP_CREATE_TASK ->
        if (change.taskId == null) Result.failure(WebAppException("A taskId is required", rowNotFound = true))
        else WebAppClient.createTask(
            webAppUrl, change.taskId, change.category, change.description, change.importance, change.urgency,
            change.repeatAtMicros, change.owner ?: OWNER_MICROTASKING
        ).recoverCatching { error ->
            // Already there from an earlier attempt whose answer never made it back: that is success.
            if (error is WebAppException && error.code == "duplicate_task_id") Unit else throw error
        }
    else -> WebAppClient.setPriority(
        webAppUrl, change.category, change.description, change.importance, change.urgency, change.taskId
    )
}

/**
 * The persisted queue itself (SharedPreferences, so it survives the app being killed) and the flush
 * that drains it. Every function that touches storage is safe to call from any thread.
 *
 * Two locks, deliberately separate: [dataLock] guards each short read-modify-write of the stored
 * list (so the UI thread enqueueing while a flush removes an entry can't lose either change), and
 * [flushLock] makes flushes run one at a time (the foreground and the WorkManager job can both
 * flush - without it they could send the same entry twice). The network calls happen under
 * [flushLock] only, never [dataLock], so enqueueing from the UI thread never waits on the network.
 */
object PendingChanges {
    const val PREFS_KEY = "pending_changes"

    private val dataLock = ReentrantLock()
    private val flushLock = ReentrantLock()

    fun all(context: Context): List<PendingChange> = dataLock.withLock {
        readPendingChanges(TaskDelivery.prefs(context).getString(PREFS_KEY, "[]") ?: "[]")
    }

    fun count(context: Context): Int = all(context).size

    fun enqueue(context: Context, change: PendingChange) = dataLock.withLock {
        save(context, enqueuePending(all(context), change))
    }

    fun remove(context: Context, id: String) = dataLock.withLock {
        save(context, all(context).filterNot { it.id == id })
    }

    /** Throws away every queued change - used when the user points the app at a different Sheet. */
    fun clear(context: Context) = dataLock.withLock { save(context, emptyList()) }

    private fun save(context: Context, changes: List<PendingChange>) {
        TaskDelivery.prefs(context).edit().putString(PREFS_KEY, writePendingChanges(changes)).apply()
    }

    /**
     * Sends every queued change, oldest first, and returns how many are still queued. A change that
     * can't be sent doesn't hold up the others (they target different rows). [send] does the
     * blocking network call, so callers run this off the main thread; [onSent] runs for each change
     * the Sheet accepted - never before - and is where its cross-app message goes out.
     */
    fun flush(
        context: Context,
        send: (PendingChange) -> SendOutcome,
        onSent: (PendingChange) -> Unit = {}
    ): Int = flushLock.withLock {
        for (change in all(context).sortedBy { it.queuedAtEpochMs }) {
            when (send(change)) {
                SendOutcome.SUCCESS -> {
                    remove(context, change.id)
                    onSent(change)
                }
                SendOutcome.ROW_NOT_FOUND -> remove(context, change.id)
                SendOutcome.RETRY -> Unit
            }
        }
        count(context)
    }

    /** [flush] against the Web App configured in Settings, sending the "referred" message for what succeeds. */
    fun flushToSheet(context: Context): Int {
        val webAppUrl = TaskDelivery.prefs(context).getString("web_app_url", "") ?: ""
        if (webAppUrl.isBlank()) return count(context)
        return flush(context, sheetSender(webAppUrl)) { change ->
            // Only a referral is announced to ActiveTasks: its own sync picks up everything else
            // (done-for-now ownership/repeat changes, removals) from the Sheet.
            if (change.operation == PendingChange.OP_SET_PRIORITY) sendReferredEvent(context, change)
        }
    }

    /** Turns a Web App call into a [SendOutcome] - split out of [flushToSheet] so the classification is one obvious place. */
    fun sheetSender(webAppUrl: String): (PendingChange) -> SendOutcome = { change ->
        sendToSheet(webAppUrl, change).fold(
            onSuccess = { SendOutcome.SUCCESS },
            onFailure = { error ->
                if (error is WebAppException && error.rowNotFound) SendOutcome.ROW_NOT_FOUND else SendOutcome.RETRY
            }
        )
    }
}
