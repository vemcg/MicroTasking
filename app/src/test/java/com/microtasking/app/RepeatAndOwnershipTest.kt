// Copyright (c) 2026 Vern McGeorge. All rights reserved.
package com.microtasking.app

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZonedDateTime

/** "Done for now": repeat dates, ownership, and how both flow through the pool and the queue. */
class RepeatAndOwnershipTest {
    private val zone = ZoneId.of("America/Los_Angeles")

    private fun task(
        id: String = "external-a", taskId: String? = "a", referredAt: Long? = null, repeatAt: Long? = null
    ) = ManagedTask(
        id = id, description = "Task $id", category = "Cleaning", durationMinutes = 5, builtIn = false,
        referredAt = referredAt, taskId = taskId, repeatAtMicros = repeatAt
    )

    @Test
    fun repeatAt_isLocalMidnightOfTheDueDay_notTheTimeOfCompletion() {
        val twoPm = ZonedDateTime.of(2026, 12, 6, 14, 0, 0, 0, zone).toInstant().toEpochMilli()
        val micros = repeatAtMicros(twoPm, 1, RepeatUnit.WEEKS, zone)
        val expected = ZonedDateTime.of(2026, 12, 13, 0, 0, 0, 0, zone).toInstant().toEpochMilli() * 1_000L
        assertEquals(expected, micros)
    }

    @Test
    fun months_areCalendarMonths() {
        assertEquals(LocalDate.of(2027, 2, 28), repeatDate(LocalDate.of(2027, 1, 31), 1, RepeatUnit.MONTHS))
    }

    @Test
    fun isDueNow_atOrAfterTheRepeatMoment() {
        val dueMs = 5_000_000L
        assertFalse(isDueNow(dueMs * 1_000L, dueMs - 1))
        assertTrue(isDueNow(dueMs * 1_000L, dueMs))
        assertTrue(isDueNow(null, 0L))
    }

    @Test
    fun repeatChoice_blankOrZeroMeansNoRepeat() {
        assertNull(repeatChoiceOf("", RepeatUnit.DAYS))
        assertNull(repeatChoiceOf("0", RepeatUnit.DAYS))
        assertEquals(RepeatChoice(3, RepeatUnit.WEEKS), repeatChoiceOf(" 3 ", RepeatUnit.WEEKS))
    }

    @Test
    fun eligible_heldBackUntilRepeatDateArrives() {
        val held = task(repeatAt = 2_000_000L * 1_000L)
        val pool = listOf(held)
        assertTrue(eligiblePromptTasks(pool, emptyList(), setOf("Cleaning"), nowEpochMs = 1_999_999L).isEmpty())
        assertEquals(1, eligiblePromptTasks(pool, emptyList(), setOf("Cleaning"), nowEpochMs = 2_000_000L).size)
    }

    @Test
    fun refresh_takesRepeatDateFromTheSheet_andClearsItWhenSheetHasNone() {
        val tasks = listOf(task(taskId = "a", repeatAt = 5L), task(id = "external-b", taskId = "b"))
        val refreshed = refreshReferralState(tasks, emptySet(), repeatAtByKey = mapOf("b" to 9L))
        assertNull(refreshed[0].repeatAtMicros)
        assertEquals(9L, refreshed[1].repeatAtMicros)
    }

    @Test
    fun refresh_withoutRepeatMap_leavesRepeatDatesAlone() {
        val refreshed = refreshReferralState(listOf(task(repeatAt = 5L)), emptySet())
        assertEquals(5L, refreshed.single().repeatAtMicros)
    }

    @Test
    fun parseSheetState_ownerActiveTasksIsReferred_andRepeatDatesAreKeyed() {
        val rows = JSONArray(
            """[
              {"category":"C","description":"x","taskId":"a","owner":"ActiveTasks","repeatAtMicros":null},
              {"category":"C","description":"y","taskId":"b","owner":"MicroTasking","repeatAtMicros":1780000000000000},
              {"category":"C","description":"z","taskId":null,"owner":"MicroTasking","repeatAtMicros":null}
            ]"""
        )
        val state = parseSheetState(rows)
        assertEquals(setOf("a"), state.referredKeys)
        assertEquals(mapOf("b" to 1_780_000_000_000_000L), state.repeatAtByKey)
    }

    private fun pending(op: String, owner: String? = null, repeatAt: Long? = null, queuedAt: Long = 100L) = PendingChange(
        id = "p-$op", operation = op, taskId = "a", category = "Cleaning", description = "Task external-a",
        importance = 0.9, urgency = 0.9, queuedAtEpochMs = queuedAt, repeatAtMicros = repeatAt, owner = owner
    )

