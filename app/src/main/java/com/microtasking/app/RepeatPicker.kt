// Copyright (c) 2026 Vern McGeorge. All rights reserved.
package com.microtasking.app

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

/** "Show me this again in [amount] [unit]s" as the user entered it; see [repeatChoiceOf]. */
data class RepeatChoice(val amount: Int, val unit: RepeatUnit)

/** The entered amount as a choice, or null (no repeat date) when it is blank or not a positive whole number. */
fun repeatChoiceOf(amountText: String, unit: RepeatUnit): RepeatChoice? =
    amountText.trim().toIntOrNull()?.takeIf { it >= 1 }?.let { RepeatChoice(it, unit) }

/** A number field plus Days / Weeks / Months buttons. Leaving the number blank means "no repeat date". */
@Composable
fun RepeatIntervalPicker(
    amountText: String,
    onAmountChange: (String) -> Unit,
    unit: RepeatUnit,
    onUnitChange: (RepeatUnit) -> Unit,
    modifier: Modifier = Modifier
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("When would you like to see this again?", style = MaterialTheme.typography.titleSmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            OutlinedTextField(
                value = amountText,
                onValueChange = { onAmountChange(it.filter(Char::isDigit).take(3)) },
                label = { Text("In (blank = no wait)") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.weight(1f)
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            RepeatUnit.entries.forEach { option ->
                if (option == unit) {
                    Button(onClick = { onUnitChange(option) }, modifier = Modifier.weight(1f)) { Text(option.label) }
                } else {
                    OutlinedButton(onClick = { onUnitChange(option) }, modifier = Modifier.weight(1f)) { Text(option.label) }
                }
            }
        }
    }
}

/** Which app owns the task once it is done for now: stay with [currentOwner] (the default) or go to [otherOwner]. */
@Composable
fun OwnerChoicePicker(
    currentOwner: String,
    otherOwner: String,
    sendToOther: Boolean,
    onSendToOtherChange: (Boolean) -> Unit,
    modifier: Modifier = Modifier
) {
    Column(modifier = modifier, verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text("Who owns it from now on?", style = MaterialTheme.typography.titleSmall)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
            if (!sendToOther) {
                Button(onClick = { onSendToOtherChange(false) }, modifier = Modifier.weight(1f)) { Text("Keep with $currentOwner") }
                OutlinedButton(onClick = { onSendToOtherChange(true) }, modifier = Modifier.weight(1f)) { Text("Send to $otherOwner") }
            } else {
                OutlinedButton(onClick = { onSendToOtherChange(false) }, modifier = Modifier.weight(1f)) { Text("Keep with $currentOwner") }
                Button(onClick = { onSendToOtherChange(true) }, modifier = Modifier.weight(1f)) { Text("Send to $otherOwner") }
            }
        }
    }
}

/**
 * The repeat date for a task being created: blank = none, 0 = today (local midnight, so due at
 * once), N >= 1 = N [unit]s from today.
 */
fun repeatAtForCreate(amountText: String, unit: RepeatUnit, nowEpochMs: Long = System.currentTimeMillis()): Long? {
    val amount = amountText.trim().toIntOrNull() ?: return null
    if (amount < 0) return null
    if (amount == 0) {
        val today = java.time.Instant.ofEpochMilli(nowEpochMs).atZone(java.time.ZoneId.systemDefault()).toLocalDate()
        return startOfDayMicros(today)
    }
    return repeatAtMicros(nowEpochMs, amount, unit)
}