    @Test
    fun overlay_doneForNow_holdsTaskAndOwnerDecidesReferral() {
        val toMicroTasking = applyPendingOverlay(
            listOf(task(referredAt = 50L)), listOf(pending(PendingChange.OP_SET_REPEAT, OWNER_MICROTASKING, 7L))
        ).single()
        assertNull(toMicroTasking.referredAt)
        assertEquals(7L, toMicroTasking.repeatAtMicros)

        val toActiveTasks = applyPendingOverlay(
            listOf(task()), listOf(pending(PendingChange.OP_SET_REPEAT, OWNER_ACTIVETASKS, 7L))
        ).single()
        assertEquals(100L, toActiveTasks.referredAt)
    }

    @Test
    fun overlay_unsentDelete_removesTheTask() {
        assertTrue(applyPendingOverlay(listOf(task()), listOf(pending(PendingChange.OP_DELETE_ROW))).isEmpty())
    }

    @Test
    fun enqueue_delete_supersedesEverythingElseForTheRow_andRepeatSupersedesReferral() {
        val queue = listOf(pending(PendingChange.OP_SET_PRIORITY), pending(PendingChange.OP_SET_REPEAT, OWNER_ACTIVETASKS))
        val afterDelete = enqueuePending(queue, pending(PendingChange.OP_DELETE_ROW))
        assertEquals(listOf(PendingChange.OP_DELETE_ROW), afterDelete.map { it.operation })
        val afterRepeat = enqueuePending(listOf(pending(PendingChange.OP_SET_PRIORITY)), pending(PendingChange.OP_SET_REPEAT, OWNER_MICROTASKING))
        assertEquals(listOf(PendingChange.OP_SET_REPEAT), afterRepeat.map { it.operation })
    }

    @Test
    fun pendingChange_roundTripsRepeatAndOwner() {
        val original = pending(PendingChange.OP_SET_REPEAT, OWNER_MICROTASKING, 1_780_000_000_000_000L)
        val back = readPendingChanges(writePendingChanges(listOf(original))).single()
        assertEquals(original, back)
    }

    @Test
    fun managedTask_roundTripsRepeatDate() {
        val back = readManagedTasks(writeManagedTasks(listOf(task(repeatAt = 1_780_000_000_000_000L)))).single()
        assertEquals(1_780_000_000_000_000L, back.repeatAtMicros)
    }

    private fun creation(owner: String = OWNER_MICROTASKING) = PendingChange(
        id = "c1", operation = PendingChange.OP_CREATE_TASK, taskId = "new-1", category = "Cleaning",
        description = "Brand new", importance = 0.5, urgency = 0.5, queuedAtEpochMs = 300L,
        repeatAtMicros = null, owner = owner
    )

    @Test
    fun overlay_unsentCreation_appearsInThePool_untilTheSheetHasIt() {
        val withCreation = applyPendingOverlay(emptyList(), listOf(creation()))
        assertEquals("Brand new", withCreation.single().description)
        assertEquals("new-1", withCreation.single().taskId)
        assertNull(withCreation.single().referredAt)

        // Once a sync brings the row in, it is not added a second time.
        val synced = listOf(task(id = "external-new-1", taskId = "new-1"))
        assertEquals(1, applyPendingOverlay(synced, listOf(creation())).size)
    }

    @Test
    fun overlay_creationOwnedByActiveTasks_isReferredNotPrompted() {
        val created = applyPendingOverlay(emptyList(), listOf(creation(OWNER_ACTIVETASKS))).single()
        assertEquals(300L, created.referredAt)
        assertTrue(eligiblePromptTasks(listOf(created), emptyList(), setOf("Cleaning")).isEmpty())
    }

    @Test
    fun repeatAtForCreate_blankNone_zeroToday_nIsLaterThanToday() {
        val twoPm = ZonedDateTime.of(2026, 12, 6, 14, 0, 0, 0, ZoneId.systemDefault()).toInstant().toEpochMilli()
        assertNull(repeatAtForCreate("", RepeatUnit.DAYS, twoPm))
        val today = repeatAtForCreate("0", RepeatUnit.DAYS, twoPm)!!
        assertTrue(isDueNow(today, twoPm))
        val midnight = ZonedDateTime.of(2026, 12, 6, 0, 0, 0, 0, ZoneId.systemDefault()).toInstant().toEpochMilli() * 1_000L
        assertEquals(midnight, today)
        assertTrue(repeatAtForCreate("2", RepeatUnit.DAYS, twoPm)!! > today)
    }
}
